/**
 * Rotas do novo motor de análise (Fase 4).
 *
 * - GET    /api/analysis/:type          — análise completa da modalidade
 * - POST   /api/analysis/:type/games    — jogos sugeridos (auth; persiste)
 * - GET    /api/analysis/:type/heatmap  — mapa de calor (dados normalizados)
 * - GET    /api/analysis/learning       — estado do aprendizado (leitura)
 * - POST   /api/analysis/learning/run   — roda o aprendizado p/ modalidade
 *
 * Dados desatualizados (stale) nunca são apresentados como atuais: toda
 * resposta carrega stale/source/fallbackDate.
 */
import { Router, type Request, type Response } from "express";
import { db, userGamesTable } from "@workspace/db";
import {
  analyzeDraws,
  analyzePortfolio,
  getLotteryRule,
  ALL_LOTTERY_RULES,
  hitRateRatio,
  HONESTY_NOTE,
  type GameLogic,
  type GameObjective,
} from "@workspace/lottery-engine";
import { runStrategyComparison, runWalkForwardBacktest } from "../lib/backtest";
import { fetchAnalysisHistoricalDraws as fetchHistoricalDraws, fetchAnalysisLatestDraw as fetchLatestDraw } from "../lib/alternativeAnalysisData";
import { getOptionalUserId, requireAuth } from "../lib/auth";
import { parseBody, analysisGamesSchema, learningRunSchema, MAX_GAMES_PER_REQUEST } from "../lib/validation";
import { runAnalysisPipeline } from "../lib/orchestrator";
import {
  getLastLearningEvent,
  getLearningState,
  persistDraw,
  scoreEngineGamesAndReweight,
} from "../lib/learningStore";
import { logger } from "../lib/logger";
import { parsePrizeTiers, prizeExtrasFromDraw } from "../lib/prize";

const router = Router();

// ── GET /api/analysis/learning — estado do aprendizado (leitura) ─────────────
router.get("/learning", async (req: Request, res: Response) => {
  const lotteryId = typeof req.query.lotteryId === "string" ? req.query.lotteryId : undefined;
  try {
    const ids = lotteryId ? [lotteryId] : ALL_LOTTERY_RULES.map((l) => l.id);
    const states = [];
    for (const id of ids) {
      if (!getLotteryRule(id)) {
        res.status(404).json({ message: `Loteria não encontrada: ${id}` });
        return;
      }
      const state = await getLearningState(id);
      states.push({
        lotteryId: id,
        mix: state.mix,
        gamesScored: state.gamesScored,
        totalHits: state.totalHits,
        expectedHits: state.expectedHits,
        hitRateRatio: hitRateRatio(state),
        perLogic: state.perLogic,
        updatedAt: state.updatedAt,
        lastEvent: await getLastLearningEvent(id),
      });
    }
    res.json({
      states,
      note: "O aprendizado ajusta os pesos dos padrões históricos a partir dos acertos conferidos. Ele não aumenta a probabilidade de acerto futuro — cada sorteio é independente.",
    });
  } catch (err) {
    logger.error({ err }, "analysis/learning: falha ao ler estado");
    res.status(500).json({ message: "Erro interno ao ler o aprendizado" });
  }
});

// ── POST /api/analysis/learning/run — confere jogos e re-pesa ───────────────
router.post("/learning/run", requireAuth, async (req: Request, res: Response) => {
  const body = parseBody(learningRunSchema, req, res);
  if (!body) return;
  const { lotteryId } = body;
  const rule = getLotteryRule(lotteryId);
  if (!rule) {
    res.status(404).json({ message: "Loteria não encontrada" });
    return;
  }
  try {
    const latest = await fetchLatestDraw(lotteryId);
    if (!latest) {
      res.status(503).json({ message: "Resultado indisponível no momento" });
      return;
    }
    const numbers = latest.dezenas?.map(Number) ?? latest.listaDezenas?.map(Number) ?? [];
    const contestNumber = latest.numero ?? latest.contestNumber ?? 0;
    if (numbers.length === 0 || !contestNumber) {
      res.status(503).json({ message: "Resultado incompleto no momento" });
      return;
    }
    const isNew = await persistDraw(
      lotteryId,
      contestNumber,
      numbers,
      latest.dataApuracao ?? null,
      latest.source,
      latest.stale ?? false,
      prizeExtrasFromDraw(lotteryId, latest),
    );
    const scored = await scoreEngineGamesAndReweight(
      lotteryId,
      numbers,
      contestNumber,
      ["super6", "super5", "lotinha", "chispaloto"].includes(lotteryId) ? undefined : parsePrizeTiers(latest),
      prizeExtrasFromDraw(lotteryId, latest),
    );
    res.json({
      lotteryId,
      contestNumber,
      isNewContest: isNew,
      // Guarda de exatamente-uma-vez: se o loop autônomo (ou uma chamada
      // anterior) já aprendeu este concurso, nada é re-pesado.
      alreadyLearned: scored.alreadyLearned,
      gamesScored: scored.results.length,
      userGamesScored: scored.userGamesScored,
      probesScored: scored.probesScored,
      state: scored.state,
      events: scored.events,
      note: HONESTY_NOTE,
    });
  } catch (err) {
    logger.error({ err, lotteryId }, "analysis/learning/run: falha");
    res.status(500).json({ message: "Erro interno ao rodar o aprendizado" });
  }
});


// ── GET /api/analysis/:type/backtest — backtest walk-forward honesto ────────
// Gera jogos para concursos passados usando só os 30 sorteios anteriores a
// cada um (sem lookahead, RNG semeado) e compara com o acaso puro
// (hipergeométrica exata). Desempenho passado não prevê sorteio futuro.
const BACKTEST_TRAIN_WINDOW = 30;
const HISTORY_WINDOWS = [10, 20, 30, 50, 100] as const;
function parseHistoryWindow(raw: unknown, fallback = 30): 10 | 20 | 30 | 50 | 100 {
  const value = typeof raw === "string" ? Number.parseInt(raw, 10) : NaN;
  return HISTORY_WINDOWS.includes(value as (typeof HISTORY_WINDOWS)[number])
    ? (value as (typeof HISTORY_WINDOWS)[number])
    : fallback as 10 | 20 | 30 | 50 | 100;
}
const BACKTEST_SEED = 42;
const BACKTEST_CACHE_TTL = 10 * 60 * 1000;
const backtestCache = new Map<string, { at: number; payload: unknown }>();


// ── GET /api/analysis/:type/backtest/compare — estratégias lado a lado ─────
// Faixas, Cravar, motor existente reforçado e aleatório puro nos MESMOS concursos
// passados, gerados só com sorteios anteriores a cada alvo (sem
// lookahead, seed fixa, todos os jogos contam). Custo/retorno simulados
// com bilhete de R$ 1: retorno alternativo pela tabela fixa (Lotofácil);
// retorno oficial fica null porque a fonte histórica não traz o rateio
// de cada concurso — nunca inventado.
router.get("/:type/backtest/compare", async (req: Request, res: Response) => {
  const type = req.params.type as string;
  const rule = getLotteryRule(type);
  if (!rule) {
    res.status(404).json({ message: "Loteria não encontrada" });
    return;
  }
  const clampInt = (raw: unknown, fallback: number, min: number, max: number) => {
    const n = typeof raw === "string" ? parseInt(raw, 10) : NaN;
    return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
  };
  const contests = clampInt(req.query.contests, 20, 5, 30);
  const gamesPerContest = clampInt(req.query.games, 3, 1, 5);
  const baseWindow = parseHistoryWindow(req.query.window, BACKTEST_TRAIN_WINDOW);

  try {
    const latest = await fetchLatestDraw(type);
    const latestContest = latest?.numero ?? latest?.contestNumber ?? null;
    const stale = latest?.stale ?? true;
    const source = latest?.source ?? "indisponível";

    const cacheKey = ["compare", type, contests, gamesPerContest, baseWindow, latestContest ?? "?"].join("|");
    const cached = backtestCache.get(cacheKey);
    if (cached && Date.now() - cached.at < BACKTEST_CACHE_TTL) {
      res.json(cached.payload);
      return;
    }

    const draws = await fetchHistoricalDraws(type, contests + baseWindow);
    // Chispaloto pode ter um histórico público inicial menor que 30.
    // Usa a amostra real disponível, preservando pelo menos 2 concursos
    // de treino e 1 alvo; não cria dados artificiais.
    const trainWindow = type === "chispaloto"
      ? Math.min(baseWindow, Math.max(2, draws.length - 1))
      : baseWindow;
    const minimumTargets = type === "chispaloto" ? 1 : 5;
    const availableTargets = draws.length - trainWindow;
    if (availableTargets < minimumTargets) {
      res.status(503).json({
        message: `Histórico insuficiente para o backtest da ${rule.displayName}: ${draws.length} sorteios disponíveis; são necessários ao menos ${trainWindow + minimumTargets}.`,
        lotteryId: type,
        drawsUsed: draws.length,
        trainWindow,
        latestContest,
        stale,
        source,
      });
      return;
    }

    const result = runStrategyComparison(rule, draws, {
      contests,
      gamesPerContest,
      trainWindow,
      seed: BACKTEST_SEED,
    });

    const payload = {
      lotteryId: type,
      lotteryName: rule.displayName,
      gamesPerContest,
      contestsTested: result.contestsTested,
      drawsUsed: draws.length,
      latestContest,
      stale,
      source,
      strategies: result.strategies,
      note:
        "Comparação walk-forward honesta: todas as estratégias geradas só com os sorteios anteriores a cada concurso, sem olhar o resultado, e todos os jogos contam. Resultado passado próximo do acaso é o esperado — estratégia nenhuma prevê sorteio, cada concurso é independente. Custo e retorno simulados com bilhete de R$ 1,00; retorno alternativo pela tabela fixa quando a modalidade tem tabela; retorno oficial não é calculado porque a fonte histórica não traz o rateio de cada concurso." +
        (stale ? " Atenção: a fonte está desatualizada (stale)." : ""),
    };
    backtestCache.set(cacheKey, { at: Date.now(), payload });
    res.json(payload);
  } catch (err) {
    logger.error({ err, type }, "analysis/:type/backtest/compare: falha");
    res.status(500).json({ message: "Erro interno ao rodar a comparação de estratégias" });
  }
});

router.get("/:type/backtest", async (req: Request, res: Response) => {
  const type = req.params.type as string;
  const rule = getLotteryRule(type);
  if (!rule) {
    res.status(404).json({ message: "Loteria não encontrada" });
    return;
  }
  const clampInt = (raw: unknown, fallback: number, min: number, max: number) => {
    const n = typeof raw === "string" ? parseInt(raw, 10) : NaN;
    return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
  };
  const contests = clampInt(req.query.contests, 30, 5, 30);
  const gamesPerContest = clampInt(req.query.games, 3, 1, 5);
  const baseWindow = parseHistoryWindow(req.query.window, BACKTEST_TRAIN_WINDOW);
  const gameSize = clampInt(req.query.gameSize, rule.minNumbers, rule.minNumbers, rule.maxNumbers);
  const objectiveRaw = typeof req.query.objective === "string" ? req.query.objective : "faixas";
  if (objectiveRaw !== "faixas" && objectiveRaw !== "cravar") {
    res.status(400).json({ message: "objective deve ser 'faixas' ou 'cravar'" });
    return;
  }
  const objective = objectiveRaw as GameObjective;

  try {
    const latest = await fetchLatestDraw(type);
    const latestContest = latest?.numero ?? latest?.contestNumber ?? null;
    const stale = latest?.stale ?? true;
    const source = latest?.source ?? "indisponível";

    const cacheKey = [type, contests, gamesPerContest, baseWindow, objective, gameSize, latestContest ?? "?"].join("|");
    const cached = backtestCache.get(cacheKey);
    if (cached && Date.now() - cached.at < BACKTEST_CACHE_TTL) {
      res.json(cached.payload);
      return;
    }

    const draws = await fetchHistoricalDraws(type, contests + BACKTEST_TRAIN_WINDOW);
    const trainWindow = type === "chispaloto"
      ? Math.min(baseWindow, Math.max(2, draws.length - 1))
      : baseWindow;
    const minimumTargets = type === "chispaloto" ? 1 : 5;
    const availableTargets = draws.length - trainWindow;
    if (availableTargets < minimumTargets) {
      // Histórico curto usa somente concursos reais disponíveis.
      res.status(503).json({
        message: `Histórico insuficiente para o backtest da ${rule.displayName}: ${draws.length} sorteios disponíveis; são necessários ao menos ${trainWindow + minimumTargets}.`,
        lotteryId: type,
        drawsUsed: draws.length,
        trainWindow,
        latestContest,
        stale,
        source,
      });
      return;
    }

    const result = runWalkForwardBacktest(rule, draws, {
      contests,
      gamesPerContest,
      gameSize,
      objective,
      trainWindow,
      seed: BACKTEST_SEED,
    });

    const payload = {
      lotteryId: type,
      lotteryName: rule.displayName,
      objective,
      gameSize,
      gamesPerContest,
      // Pode ser menor que o pedido se o histórico veio curto — refletido
      // aqui, nunca escondido.
      contestsTested: result.contestsTested,
      totalGames: result.totalGames,
      drawsUsed: draws.length,
      latestContest,
      stale,
      source,
      distribution: result.distribution,
      belowTierGames: result.belowTierGames,
      tierGames: result.tierGames,
      tierRate: result.tierRate,
      expectedTierRate: result.expectedTierRate,
      averageHits: result.averageHits,
      expectedAverageHits: result.expectedAverageHits,
      note:
        "Backtest walk-forward: jogos gerados só com os sorteios anteriores a cada concurso, sem olhar o resultado. Desempenho passado não prevê sorteio futuro — cada concurso é independente, e o esperado é o acaso puro (probabilidade exata do formato)." +
        (rule.id === "supersete"
          ? " No Super Sete os acertos são contados por interseção de dígitos (a ordem das colunas não está no histórico) e a distribuição esperada não é calculável neste formato."
          : "") +
        (stale ? " Atenção: a fonte está desatualizada (stale) — o histórico usado pode não incluir o concurso mais recente." : ""),
    };
    backtestCache.set(cacheKey, { at: Date.now(), payload });
    res.json(payload);
  } catch (err) {
    logger.error({ err, type }, "analysis/:type/backtest: falha");
    res.status(500).json({ message: "Erro interno ao rodar o backtest" });
  }
});

// ── GET /api/analysis/:type — análise completa ───────────────────────────────
router.get("/:type", async (req: Request, res: Response) => {
  const type = req.params.type as string;
  if (!getLotteryRule(type)) {
    res.status(404).json({ message: "Loteria não encontrada" });
    return;
  }
  const explain = req.query.explain === "online" ? "online" : "engine";
  const withGames = req.query.games !== "0";
  const historyWindow = parseHistoryWindow(req.query.window);
  try {
    const result = await runAnalysisPipeline(type, {
      historyWindow,
      gamesCount: withGames ? 3 : 0,
      explain,
      // explain=online: com token válido usa a chave salva do usuário;
      // sem token, chave de env (comportamento público de sempre).
      userId: getOptionalUserId(req),
    });
    if (result.data.drawsAnalyzed === 0) {
      res.status(503).json({
        message: "Sorteios indisponíveis no momento para análise.",
        lotteryId: type,
        drawsAnalyzed: 0,
        stale: result.data.stale,
        source: result.data.source,
        fallbackDate: result.data.fallbackDate,
      });
      return;
    }
    res.json(result);
  } catch (err) {
    logger.error({ err, type }, "analysis/:type: falha");
    res.status(500).json({ message: "Erro interno ao analisar modalidade" });
  }
});

// ── POST /api/analysis/:type/games — jogos sugeridos (persiste p/ usuário) ──
router.post("/:type/games", requireAuth, async (req: Request, res: Response) => {
  const type = req.params.type as string;
  const rule = getLotteryRule(type);
  if (!rule) {
    res.status(404).json({ message: "Loteria não encontrada" });
    return;
  }
  const body = parseBody(analysisGamesSchema, req, res);
  if (!body) return;
  const count = Math.min(Math.max(body.gamesCount ?? 3, 1), MAX_GAMES_PER_REQUEST);
  const gameSize = body.gameSize
    ? Math.min(Math.max(body.gameSize, rule.minNumbers), rule.maxNumbers)
    : rule.minNumbers;
  const logics: GameLogic[] | undefined = body.logic
    ? Array.from({ length: count }, (_, i) =>
        i === 0 ? body.logic! : (["balanced", "hot", "cold"] as GameLogic[])[i % 3],
      )
    : undefined;
  try {
    const draws = await fetchHistoricalDraws(type, body.historyWindow ?? 30);
    if (draws.length < 2) {
      res.status(503).json({ message: "Sorteios indisponíveis no momento para gerar jogos." });
      return;
    }
    const analysis = analyzeDraws(rule, draws, {
      gamesCount: count,
      gameSize,
      logics,
      objective: body.objective,
      diversify: true,
    });
    const games = analysis.suggestedGames;
    const portfolio = analyzePortfolio(rule, games.map((game) => game.numbers));

    let nextContestNumber: number | null = null;
    try {
      const latest = await fetchLatestDraw(type);
      if (latest) nextContestNumber = latest.numeroConcursoProximo ?? ((latest.numero ?? 0) + 1);
    } catch { /* ignora */ }

    const inserted = await db
      .insert(userGamesTable)
      .values(
        games.map((g) => ({
          userId: req.user!.id,
          lotteryId: type,
          selectedNumbers: g.numbers,
          strategy: "engine",
          confidence: String(g.fitScore),
          reasoning: `${g.explanation} ${HONESTY_NOTE}`,
          dataSource: `${draws.length} sorteios reais — motor estatístico local`,
          sharkScore: String(Math.round(g.fitScore * 100)),
          sharkOrigem: "lottery-engine",
          sharkContexto: { logic: g.logic, fitScore: g.fitScore, drawsAnalyzed: draws.length, objective: body.objective ?? null },
          matches: 0,
          prizeWon: "0",
          // Etapa 2: time/mês escolhido (só Timemania/Dia de Sorte).
          specialChoice:
            (type === "timemania" || type === "diadesorte") && body.specialChoice
              ? body.specialChoice
              : null,
          contestNumber: nextContestNumber,
          status: "pending",
          hits: 0,
        })),
      )
      .returning();

    res.status(201).json(
      inserted.map((g) => ({
        id: g.id,
        lotteryId: g.lotteryId,
        numbers: g.selectedNumbers as number[],
        selectedNumbers: g.selectedNumbers as number[],
        strategy: "engine",
        logic: (g.sharkContexto as { logic?: string } | null)?.logic,
        explanation: g.reasoning,
        fitScore: g.sharkScore ? Number(g.sharkScore) / 100 : undefined,
        dataSource: g.dataSource,
        contestNumber: g.contestNumber,
        createdAt: g.createdAt.toISOString(),
        portfolio,
      })),
    );
  } catch (err) {
    logger.error({ err, type }, "analysis/:type/games: falha");
    res.status(500).json({ message: "Erro interno ao gerar jogos" });
  }
});

// ── GET /api/analysis/:type/heatmap — mapa de calor normalizado ──────────────
router.get("/:type/heatmap", async (req: Request, res: Response) => {
  const type = req.params.type as string;
  const rule = getLotteryRule(type);
  if (!rule) {
    res.status(404).json({ message: "Loteria não encontrada" });
    return;
  }
  try {
    const latest = await fetchLatestDraw(type);
    const historyWindow = parseHistoryWindow(req.query.window);
    const draws = await fetchHistoricalDraws(type, historyWindow);
    if (draws.length === 0) {
      res.status(503).json({
        message: "Sorteios indisponíveis no momento.",
        lotteryId: type,
        stale: latest?.stale ?? true,
        source: latest?.source ?? "indisponível",
        fallbackDate: latest?.fallbackDate,
      });
      return;
    }
    const analysis = analyzeDraws(rule, draws);
    const stale = latest?.stale ?? false;
    res.json({
      lotteryId: type,
      lotteryName: rule.displayName,
      cells: analysis.heatmap,
      drawsAnalyzed: analysis.drawsAnalyzed,
      historyWindow,
      latestContest: latest?.numero ?? latest?.contestNumber ?? null,
      latestDrawDate: latest?.dataApuracao ?? null,
      stale,
      source: latest?.source ?? "desconhecida",
      fallbackDate: latest?.fallbackDate,
      insufficient: analysis.drawsAnalyzed < 2,
      warning: stale
        ? `Dados desatualizados (fonte: ${latest?.source ?? "desconhecida"}${latest?.fallbackDate ? `, sorteio de ${latest.fallbackDate}` : ""}). O mapa usa o último dado disponível — não é o resultado atual.`
        : analysis.drawsAnalyzed < 2
          ? "Poucos sorteios disponíveis — o mapa precisa de pelo menos 2 concursos para ser confiável."
          : null,
      // Sorteios usados (para o app guardar em cache e analisar offline).
      draws,
      note: "Cor = desvio normalizado em relação ao esperado (não só contagem bruta). Anel âmbar = dezena atrasada. Frequência alta no passado não aumenta a probabilidade no próximo sorteio.",
    });
  } catch (err) {
    logger.error({ err, type }, "analysis/:type/heatmap: falha");
    res.status(500).json({ message: "Erro interno ao montar o mapa de calor" });
  }
});

export default router;
