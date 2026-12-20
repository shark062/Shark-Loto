import { Router, type IRouter } from "express";
import healthRouter from "./health";
import lotteryRouter from "./lottery";
import simpleResultsRouter from "./simpleResults";
import { Request, Response } from "express";
import { LOTTERIES, fetchLatestDraw, fetchHistoricalDraws, fetchDrawByContest, computeFrequencies, type LatestDraw } from "../lib/lotteryData";
import { gerarJogosMaster, gerarDesdobramento } from "../core/sharkEngine";
import { generateEngineGames } from "../lib/orchestrator";
import { generateWithFacade, runCoverage, validateGeneratedGames, FacadeGenerationError, type PortfolioResult } from "@workspace/lottery-engine";
import { fetchAnalysisHistoricalDraws, fetchAnalysisLatestDraw } from "../lib/alternativeAnalysisData";
import { gerarJogosAvancado } from "../core/advancedEngine";
import {
  analyzeDraws,
  analyzePortfolio,
  buildFullWheel,
  getAlternativeRow,
  getAlternativeTable,
  getLotteryRule,
  ALL_LOTTERY_RULES,
  overlapCap,
  selectDiversified,
  type CheckMode,
  type GameObjective,
} from "@workspace/lottery-engine";
import { db, userGamesTable, usersTable } from "@workspace/db";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  authUnavailable,
  hashPassword,
  isAuthConfigured,
  publicUser,
  requireAuth,
  signToken,
  verifyPassword,
} from "../lib/auth";
import { logger } from "../lib/logger";
import {
  calculateGamePrize,
  normalizeMonth,
  parsePrizeTiers,
  prizeExtrasFromDraw,
  prizeWonValue,
  type PrizeExtras,
  type PrizeTier,
} from "../lib/prize";
import { pendingCelebrations } from "../lib/celebration";
import { parseTickets, summarizeFinance } from "../lib/finance";
import {
  parseBody,
  generateGamesSchema,
  legacyGenerateSchema,
  saveGameSchema,
  desdobramentoSchema,
  authLoginSchema,
  authRegisterSchema,
  MAX_GAMES_PER_REQUEST,
  checkImportSchema,
  fullWheelSchema,
} from "../lib/validation";

const router: IRouter = Router();

/**
 * Escolha especial (etapa 2): só Timemania (time do coração) e Dia de
 * Sorte (mês da sorte) guardam; nas demais modalidades é descartada.
 * Mês inválido devolve undefined (a rota responde 400); ausência devolve
 * null — jogo sem escolha não ganha a faixa de time/mês.
 */
function sanitizeSpecialChoice(
  lotteryId: string,
  choice: string | undefined,
): string | null | undefined {
  if (!choice) return lotteryId === "maismilionaria" ? undefined : null;
  if (lotteryId === "maismilionaria") {
    try {
      const parsed = JSON.parse(choice) as { trevos?: unknown };
      const trevos = Array.isArray(parsed.trevos) ? parsed.trevos.map(Number) : [];
      if (trevos.length < 2 || trevos.length > 6 || new Set(trevos).size !== trevos.length ||
          trevos.some((n) => !Number.isInteger(n) || n < 1 || n > 6)) return undefined;
      return JSON.stringify({ trevos: trevos.sort((a, b) => a - b) });
    } catch {
      return undefined;
    }
  }
  if (lotteryId === "timemania") return choice.trim();
  if (lotteryId === "diadesorte") {
    if (!normalizeMonth(choice)) return undefined;
    // Guarda com a grafia canônica ("Novembro") para exibição.
    const canonical = normalizeMonth(choice)!;
    return canonical.charAt(0).toUpperCase() + canonical.slice(1);
  }
  return null;
}

/**
 * Modo de conferência + bilhete: oficial é o padrão. Alternativa só onde
 * há tabela publicada para a modalidade; bilhete acima do limite da linha é
 * recusado com mensagem honesta. Combinação fora da tabela pode salvar
 * (prêmio zero com aviso na tela), mas o bilhete continua limitado a
 * R$ 100 (maior aposta máxima da tabela conhecida).
 */
function sanitizeCheckMode(
  lotteryId: string,
  numbersCount: number,
  checkMode: CheckMode | undefined,
  ticketValue: number | undefined,
): { checkMode: CheckMode; ticketValue: number } | { error: string } {
  if (checkMode !== "alternative") return { checkMode: "official", ticketValue: 1 };
  if (!getAlternativeTable(lotteryId)) {
    return { error: "A loteria alternativa ainda não tem tabela de premiação cadastrada para esta modalidade." };
  }
  const ticket = ticketValue ?? 1;
  const row = getAlternativeRow(lotteryId, numbersCount);
  const maxBet = row?.maxBet ?? 100;
  if (ticket > maxBet) {
    return { error: `Na alternativa, a aposta máxima para ${numbersCount} dezenas é R$ ${maxBet.toFixed(2).replace(".", ",")}.` };
  }
  return { checkMode: "alternative", ticketValue: ticket };
}

router.use(healthRouter);

router.use("/lotteries", lotteryRouter);

// Simple result endpoints: /api/megasena, /api/lotofacil, /api/quina, /api/lotomania, /api/todas
router.use("/", simpleResultsRouter);

router.get("/lottery/games", async (req: Request, res: Response) => {
  // (4.3) Reusa fetchLatestDraw — cadeia de fallbacks (Caixa → mirrors →
  // cache → estático) + cache de 2 min — em vez de chamar a Caixa direto
  // (no Render dá 403 por geo-IP e a rota devolvia [] silenciosamente).
  try {
    const type = typeof req.query.type === "string" ? req.query.type : undefined;
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "20"), 10) || 20, 1), 50);

    const toGame = (lotteryId: string, data: LatestDraw) => {
      const numbers = (data.dezenas?.map(Number) ?? data.listaDezenas?.map(Number) ?? []) as number[];
      return {
        type: lotteryId,
        contestNumber: data.numero ?? data.contestNumber ?? 1,
        drawnNumbers: numbers,
        drawDate: data.dataApuracao ?? null,
        prizeAmount: Number(data.valorArrecadado ?? 0) > 0 ? data.valorArrecadado : "—",
        stale: data.stale,
        source: data.source,
        fallbackDate: data.fallbackDate,
      };
    };

    if (type) {
      if (!getLotteryRule(type)) {
        res.status(404).json({ message: "Loteria não encontrada" });
        return;
      }
      const data = await fetchAnalysisLatestDraw(type);
      if (!data) {
        res.status(503).json({ message: "Resultados indisponíveis no momento" });
        return;
      }
      res.json([toGame(type, data)]);
      return;
    }

    const results = await Promise.allSettled(
      ALL_LOTTERY_RULES.map(async l => {
        const d = await fetchAnalysisLatestDraw(l.id);
        return d ? toGame(l.id, d) : null;
      }),
    );
    const games = results
      .filter((r): r is PromiseFulfilledResult<ReturnType<typeof toGame>> =>
        r.status === "fulfilled" && r.value !== null)
      .map(r => r.value)
      .slice(0, limit);
    res.json(games);
  } catch {
    res.status(503).json({ message: "Resultados indisponíveis no momento" });
  }
});

router.get("/lottery/latest/:type", async (req: Request, res: Response) => {
  // (4.3) Reusa fetchLatestDraw (fallbacks + cache) em vez de chamar a Caixa
  // direto. A resposta carrega `stale`/`source` (4.2) para o frontend avisar
  // quando o dado é fallback desatualizado.
  try {
    const type = req.params.type as string;
    if (!LOTTERIES.some(l => l.id === type)) {
      res.status(404).json({ message: "Loteria não encontrada" });
      return;
    }
    const data = await fetchLatestDraw(type);
    if (!data) {
      res.status(503).json({ message: "Resultado indisponível no momento" });
      return;
    }
    const numbers = data.dezenas?.map(Number) || data.listaDezenas?.map(Number) || [];
    res.json({
      type,
      contestNumber: data.numero ?? data.contestNumber ?? 1,
      drawnNumbers: numbers,
      drawDate: data.dataApuracao || null,
      prizeAmount: Number(data.valorArrecadado ?? 0) > 0 ? data.valorArrecadado : "—",
      stale: data.stale,
      source: data.source,
      fallbackDate: data.fallbackDate,
    });
  } catch {
    res.status(503).json({ message: "Resultado indisponível no momento" });
  }
});

router.get("/lottery/analyze/:type", async (req: Request, res: Response) => {
  try {
    const type = req.params.type as string;
    const lottery = getLotteryRule(type);
    const totalNumbers = lottery?.totalNumbers || 60;
    const startNumber  = lottery?.startNumber ?? 1;

    const draws = await fetchAnalysisHistoricalDraws(type, 30);
    if (draws.length === 0) {
      res.json({
        recommendation: 'Dados insuficientes para análise. Tente novamente em instantes.',
        stats: { hotNumbers: [], coldNumbers: [], warmNumbers: [], rareNumbers: [], frequencyMap: {}, delayMap: {}, drawsAnalyzed: 0 },
      }); return;
    }

    const freqs = computeFrequencies(totalNumbers, draws, startNumber);
    const sorted = [...freqs].sort((a, b) => b.frequency - a.frequency);
    const hotCut  = Math.floor(sorted.length * 0.25);
    const coldCut = Math.floor(sorted.length * 0.75);

    const hotNumbers  = sorted.slice(0, hotCut).map(f => f.number);
    const warmNumbers = sorted.slice(hotCut, coldCut).map(f => f.number);
    const coldNumbers = sorted.slice(coldCut).map(f => f.number);

    const delayMap: Record<number, number> = {};
    for (let n = startNumber; n < startNumber + totalNumbers; n++) {
      let delay = draws.length;
      for (let i = 0; i < draws.length; i++) {
        if (draws[i].includes(n)) { delay = i; break; }
      }
      delayMap[n] = delay;
    }

    const avgSum   = draws.reduce((s, d) => s + d.reduce((a, b) => a + b, 0), 0) / draws.length;
    const avgEvens = draws.reduce((s, d) => s + d.filter(n => n % 2 === 0).length, 0) / draws.length;

    const overdue = Object.entries(delayMap)
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .slice(0, 8)
      .map(([n]) => Number(n));

    const frequencyMap = Object.fromEntries(freqs.map(f => [f.number, f.frequency]));

    res.json({
      recommendation: `Análise baseada em ${draws.length} sorteios reais. Quentes: ${hotNumbers.slice(0, 5).join(', ')}. Maior atraso: ${overdue.slice(0, 3).join(', ')}. Soma média: ${Math.round(avgSum)}. Média pares: ${avgEvens.toFixed(1)}.`,
      stats: {
        hotNumbers:   hotNumbers.slice(0, 12),
        warmNumbers:  warmNumbers.slice(0, 12),
        coldNumbers:  coldNumbers.slice(0, 12),
        rareNumbers:  coldNumbers.slice(0, 5),
        overdueNumbers: overdue,
        frequencyMap,
        delayMap,
        avgSum:    Math.round(avgSum),
        avgEvens:  parseFloat(avgEvens.toFixed(1)),
        drawsAnalyzed: draws.length,
      },
    });
  } catch {
    res.json({
      recommendation: 'Análise indisponível no momento.',
      stats: { hotNumbers: [], coldNumbers: [], rareNumbers: [], frequencyMap: {} },
    });
  }
});

/**
 * Ajuste de pesos do motor master pelo objetivo (strategy.ts).
 * Escolha de CONSTRUÇÃO — não muda a probabilidade de nenhum jogo:
 * - faixas: equilibra frequencia/atraso/repeticao (mistura 50% rumo a
 *   terços iguais), sem um sinal dominar a montagem.
 * - cravar: reduz repeticao pela metade (menos âncora no último sorteio)
 *   e achata frequencia × atraso um rumo ao outro (menos cluster nas
 *   dezenas "da moda", mais cobertura do universo).
 * Significado dos pesos (core/sharkEngine.ts): frequencia = frequência
 * recente; atraso = concursos sem sair; repeticao = alvo de dezenas
 * repetidas do último sorteio (repIdeal = tamanho × repeticao × 2).
 */
function ajustarPesosPorObjetivo(
  pesos: { frequencia: number; atraso: number; repeticao: number },
  objective?: GameObjective,
): { frequencia: number; atraso: number; repeticao: number } {
  if (!objective) return pesos;
  const round = (x: number) => Math.round(x * 10000) / 10000;
  if (objective === "faixas") {
    const third = 1 / 3;
    return {
      frequencia: round(pesos.frequencia * 0.5 + third * 0.5),
      atraso: round(pesos.atraso * 0.5 + third * 0.5),
      repeticao: round(pesos.repeticao * 0.5 + third * 0.5),
    };
  }
  const meanFA = (pesos.frequencia + pesos.atraso) / 2;
  return {
    frequencia: round(pesos.frequencia * 0.5 + meanFA * 0.5),
    atraso: round(pesos.atraso * 0.5 + meanFA * 0.5),
    repeticao: round(pesos.repeticao * 0.5),
  };
}

/**
 * Diversificação do conjunto entregue: gera-se 3× candidatos (teto 60) e
 * seleciona-se `count` equilibrando a cobertura de todo o volante na
 * leva (uso de cada dezena), com teto de sobreposição par a par
 * (overlapCap; cravar aperta 1 a mais). Só os selecionados são
 * persistidos/devolvidos. Jogo único e estratégia manual não passam
 * por aqui (intactos).
 */
const CANDIDATE_FACTOR = 3;
const MAX_CANDIDATES = 60;
function candidateCountFor(count: number, strategy: string): number {
  if (count <= 1 || strategy === "manual") return count;
  return Math.min(count * CANDIDATE_FACTOR, MAX_CANDIDATES);
}
function selectFinalGames<T extends { jogo: number[] }>(
  candidatos: T[],
  count: number,
  totalNumbers: number,
  qty: number,
  objective?: GameObjective,
): T[] {
  if (candidatos.length <= count) return candidatos;
  const cap = Math.max(0, overlapCap(totalNumbers, qty) - (objective === "cravar" ? 1 : 0));
  return selectDiversified(candidatos, count, (c) => c.jogo, cap);
}


/**
 * Reforço dentro do motor existente (um motor só): antes da seleção
 * final diversificada, os candidatos que o motor já gerou são ordenados
 * pelo fitness de construção — escore único de todos os sinais (com
 * perfil calibrado por walk-forward nos sorteios), soma/paridade/
 * consecutivos/amplitude/repetições nas faixas históricas e penalidade
 * de combinação popular. Não cria motor novo nem muda probabilidade:
 * só escolhe os candidatos mais bem construídos do próprio motor.
 */
function rankCandidates<T extends { jogo: number[] }>(
  _lotteryId: string,
  _draws: number[][],
  candidatos: T[],
  _objective?: GameObjective,
): T[] {
  // Frequência, atraso, quente/frio, moldura e tendência são descritivos,
  // não critérios de ordenação. A seleção final usa diversidade, overlapCap
  // e uso balanceado das dezenas em selectDiversified().
  return candidatos;
}

router.post("/lottery/generate", requireAuth, async (req: Request, res: Response) => {
  // Rota legada — encaminha para o Shark Engine via /api/games/generate.
  // Exige JWT como a rota nova: nenhuma página do frontend chama esta rota
  // (Generator usa /api/games/generate, já autenticada) — nada quebra.
  const body = parseBody(legacyGenerateSchema, req, res);
  if (!body) return;
  const { gameType, lotteryId, quantity, numbersCount, amountOfGames, gamesCount, strategy = 'mixed', objective } = body;
  const finalLotteryId  = lotteryId || gameType || 'megasena';
  const finalGamesCount = gamesCount || amountOfGames || 1;
  const finalNumbers    = numbersCount || quantity;

  const lottery = getLotteryRule(finalLotteryId) || LOTTERIES[0];
  const effectiveStrategy = ["super6", "super5", "lotinha", "chispaloto"].includes(finalLotteryId) ? "engine" : strategy;
  const qty     = finalNumbers
    ? Math.min(Math.max(finalNumbers, lottery.minNumbers), lottery.totalNumbers)
    : lottery.minNumbers;
  // (2.6) teto de jogos por requisição: 20 (antes 50).
  const count = Math.min(Math.max(finalGamesCount, 1), MAX_GAMES_PER_REQUEST);

  try {
    const draws     = await fetchAnalysisHistoricalDraws(finalLotteryId, 30);
    const drawsUsed = draws.length;
    if (drawsUsed < 2) { res.status(503).json({ message: 'Sorteios indisponíveis no momento.' }); return; }

    // (Fase 4) strategy 'engine': jogos do novo motor estatístico, mantendo
    // o formato de resposta da rota legada.
    const candidateCount = candidateCountFor(count, effectiveStrategy);
    if (effectiveStrategy === 'engine') {
      const engineGames = await generateEngineGames(finalLotteryId, draws, candidateCount, qty, undefined, objective);
      const selecionados = selectFinalGames(
        rankCandidates(finalLotteryId, draws, engineGames.map(g => ({ jogo: g.numbers, logic: g.logic, explanation: g.explanation, fitScore: g.fitScore })), objective),
        count, lottery.totalNumbers, qty, objective,
      );
      res.json(selecionados.map(g => ({
        numbers: g.jogo,
        strategy: effectiveStrategy,
        objective: objective ?? null,
        logic: g.logic,
        explanation: g.explanation,
        sharkScore: Math.round(g.fitScore * 100),
        sharkOrigem: 'lottery-engine',
        dataSource: `${drawsUsed} sorteios reais — motor estatístico local`,
      })));
      return;
    }

    const pesosEstrategia = ajustarPesosPorObjetivo(
      STRATEGY_PESOS[effectiveStrategy] || STRATEGY_PESOS.mixed,
      objective,
    );
    const { jogos: candidatos } = gerarJogosMaster(draws, candidateCount, lottery.totalNumbers, qty, pesosEstrategia, finalLotteryId);
    const jogos = selectFinalGames(rankCandidates(finalLotteryId, draws, candidatos, objective), count, lottery.totalNumbers, qty, objective);

    res.json(jogos.map(j => ({
      numbers: j.jogo,
      strategy: effectiveStrategy,
      objective: objective ?? null,
      sharkScore: j.score,
      sharkOrigem: j.origem,
      dataSource: `${drawsUsed} sorteios reais`,
    })));
  } catch (err) {
    logger.error({ err }, "lottery/generate: falha ao gerar jogos");
    res.status(500).json({ message: "Erro interno ao gerar jogos" });
  }
});

// GET /api/user/games — busca os jogos salvos DO USUÁRIO AUTENTICADO (2.2)
router.get("/user/games", requireAuth, async (req: Request, res: Response) => {
  try {
    const games = await db
      .select()
      .from(userGamesTable)
      .where(eq(userGamesTable.userId, req.user!.id))
      .orderBy(desc(userGamesTable.createdAt))
      .limit(500);

    const formatted = games.map(g => ({
      id: g.id,
      lotteryId: g.lotteryId,
      gameType: g.lotteryId,
      numbers: g.selectedNumbers as number[],
      selectedNumbers: g.selectedNumbers as number[],
      strategy: g.strategy,
      confidence: g.confidence ? Number(g.confidence) : undefined,
      reasoning: g.reasoning,
      dataSource: g.dataSource,
      sharkScore: g.sharkScore ? Number(g.sharkScore) : undefined,
      sharkOrigem: g.sharkOrigem,
      sharkContexto: g.sharkContexto,
      matches: g.matches,
      prizeWon: g.prizeWon,
      specialChoice: g.specialChoice,
      checkMode: g.checkMode,
      ticketValue: Number(g.ticketValue),
      paidValue: g.paidValue != null ? Number(g.paidValue) : null,
      contestNumber: g.contestNumber,
      status: g.status,
      hits: g.hits,
      createdAt: g.createdAt.toISOString(),
    }));

    res.json(formatted);
  } catch (err) {
    logger.error({ err }, "user/games: falha ao buscar jogos salvos");
    res.status(500).json({ message: 'Erro ao buscar jogos salvos' });
  }
});

// POST /api/user/games — salva um jogo no banco de dados, com dono (2.2)
router.post("/user/games", requireAuth, async (req: Request, res: Response) => {
  const body = parseBody(saveGameSchema, req, res);
  if (!body) return;
  try {
    const {
      lotteryId, gameType, selectedNumbers, numbers,
      strategy, confidence, reasoning, dataSource,
      sharkScore, sharkOrigem, sharkContexto,
      matches, prizeWon, contestNumber, specialChoice, checkMode, ticketValue, paidValue,
    } = body;

    const finalLotteryId = lotteryId || gameType || 'megasena';
    const finalNumbers   = selectedNumbers || numbers || [];
    if (finalNumbers.length === 0) {
      res.status(400).json({ message: "Informe os números do jogo" });
      return;
    }
    const finalSpecialChoice = sanitizeSpecialChoice(finalLotteryId, specialChoice);
    if (finalSpecialChoice === undefined) {
      res.status(400).json({ message: finalLotteryId === "maismilionaria"
        ? "A +Milionária exige de 2 a 6 trevos diferentes entre 1 e 6."
        : "Mês da sorte inválido — informe um mês de janeiro a dezembro" });
      return;
    }
    const modeCheck = sanitizeCheckMode(finalLotteryId, finalNumbers.length, checkMode, ticketValue);
    if ("error" in modeCheck) {
      res.status(400).json({ message: modeCheck.error });
      return;
    }

    const [inserted] = await db
      .insert(userGamesTable)
      .values({
        userId: req.user!.id,
        lotteryId: finalLotteryId,
        selectedNumbers: finalNumbers,
        strategy: strategy || 'mixed',
        confidence: confidence != null ? String(confidence) : null,
        reasoning: reasoning || null,
        dataSource: dataSource || null,
        sharkScore: sharkScore != null ? String(sharkScore) : null,
        sharkOrigem: sharkOrigem || null,
        sharkContexto: sharkContexto || null,
        matches: matches ?? 0,
        prizeWon: prizeWon ?? '0',
        specialChoice: finalSpecialChoice,
        checkMode: modeCheck.checkMode,
        ticketValue: String(modeCheck.ticketValue),
        paidValue: paidValue != null ? String(paidValue) : null,
        contestNumber: contestNumber || null,
        status: 'pending',
        hits: 0,
      })
      .returning();

    res.status(201).json({
      id: inserted.id,
      lotteryId: inserted.lotteryId,
      gameType: inserted.lotteryId,
      numbers: inserted.selectedNumbers,
      selectedNumbers: inserted.selectedNumbers,
      strategy: inserted.strategy,
      confidence: inserted.confidence ? Number(inserted.confidence) : undefined,
      reasoning: inserted.reasoning,
      dataSource: inserted.dataSource,
      sharkScore: inserted.sharkScore ? Number(inserted.sharkScore) : undefined,
      sharkOrigem: inserted.sharkOrigem,
      sharkContexto: inserted.sharkContexto,
      matches: inserted.matches,
      prizeWon: inserted.prizeWon,
      specialChoice: inserted.specialChoice,
      checkMode: inserted.checkMode,
      ticketValue: Number(inserted.ticketValue),
      paidValue: inserted.paidValue != null ? Number(inserted.paidValue) : null,
      contestNumber: inserted.contestNumber,
      status: inserted.status,
      hits: inserted.hits,
      createdAt: inserted.createdAt.toISOString(),
    });
  } catch (err) {
    logger.error({ err }, "user/games: falha ao salvar jogo");
    res.status(500).json({ message: 'Erro ao salvar jogo' });
  }
});

// POST /api/user/games/check — confere jogos pendentes DO USUÁRIO contra o
// último resultado real e grava o prêmio (prizeWon) a partir do rateio,
// incluindo as faixas da etapa 2: 2º sorteio da Dupla Sena (hits gravado =
// maior acerto entre os dois sorteios) e time do coração/mês da sorte
// quando a escolha guardada no jogo bate com o sorteado.
// Retroativo: jogos já conferidos do concurso mais recente são
// recalculados e o prêmio só SOBE — cobre prizeWon zerado (conferido
// antes da correção ou sem rateio na fonte), prêmio parcial (só 1º
// sorteio) e jogo marcado lost que premiava no 2º sorteio/time/mês.
// Sem rateio na fonte, prizeWon fica como está — valor nunca é inventado
// (lib/prize.ts).
router.post("/user/games/check", requireAuth, async (req: Request, res: Response) => {
  try {
    // 1. Jogos pendentes + jogos já conferidos recentes (candidatos ao
    // retroativo; o filtro do concurso exato acontece depois da busca).
    const pendingGames = await db
      .select()
      .from(userGamesTable)
      .where(and(eq(userGamesTable.status, 'pending'), eq(userGamesTable.userId, req.user!.id)));

    const checkedGames = await db
      .select()
      .from(userGamesTable)
      .where(and(
        inArray(userGamesTable.status, ['won', 'lost']),
        eq(userGamesTable.userId, req.user!.id),
      ))
      .orderBy(desc(userGamesTable.createdAt))
      .limit(500);

    if (pendingGames.length === 0 && checkedGames.length === 0) {
      res.json({ updatedCount: 0, checked: 0, skipped: 0 }); return;
    }

    // 2. Loterias únicas presentes nos jogos a conferir/preencher
    const lotteryIds = [...new Set([...pendingGames, ...checkedGames].map(g => g.lotteryId))];

    // 3. Busca o último resultado (com rateio e extras da etapa 2, quando
    // a fonte traz) de cada loteria
    const drawResults: Record<string, {
      numbers: number[];
      contestNumber: number;
      drawDate: string;
      prizeTiers: PrizeTier[];
      prizeExtras: Omit<PrizeExtras, 'specialChoice'>;
    }> = {};

    await Promise.allSettled(
      lotteryIds.map(async (lotteryId) => {
        const data = await fetchLatestDraw(lotteryId);
        if (!data) return;
        const numbers =
          data.dezenas?.map(Number) ||
          data.listaDezenas?.map(Number) ||
          [];
        if (numbers.length > 0) {
          drawResults[lotteryId] = {
            numbers,
            contestNumber: data.numero || data.contestNumber || 0,
            drawDate: data.dataApuracao || '',
            prizeTiers: parsePrizeTiers(data),
            prizeExtras: prizeExtrasFromDraw(lotteryId, data),
          };
        }
      })
    );

    // 4. Mínimo de acertos para ganhar algum prêmio por modalidade
    const MIN_HITS: Record<string, number> = {
      megasena:  4,
      lotofacil: 11,
      quina:     2,
      lotomania: 15,
      duplasena: 3,
      timemania: 3,
      diadesorte: 4,
      supersete: 3,
    };

    let updatedCount = 0;
    let skippedCount = 0;

    for (const game of pendingGames) {
      const draw = drawResults[game.lotteryId];
      if (!draw) continue; // Sem resultado disponível — mantém pending

      // (correção) Jogo de outro concurso (ex.: gerado para o próximo
      // concurso) NÃO é conferido contra este resultado — fica pending.
      // Antes, um jogo do concurso 3849 era marcado won/lost com os
      // acertos do concurso 3848, um resultado falso no histórico.
      if (game.contestNumber != null && game.contestNumber !== draw.contestNumber) {
        skippedCount++;
        continue;
      }

      const gameNumbers  = game.selectedNumbers as number[];
      // Prêmio pelo rateio (dezenas extras via soma combinatória em cada
      // sorteio; faixa de time/mês só com escolha guardada batendo).
      // Sem rateio, amount = 0 e prizeWon não é tocado.
      const prize        = calculateGamePrize({
        lotteryId: game.lotteryId,
        selectedNumbers: gameNumbers,
        drawNumbers: draw.numbers,
        tiers: draw.prizeTiers,
        extras: { ...draw.prizeExtras, specialChoice: game.specialChoice },
        checkMode: game.checkMode,
        ticketValue: game.ticketValue,
      });
      const hitsCount    = prize.hits;
      const minHits      = MIN_HITS[game.lotteryId] ?? Math.ceil(gameNumbers.length * 0.6);
      // amount > 0 cobre a faixa de 0 acertos da Lotomania e as faixas de
      // time/mês, que o mínimo de acertos sozinho marcaria como lost.
      // Na alternativa quem manda é a tabela: 12 acertos em 19 dezenas é
      // lost (foi o caso do Alex), mesmo acima do mínimo oficial.
      const won          = prize.mode === "alternative"
        ? prize.amount > 0
        : game.lotteryId === "maismilionaria"
          ? prize.amount > 0
          : hitsCount >= minHits || prize.amount > 0;

      await db
        .update(userGamesTable)
        .set({
          matches:       hitsCount,
          hits:          hitsCount,
          status:        won ? 'won' : 'lost',
          contestNumber: game.contestNumber || draw.contestNumber,
          ...(prize.amount > 0 ? { prizeWon: prize.prizeWon } : {}),
        })
        .where(eq(userGamesTable.id, game.id));

      updatedCount++;
    }

    // 5. Retroativo: jogo já conferido do concurso mais recente é
    // recalculado com o rateio/extras atuais e o prêmio só sobe (nunca
    // rebaixa). Só o concurso exato — rateio de outro concurso nunca é
    // aplicado. Jogo sem escolha guardada não ganha faixa de time/mês.
    for (const game of checkedGames) {
      const draw = drawResults[game.lotteryId];
      if (!draw || game.contestNumber == null || game.contestNumber !== draw.contestNumber) {
        continue;
      }
      const prize = calculateGamePrize({
        lotteryId: game.lotteryId,
        selectedNumbers: game.selectedNumbers as number[],
        drawNumbers: draw.numbers,
        tiers: draw.prizeTiers,
        extras: { ...draw.prizeExtras, specialChoice: game.specialChoice },
        checkMode: game.checkMode,
        ticketValue: game.ticketValue,
      });
      if (prize.amount <= prizeWonValue(game.prizeWon)) continue;
      await db
        .update(userGamesTable)
        .set({ prizeWon: prize.prizeWon, status: 'won', matches: prize.hits, hits: prize.hits })
        .where(eq(userGamesTable.id, game.id));
      updatedCount++;
    }

    res.json({ updatedCount, checked: pendingGames.length, skipped: skippedCount });
  } catch (err) {
    logger.error({ err }, "user/games/check: falha ao conferir jogos");
    res.status(500).json({ message: 'Erro ao conferir jogos' });
  }
});

// GET /api/games — busca jogos salvos DO USUÁRIO AUTENTICADO (2.2)
router.get("/games", requireAuth, async (req: Request, res: Response) => {
  try {
    const limit = parseInt(req.query.limit as string) || 50;
    const games = await db
      .select()
      .from(userGamesTable)
      .where(eq(userGamesTable.userId, req.user!.id))
      .orderBy(desc(userGamesTable.createdAt))
      .limit(limit);

    const formatted = games.map(g => ({
      id: g.id,
      lotteryId: g.lotteryId,
      selectedNumbers: g.selectedNumbers as number[],
      strategy: g.strategy,
      confidence: g.confidence ? Number(g.confidence) : undefined,
      reasoning: g.reasoning,
      sharkScore: g.sharkScore ? Number(g.sharkScore) : undefined,
      sharkOrigem: g.sharkOrigem,
      sharkContexto: g.sharkContexto,
      matches: g.matches,
      prizeWon: g.prizeWon,
      specialChoice: g.specialChoice,
      checkMode: g.checkMode,
      ticketValue: Number(g.ticketValue),
      contestNumber: g.contestNumber,
      status: g.status,
      hits: g.hits,
      createdAt: g.createdAt.toISOString(),
    }));

    res.json(formatted);
  } catch {
    res.json([]);
  }
});

// GET /api/games/celebrations/pending — prêmios do usuário cuja
// comemoração ainda não foi visualizada (uma vez por jogo/prêmio, em
// qualquer aparelho — o registro é no servidor, não no navegador).
router.get("/games/celebrations/pending", requireAuth, async (req: Request, res: Response) => {
  try {
    const games = await db
      .select()
      .from(userGamesTable)
      .where(eq(userGamesTable.userId, req.user!.id))
      .orderBy(desc(userGamesTable.createdAt));
    const pending = pendingCelebrations(games).map(g => ({
      id: g.id,
      lotteryId: g.lotteryId,
      prizeWon: g.prizeWon,
      contestNumber: g.contestNumber,
      hits: g.hits,
    }));
    res.json(pending);
  } catch (err) {
    logger.error({ err }, "games/celebrations: falha ao buscar pendentes");
    res.status(500).json({ message: 'Erro ao buscar comemorações pendentes' });
  }
});

// POST /api/games/celebrations/seen — marca comemorações como vistas
// (somente jogos do próprio usuário). Idempotente: marcar de novo não
// muda nada. Grava o valor comemorado; se o prêmio mudar depois
// (rateio retroativo), volta a ficar pendente uma única vez.
router.post("/games/celebrations/seen", requireAuth, async (req: Request, res: Response) => {
  try {
    const rawIds = (req.body as { gameIds?: unknown })?.gameIds;
    const gameIds = Array.isArray(rawIds)
      ? [...new Set(rawIds.filter((id): id is number => Number.isInteger(id) && (id as number) > 0))].slice(0, 200)
      : [];
    if (gameIds.length === 0) {
      res.status(400).json({ message: 'Informe gameIds com os jogos comemorados' });
      return;
    }
    const updated = await db
      .update(userGamesTable)
      .set({
        celebrationSeenAt: new Date(),
        celebrationSeenPrize: sql`${userGamesTable.prizeWon}`,
      })
      .where(and(
        eq(userGamesTable.userId, req.user!.id),
        inArray(userGamesTable.id, gameIds),
      ))
      .returning({ id: userGamesTable.id });
    res.json({ success: true, marked: updated.map(g => g.id) });
  } catch (err) {
    logger.error({ err }, "games/celebrations: falha ao marcar como vista");
    res.status(500).json({ message: 'Erro ao marcar comemoração como vista' });
  }
});

// DELETE /api/games/:id — remove um jogo específico DO PRÓPRIO USUÁRIO (2.2)
router.delete("/games/:id", requireAuth, async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) { res.status(400).json({ message: 'ID inválido' }); return; }
    const deleted = await db
      .delete(userGamesTable)
      .where(and(eq(userGamesTable.id, id), eq(userGamesTable.userId, req.user!.id)))
      .returning({ id: userGamesTable.id });
    if (deleted.length === 0) {
      res.status(404).json({ message: 'Jogo não encontrado' });
      return;
    }
    res.json({ success: true, deleted: id });
  } catch (err) {
    logger.error({ err }, "games: falha ao deletar jogo");
    res.status(500).json({ message: 'Erro ao deletar jogo' });
  }
});

// DELETE /api/games — apaga SOMENTE os jogos do usuário autenticado (2.2).
// Antes esta rota apagava TODOS os jogos do banco, sem autenticação.
router.delete("/games", requireAuth, async (req: Request, res: Response) => {
  try {
    const deleted = await db
      .delete(userGamesTable)
      .where(eq(userGamesTable.userId, req.user!.id))
      .returning({ id: userGamesTable.id });
    res.json({ success: true, message: 'Seus jogos foram removidos com sucesso.', deletedCount: deleted.length });
  } catch (err) {
    logger.error({ err }, "games: falha ao limpar jogos");
    res.status(500).json({ message: 'Erro ao limpar jogos' });
  }
});

// Pesos por estratégia — define o comportamento do Shark Engine por modo
const STRATEGY_PESOS: Record<string, { frequencia: number; atraso: number; repeticao: number }> = {
  hot:      { frequencia: 0.70, atraso: 0.15, repeticao: 0.15 },
  cold:     { frequencia: 0.15, atraso: 0.70, repeticao: 0.15 },
  mixed:    { frequencia: 0.50, atraso: 0.30, repeticao: 0.20 },
  ai:       { frequencia: 0.40, atraso: 0.40, repeticao: 0.20 },
  shark:    { frequencia: 0.50, atraso: 0.30, repeticao: 0.20 },
  avancado: { frequencia: 0.30, atraso: 0.25, repeticao: 0.20 }, // não usado — engine própria
};

const STRATEGY_LABEL: Record<string, string> = {
  hot:      'Números Quentes',
  cold:     'Dezenas Frias',
  mixed:    'Estratégia Mista',
  ai:       'IA Avançada',
  shark:    'Motor Shark Master',
  avancado: 'Motor Avançado (Ensemble)',
  engine:   'Motor Estatístico (Fase 4)',
};

const STRATEGY_REASONING: Record<string, string> = {
  hot:      'Análise dos 30 últimos sorteios — prioriza dezenas com alta frequência recente (quentes)',
  cold:     'Análise dos 30 últimos sorteios — prioriza dezenas com maior atraso acumulado (frias/vencidas)',
  mixed:    'Análise dos 30 últimos sorteios — combina quentes (frequência recente) + frias (atraso) equilibrado',
  ai:       'Análise dos 30 últimos sorteios — pesos iguais para frequência recente e atraso, análise estatística completa',
  shark:    'Motor Shark Master — desdobramento quente/fria com score de variação sobre os 30 últimos sorteios',
  avancado: 'Motor Avançado Ensemble — correlação (co-ocorrência), decaimento exponencial, periodicidade e centralidade por autovetor (PCA-lite)',
  engine:   'Motor estatístico local — jogos montados a partir de padrões históricos dos 30 últimos sorteios; não prevê resultados nem aumenta a probabilidade de acerto',
};


// GET /api/user/finance — histórico de gastos e retorno do usuário.
// Gasto só com valor real conhecido (paidValue informado ou bilhete da
// alternativa); jogo sem valor não inventa gasto (lib/finance.ts).
router.get("/user/finance", requireAuth, async (req: Request, res: Response) => {
  try {
    const period = typeof req.query.period === "string" ? req.query.period : "all";
    const periodDays = period === "30d" ? 30 : period === "90d" ? 90 : period === "365d" ? 365 : undefined;
    const lotteryId = typeof req.query.lotteryId === "string" && req.query.lotteryId ? req.query.lotteryId : undefined;
    const games = await db
      .select()
      .from(userGamesTable)
      .where(eq(userGamesTable.userId, req.user!.id))
      .orderBy(desc(userGamesTable.createdAt))
      .limit(2000);
    res.json({ period, lotteryId: lotteryId ?? null, ...summarizeFinance(games, { periodDays, lotteryId }) });
  } catch (err) {
    logger.error({ err }, "user/finance: falha ao resumir gastos e retorno");
    res.status(500).json({ message: "Erro ao buscar histórico de gastos" });
  }
});

// POST /api/user/games/check-import — conferência automática de bilhetes
// colados (um jogo por linha, formato do "Copiar todos os jogos").
// Confere contra o resultado real do concurso (ou o mais recente),
// prêmio pela mesma tabela/rateio já implementados; salva no histórico
// só se o usuário pedir.
router.post("/user/games/check-import", requireAuth, async (req: Request, res: Response) => {
  const body = parseBody(checkImportSchema, req, res);
  if (!body) return;
  try {
    const rule = getLotteryRule(body.lotteryId);
    if (!rule) {
      res.status(400).json({ message: "Modalidade desconhecida" });
      return;
    }
    const { games, errors } = parseTickets(body.text, {
      minNumber: rule.startNumber,
      maxNumber: rule.startNumber + rule.totalNumbers - 1,
    });
    if (games.length === 0) {
      res.status(400).json({ message: "Nenhum jogo válido no texto colado", errors });
      return;
    }

    // Resultado real: concurso pedido ou o mais recente (com rateio).
    let drawNumbers: number[] | null = null;
    let contestNumber = body.contestNumber ?? null;
    let prizeTiers: PrizeTier[] = [];
    let prizeExtras: Omit<PrizeExtras, "specialChoice"> = {};
    const latest = await fetchLatestDraw(body.lotteryId);
    const latestContest = latest?.numero || latest?.contestNumber || null;
    if (!contestNumber || contestNumber === latestContest) {
      if (latest) {
        drawNumbers = latest.dezenas?.map(Number) || latest.listaDezenas?.map(Number) || [];
        contestNumber = latestContest;
        prizeTiers = parsePrizeTiers(latest);
        prizeExtras = prizeExtrasFromDraw(body.lotteryId, latest);
      }
    } else {
      drawNumbers = await fetchDrawByContest(body.lotteryId, contestNumber);
      // Rateio de concurso antigo nem sempre vem na fonte: sem rateio,
      // prêmio oficial fica 0 com aviso — valor nunca é inventado.
    }
    if (!drawNumbers || drawNumbers.length === 0 || !contestNumber) {
      res.status(503).json({ message: "Resultado desse concurso indisponível no momento — tente de novo em instantes" });
      return;
    }

    const results = [];
    for (const numbers of games) {
      const modeCheck = sanitizeCheckMode(body.lotteryId, numbers.length, body.checkMode, body.ticketValue);
      if ("error" in modeCheck) {
        results.push({ numbers, error: modeCheck.error });
        continue;
      }
      const prize = calculateGamePrize({
        lotteryId: body.lotteryId,
        selectedNumbers: numbers,
        drawNumbers,
        tiers: prizeTiers,
        extras: { ...prizeExtras, specialChoice: null },
        checkMode: modeCheck.checkMode,
        ticketValue: modeCheck.ticketValue,
      });
      let savedId: number | null = null;
      if (body.save) {
        const [inserted] = await db.insert(userGamesTable).values({
          userId: req.user!.id,
          lotteryId: body.lotteryId,
          selectedNumbers: numbers,
          strategy: "manual",
          checkMode: modeCheck.checkMode,
          ticketValue: String(modeCheck.ticketValue),
          paidValue: body.paidValue != null ? String(body.paidValue) : null,
          contestNumber,
          matches: prize.hits,
          hits: prize.hits,
          prizeWon: prize.prizeWon,
          status: prize.amount > 0 ? "won" : "lost",
          dataSource: "Bilhete colado — conferência automática",
        }).returning();
        savedId = inserted.id;
      }
      results.push({
        numbers,
        hits: prize.hits,
        prize: prize.amount,
        prizeWon: prize.prizeWon,
        checkMode: modeCheck.checkMode,
        savedId,
      });
    }

    const totalPrize = results.reduce((sum, r) => sum + ("prize" in r ? (r.prize ?? 0) : 0), 0);
    res.json({
      lotteryId: body.lotteryId,
      contestNumber,
      drawNumbers,
      results,
      errors,
      totalPrize: Math.round(totalPrize * 100) / 100,
      saved: body.save,
    });
  } catch (err) {
    logger.error({ err }, "user/games/check-import: falha na conferência de bilhetes");
    res.status(500).json({ message: "Erro ao conferir bilhetes" });
  }
});

router.post("/games/generate", requireAuth, async (req: Request, res: Response) => {
  const generationStartedAt = Date.now();
  const body = parseBody(generateGamesSchema, req, res);
  if (!body) return;
  const { lotteryId = 'megasena', numbersCount, gamesCount = 1, strategy = 'mixed', objective, specialChoice, checkMode, ticketValue } = body;
  // Etapa 2: time do coração (Timemania) / mês da sorte (Dia de Sorte)
  // escolhido pelo usuário vale para todos os jogos gerados nesta chamada.
  const finalSpecialChoice = sanitizeSpecialChoice(lotteryId, specialChoice);
  if (finalSpecialChoice === undefined) {
    res.status(400).json({ message: lotteryId === "maismilionaria"
      ? "A +Milionária exige de 2 a 6 trevos diferentes entre 1 e 6."
      : "Mês da sorte inválido — informe um mês de janeiro a dezembro" });
    return;
  }

  const lottery = getLotteryRule(lotteryId) || LOTTERIES[0];
  const effectiveStrategy = ["super6", "super5", "lotinha", "chispaloto", "maismilionaria"].includes(lotteryId) ? "engine" : strategy;
  // A +Milionária permite no máximo 12 dezenas na matriz principal; não
  // aceitar nem truncar silenciosamente pedidos acima do limite oficial.
  if (lotteryId === "maismilionaria" && numbersCount != null && numbersCount > lottery.maxNumbers) {
    res.status(400).json({ message: "A +Milionária permite de 6 a 12 dezenas na matriz principal." });
    return;
  }
  // Nas demais modalidades mantém-se o comportamento histórico do motor.
  const maxQty = lotteryId === "maismilionaria" ? lottery.maxNumbers : lottery.totalNumbers;
  const qty   = Math.min(Math.max(numbersCount || lottery.minNumbers, lottery.minNumbers), maxQty);
  const modeCheck = sanitizeCheckMode(lotteryId, qty, checkMode, ticketValue);
  if ("error" in modeCheck) {
    res.status(400).json({ message: modeCheck.error });
    return;
  }
  // (2.6) teto de jogos por requisição: 20 (antes 100).
  const count = Math.min(Math.max(gamesCount, 1), MAX_GAMES_PER_REQUEST);

  try {
    // Histórico é carregado sob demanda, somente se o legado for selecionado
    // ou acionado como fallback. A cobertura não espera fontes externas.
    let draws: Awaited<ReturnType<typeof fetchAnalysisHistoricalDraws>> = [];
    let drawsUsed = 0;

    // Pesos: usa do request se veio (estratégia shark com pesos customizados), senão usa o padrão da estratégia
    const pesosReq = body.pesos;
    const pesosEstrategia = STRATEGY_PESOS[strategy] || STRATEGY_PESOS.mixed;
    const pesosBase = (strategy === 'shark' && pesosReq && typeof pesosReq === 'object')
      ? {
          frequencia: Math.max(0.05, Math.min(0.90, Number(pesosReq.frequencia) || pesosEstrategia.frequencia)),
          atraso:     Math.max(0.05, Math.min(0.90, Number(pesosReq.atraso)     || pesosEstrategia.atraso)),
          repeticao:  Math.max(0.05, Math.min(0.90, Number(pesosReq.repeticao)  || pesosEstrategia.repeticao)),
        }
      : pesosEstrategia;
    // Objetivo ajusta os pesos de construção (ver ajustarPesosPorObjetivo);
    // pesosUsados no contexto registra o resultado final aplicado.
    const pesosFinais = ajustarPesosPorObjetivo(pesosBase, objective);

    // Façade única: por padrão preserva exatamente o despacho legado.
    // Coverage só roda quando ENABLE_COVERAGE_ENGINE=true e a modalidade está explicitamente allowlisted.
    type LegacyGeneration = {
      jogos: Array<{ jogo: number[]; score: number; origem: string }>;
      contexto: { totalValidados: number; hot: number[]; warm: number[]; cold: number[]; totalCandidatos: number; estrategiasUsadas: string[] };
    };
    const candidateCount = candidateCountFor(count, effectiveStrategy);
    const facade = await generateWithFacade<LegacyGeneration>(
      { lotteryId, strategy: strategy === "legacy" ? "legacy" : "auto", ticketCost: Math.round(modeCheck.ticketValue * 100), maxGames: count, ticketSize: qty, seed: Date.now() >>> 0 },
      async () => {
        try {
          draws = await fetchAnalysisHistoricalDraws(lotteryId, 30);
        } catch (historyError) {
          logger.warn({ err: historyError, lotteryId }, "generation.history_unavailable");
        }
        drawsUsed = draws.length;
        if (drawsUsed < 2) {
          throw new Error("HISTORICAL_DRAWS_UNAVAILABLE");
        }
        if (effectiveStrategy === 'engine') {
          const engineGames = await generateEngineGames(lotteryId, draws, candidateCount, qty, undefined, objective);
          const candidatos = engineGames.map(g => ({ jogo: g.numbers, score: Math.round(g.fitScore * 100), origem: 'lottery-engine' }));
          const selected = selectFinalGames(rankCandidates(lotteryId, draws, candidatos, objective), count, lottery.totalNumbers, qty, objective);
          const validation = validateGeneratedGames({ lotteryId, games: selected.map((game) => game.jogo), expectedGames: count, expectedNumbers: qty });
          if (!validation.valid) throw new Error("LEGACY_OUTPUT_INVALID:" + validation.errors.join("|"));
          return {
            jogos: selected,
            contexto: { totalValidados: candidatos.length, hot: [], warm: [], cold: [], totalCandidatos: candidatos.length, estrategiasUsadas: ['engine'] },
          };
        }
        const legacy = strategy === 'avancado'
          ? gerarJogosAvancado(draws, candidateCount, lottery.totalNumbers, qty, lotteryId, objective)
          : gerarJogosMaster(draws, candidateCount, lottery.totalNumbers, qty, pesosFinais, lotteryId);
        const selected = selectFinalGames(rankCandidates(lotteryId, draws, legacy.jogos, objective), count, lottery.totalNumbers, qty, objective);
        const validation = validateGeneratedGames({ lotteryId, games: selected.map((game) => game.jogo), expectedGames: count, expectedNumbers: qty });
        if (!validation.valid) throw new Error("LEGACY_OUTPUT_INVALID:" + validation.errors.join("|"));
        return {
          jogos: selected,
          contexto: legacy.contexto,
        };
      },
      (coverageRequest) => {
        const result = runCoverage(coverageRequest);
        const validation = validateGeneratedGames({
          lotteryId,
          games: result.tickets.map((ticket) => ticket.numbers),
          expectedGames: count,
          expectedNumbers: qty,
        });
        if (!validation.valid) throw new Error("COVERAGE_OUTPUT_INVALID:" + validation.errors.join("|"));
        return result;
      },
    );
    let jogos: Array<{ jogo: number[]; score: number; origem: string }>;
    let contexto: { totalValidados: number; hot: number[]; warm: number[]; cold: number[]; totalCandidatos: number; estrategiasUsadas: string[] };
    let coverageResult: PortfolioResult | null = null;
    if (facade.engine === "coverage") {
      const result = facade.result as PortfolioResult;
      coverageResult = result;
      jogos = result.tickets.map(ticket => ({ jogo: ticket.numbers, score: 0, origem: "coverage-" + ticket.strategy }));
      contexto = { totalValidados: jogos.length, hot: [], warm: [], cold: [], totalCandidatos: jogos.length, estrategiasUsadas: [result.tickets[0]?.strategy ?? "coverage"] };
    } else {
      const legacy = facade.result as LegacyGeneration;
      jogos = legacy.jogos;
      contexto = legacy.contexto;
    }

    const finalValidation = validateGeneratedGames({
      lotteryId,
      games: jogos.map((game) => game.jogo),
      expectedGames: count,
      expectedNumbers: qty,
    });
    if (!finalValidation.valid) {
      logger.error({ event: "generation.contract_rejected", lotteryId, errors: finalValidation.errors }, "generation output rejected before persistence");
      res.status(502).json({ code: "GENERATION_CONTRACT_VIOLATION", message: "O gerador não produziu a quantidade e o formato de jogos solicitados. Nenhum jogo foi salvo." });
      return;
    }

    // Busca o número do próximo concurso real para registrar no jogo
    let nextContestNumber: number | null = null;
    let nextDrawDate: string | null = null;
    try {
      const latestDraw = await fetchAnalysisLatestDraw(lotteryId);
      if (latestDraw) {
        const declaredNext = latestDraw.numeroConcursoProximo ?? (lotteryId === "chispaloto" ? 0 : ((latestDraw.numero ?? 0) + 1));
        nextContestNumber = declaredNext > 0 ? declaredNext : null;
        nextDrawDate = latestDraw.dataProximoConcurso ?? null;
      }
    } catch { /* ignora — contestNumber ficará null */ }

    const insertValues = jogos.map(result => ({
      userId: req.user!.id,
      lotteryId,
      selectedNumbers: result.jogo,
      strategy: facade.engine === "coverage" ? "coverage" : effectiveStrategy,
      confidence: facade.engine === "coverage" ? null : String(parseFloat(Math.min(0.95, 0.55 + result.score / 600).toFixed(2))),
      reasoning: facade.engine === "coverage" ? `Otimizador combinatório de cobertura dentro do grupo selecionado. Não prevê sorteios nem aumenta a probabilidade individual de uma combinação. ${coverageResult?.guaranteeProof.verified ? "Garantia condicional verificada exaustivamente." : "Nenhuma garantia de cobertura foi emitida."}` : `${STRATEGY_REASONING[effectiveStrategy] || (effectiveStrategy === "engine" ? "Motor estatístico por modalidade" : "Análise Shark")}${objective ? ` | objetivo: ${objective} (construção — não muda a probabilidade)` : ''} | ${contexto.totalValidados} jogos validados`,
      dataSource: drawsUsed > 0
        ? `${drawsUsed} sorteios reais — ${({ super6: "Mega-Sena/CAIXA", super5: "Quina/CAIXA", lotinha: "Lotofácil/CAIXA", chispaloto: "SuperJogo" } as Record<string, string>)[lotteryId] || "CAIXA"}`
        : "Motor de cobertura — sem dependência de histórico externo",
      sharkScore: String(result.score),
      sharkOrigem: result.origem,
      sharkContexto: {
        estrategia:        facade.engine === "coverage" ? "Otimizador de cobertura" : (STRATEGY_LABEL[effectiveStrategy] || effectiveStrategy),
        objective:         objective ?? null,
        pesosUsados:       pesosFinais,
        hot:               contexto.hot.slice(0, 10),
        warm:              contexto.warm.slice(0, 10),
        cold:              contexto.cold.slice(0, 10),
        totalCandidatos:   contexto.totalCandidatos,
        totalValidados:    contexto.totalValidados,
        estrategiasUsadas: contexto.estrategiasUsadas,
        sorteiosAnalisados: drawsUsed,
        coverageEngine: facade.engine,
        fallbackUsed: facade.fallbackUsed,
        fallbackReason: facade.fallbackReason ?? null,
        coverageMetrics: coverageResult?.coverage ?? null,
        guaranteeProof: coverageResult?.guaranteeProof ?? null,
        coverageScope: lotteryId === "maismilionaria" ? "somente matriz principal; trevos não incluídos na prova conjunta"
          : lotteryId === "duplasena" ? "somente a matriz avaliada; não representa prova conjunta dos dois sorteios"
          : lotteryId === "supersete" ? "sete colunas do Super Sete"
          : lotteryId === "lotofacil" || lotteryId === "lotinha" ? "universo completo da modalidade; nenhuma garantia condicional de grupo foi solicitada"
          : "grupo de dezenas informado/selecionado",
        coverageMessage: coverageResult && !coverageResult.guaranteeProof.verified
          ? "Nenhuma garantia de cobertura foi emitida."
          : null,
      },
      matches: 0,
      prizeWon: '0',
      specialChoice: finalSpecialChoice,
      checkMode: modeCheck.checkMode,
      ticketValue: String(modeCheck.ticketValue),
      contestNumber: nextContestNumber,
      status: 'pending',
      hits: 0,
    }));

    const portfolio = analyzePortfolio(lottery, jogos.map((game) => game.jogo));
    const inserted = await db.insert(userGamesTable).values(insertValues.map((value) => ({
      ...value,
      sharkContexto: { ...(value.sharkContexto as Record<string, unknown>), portfolio },
    }))).returning();

    const games = inserted.map(g => ({
      id: g.id,
      lotteryId: g.lotteryId,
      selectedNumbers: g.selectedNumbers as number[],
      strategy: g.strategy,
      confidence: g.confidence ? Number(g.confidence) : undefined,
      reasoning: g.reasoning,
      dataSource: g.dataSource,
      sharkScore: g.sharkScore ? Number(g.sharkScore) : undefined,
      sharkOrigem: g.sharkOrigem,
      sharkContexto: g.sharkContexto,
      matches: g.matches,
      prizeWon: g.prizeWon,
      specialChoice: g.specialChoice,
      checkMode: g.checkMode,
      ticketValue: Number(g.ticketValue),
      contestNumber: g.contestNumber,
      createdAt: g.createdAt.toISOString(),
      portfolio,
    }));

    logger.info({
      event: "generation.completed",
      lotteryId,
      engine: facade.engine,
      fallbackUsed: facade.fallbackUsed,
      fallbackReason: facade.fallbackReason ?? null,
      requestedGames: count,
      returnedGames: games.length,
      validGames: games.length,
      durationMs: Date.now() - generationStartedAt,
      historicalDrawsUsed: drawsUsed,
    }, "games/generate completed");
    res.json(games);
  } catch (err) {
    const doubleEngineFailure = err instanceof FacadeGenerationError;
    const historyUnavailable = err instanceof Error && err.message === "HISTORICAL_DRAWS_UNAVAILABLE";
    logger.error({
      event: "generation.failed",
      lotteryId,
      durationMs: Date.now() - generationStartedAt,
      failureCode: doubleEngineFailure ? err.code : historyUnavailable ? "HISTORICAL_DRAWS_UNAVAILABLE" : "GENERATION_FAILED",
      err,
    }, "games/generate failed");
    if (doubleEngineFailure || historyUnavailable) {
      res.status(503).json({
        code: doubleEngineFailure ? "COVERAGE_AND_LEGACY_FAILED" : "HISTORICAL_DRAWS_UNAVAILABLE",
        message: doubleEngineFailure
          ? "Os motores de geração estão temporariamente indisponíveis. Nenhum jogo foi salvo."
          : `Não foi possível obter sorteios históricos reais da ${lottery.displayName}. Tente novamente mais tarde.`,
      });
      return;
    }
    res.status(500).json({ code: "GENERATION_FAILED", message: "Não foi possível gerar os jogos. Nenhum jogo foi salvo." });
  }
});

// POST /api/games/desdobramento — Gera combinações a partir do pool dos melhores jogos Shark
// Exige JWT como as demais rotas de /api/games: nenhuma página do frontend
// chama esta rota (o desdobramento no app é local, em core/sharkDesdobramento.ts)
// — nada quebra.
router.post("/games/desdobramento", requireAuth, async (req: Request, res: Response) => {
  const body = parseBody(desdobramentoSchema, req, res);
  if (!body) return;
  const { lotteryId = 'megasena', jogos, limite = 100 } = body;

  const lottery = getLotteryRule(lotteryId) || LOTTERIES[0];

  const sharkResults = jogos.map((j) => ({
    jogo: Array.isArray(j.jogo) ? j.jogo : j.selectedNumbers || [],
    score: j.score || 0,
    origem: j.sharkOrigem || 'shark',
  }));

  const { combinacoes, total, poolUsado } = gerarDesdobramento(
    sharkResults,
    lottery.minNumbers,
    limite,
  );

  const games = combinacoes.map((combo, i) => ({
    id: Date.now() + i,
    lotteryId,
    selectedNumbers: combo,
    strategy: 'desdobramento-shark',
    confidence: 0.75,
    reasoning: `Desdobramento Shark — pool de ${poolUsado.length} dezenas únicas → ${total} combinações`,
    dataSource: 'Desdobramento automático do Motor Shark Master',
    matches: 0,
    prizeWon: '0',
    contestNumber: null,
    createdAt: new Date().toISOString(),
  }));

  res.json({
    lotteryId,
    poolUsado,
    totalCombinacoes: total,
    games,
  });
});

// POST /api/games/desdobramento/full-wheel — fechamento matemático completo.
// Só gera quando a cobertura integral cabe no limite de jogos e orçamento.
router.post("/games/desdobramento/full-wheel", requireAuth, async (req: Request, res: Response) => {
  const body = parseBody(fullWheelSchema, req, res);
  if (!body) return;
  const lotteryId = body.lotteryId ?? "megasena";
  const maxGames = body.maxGames ?? 5000;
  const rule = getLotteryRule(lotteryId);
  if (!rule) {
    res.status(404).json({ message: "Loteria não encontrada" });
    return;
  }
  if (body.gameSize < rule.minNumbers || body.gameSize > rule.maxNumbers) {
    res.status(400).json({ message: `O jogo deve ter entre ${rule.minNumbers} e ${rule.maxNumbers} dezenas nesta modalidade.` });
    return;
  }
  const result = buildFullWheel(rule, { ...body, maxGames });
  if (!result.generated) {
    res.status(422).json(result);
    return;
  }
  res.status(201).json({ lotteryId: rule.id, lotteryName: rule.displayName, ...result });
});

// ── Autenticação real (2.1) ─────────────────────────────────────────────────
// JWT HS256 assinado com AUTH_JWT_SECRET. Sem o segredo configurado, as rotas
// respondem 503 — nunca há fallback inseguro nem token mock. Premium (2.3):
// NÃO existe endpoint de upgrade; isPremium só muda após pagamento real
// (a implementar em fase futura) e hoje é sempre false.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(email: unknown): string | null {
  if (typeof email !== "string") return null;
  const normalized = email.trim().toLowerCase();
  return EMAIL_RE.test(normalized) ? normalized : null;
}

router.get("/auth/user", requireAuth, (req: Request, res: Response) => {
  res.json(publicUser(req.user!));
});

router.post("/auth/login", async (req: Request, res: Response) => {
  if (!isAuthConfigured()) {
    authUnavailable(res);
    return;
  }
  const body = parseBody(authLoginSchema, req, res);
  if (!body) return;
  const { email, password } = body;
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) {
    res.status(400).json({ message: "Informe um e-mail válido" });
    return;
  }
  try {
    const rows = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, normalizedEmail))
      .limit(1);
    const row = rows[0];
    // Erro genérico nos dois casos (usuário inexistente ou senha errada)
    // para não revelar quais e-mails estão cadastrados.
    if (!row || !verifyPassword(password, row.passwordHash)) {
      res.status(401).json({ message: "E-mail ou senha inválidos" });
      return;
    }
    const user = { id: row.id, email: row.email, name: row.name, isPremium: row.isPremium };
    res.json({ user: publicUser(user), token: signToken(user) });
  } catch {
    res.status(500).json({ message: "Erro interno ao fazer login" });
  }
});

router.post("/auth/register", async (req: Request, res: Response) => {
  if (!isAuthConfigured()) {
    authUnavailable(res);
    return;
  }
  const body = parseBody(authRegisterSchema, req, res);
  if (!body) return;
  const { email, password, firstName } = body;
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) {
    res.status(400).json({ message: "Informe um e-mail válido" });
    return;
  }
  const name =
    typeof firstName === "string" && firstName.trim()
      ? firstName.trim().slice(0, 100)
      : normalizedEmail.split("@")[0];
  try {
    const existing = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.email, normalizedEmail))
      .limit(1);
    if (existing.length > 0) {
      // Resposta genérica: não confirma que o e-mail está cadastrado
      // (enumeração — auditoria 2026-12-12). O rate limit próprio da rota
      // (app.ts) limita tentativas em massa.
      res.status(409).json({
        message: "Não foi possível criar a conta com esses dados. Se você já tiver uma conta, faça login.",
      });
      return;
    }
    const [inserted] = await db
      .insert(usersTable)
      .values({ email: normalizedEmail, name, passwordHash: hashPassword(password) })
      .returning();
    const user = {
      id: inserted.id,
      email: inserted.email,
      name: inserted.name,
      isPremium: inserted.isPremium,
    };
    res.status(201).json({ user: publicUser(user), token: signToken(user) });
  } catch {
    res.status(500).json({ message: "Erro interno ao criar a conta" });
  }
});

// POST /api/auth/logout — JWT é stateless: não há sessão no servidor para
// invalidar. O cliente descarta o token; o endpoint existe para o fluxo de
// logout do app e para testes, e confirma o encerramento da sessão local.
router.post("/auth/logout", (_req: Request, res: Response) => {
  res.json({ success: true, message: "Sessão encerrada. Descarte o token no cliente." });
});

router.get("/users/stats", requireAuth, async (req: Request, res: Response) => {
  try {
    const games = await db
      .select()
      .from(userGamesTable)
      .where(eq(userGamesTable.userId, req.user!.id));
    const wins = games.filter(g => g.status === 'won').length;
    const total = games.length;
    res.json({
      totalGames: total,
      totalChecked: games.filter(g => g.status !== 'pending').length,
      wins,
      winRate: total > 0 ? parseFloat((wins / total * 100).toFixed(1)) : 0,
      totalPrize: 0,
    });
  } catch {
    res.json({ totalGames: 0, totalChecked: 0, wins: 0, winRate: 0, totalPrize: 0 });
  }
});

export default router;
