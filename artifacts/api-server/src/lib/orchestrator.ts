/**
 * Orquestrador do pipeline de análise (Fase 4).
 *
 * Planeja e executa: buscar resultados → analisar (motor) → gerar jogos →
 * validar → (opcional) explicar em linguagem natural.
 *
 * Escolha da fonte de "inteligência" por cima do motor:
 *  1. Motor estatístico local SEMPRE — base, funciona offline, sem rede.
 *  2. Modo online: APIs configuradas no painel (aiProviders — OpenAI,
 *     Claude, Gemini, Groq, Qwen via OpenRouter), chave por env var.
 *     Só para explicação avançada em linguagem natural — nunca para
 *     "prever". Se a API falhar, degrada para a explicação do motor.
 *  3. Qwen on-device via WebLLM é CLIENTE (navegador): carregamento
 *     preguiçoso, só se o usuário ativar no painel e o aparelho suportar
 *     (ver artifacts/loto-shark/src/lib/webllm.ts). O servidor não o usa.
 *
 * Regra de honestidade: nenhuma explicação — do motor, da API ou do
 * WebLLM — pode afirmar que prevê sorteios ou aumenta a probabilidade de
 * acerto. Os jogos são construídos a partir de padrões históricos.
 */
import {
  analyzeDraws,
  analyzePortfolio,
  getLotteryRule,
  pickLogic,
  validateGame,
  type GameLogic,
  type GameObjective,
  type LotteryAnalysis,
  type SuggestedGame,
} from "@workspace/lottery-engine";
import { LOTTERIES } from "./lotteryData";
import { fetchAnalysisHistoricalDraws, fetchAnalysisLatestDraw } from "./alternativeAnalysisData";
import { callBestProvider } from "./aiProviders";
import { logger } from "./logger";
import { parsePrizeTiers, prizeExtrasFromDraw } from "./prize";
import {
  getLearningState,
  persistDraw,
  scoreEngineGamesAndReweight,
} from "./learningStore";
import type { LearningState } from "@workspace/lottery-engine";

export interface PipelineOptions {
  /** Quantidade de jogos sugeridos (padrão 3). */
  gamesCount?: number;
  /** Tamanho do jogo (padrão: tamanho padrão da modalidade). */
  gameSize?: number;
  /** Fonte da explicação: 'engine' (padrão) ou 'online' (API do painel). */
  explain?: "engine" | "online";
  /** Usuário logado (explain=online): a chave salva dele tem prioridade. */
  userId?: number | null;
  /** Persiste o sorteio no histórico e roda o aprendizado (padrão true). */
  persistHistory?: boolean;
  /**
   * Objetivo dos jogos sugeridos (faixas × cravar — strategy.ts).
   * Construção apenas; não muda probabilidade.
   */
  objective?: GameObjective;
  /** Janela histórica selecionável; padrão 30. */
  historyWindow?: 10 | 20 | 30 | 50 | 100;
}

export interface PipelineDataProvenance {
  drawsAnalyzed: number;
  latestContest: number | null;
  latestDrawDate: string | null;
  stale: boolean;
  source: string;
  fallbackDate?: string;
  draws: number[][];
}

export interface PipelineResult {
  lotteryId: string;
  lotteryName: string;
  analysis: LotteryAnalysis;
  games: SuggestedGame[];
  portfolio: ReturnType<typeof analyzePortfolio>;
  validation: Array<{ numbers: number[]; valid: boolean; issues: string[] }>;
  data: PipelineDataProvenance;
  explanation: { source: "engine" | "online-ai"; texts: string[] };
  learning: { state: LearningState; events: string[] } | null;
}

const HONEST_SYSTEM_PROMPT =
  "Você explica padrões HISTÓRICOS de loterias em português. Regras absolutas: " +
  "nunca afirme que é possível prever sorteios; nunca afirme que qualquer estratégia " +
  "aumenta a probabilidade de acerto — cada combinação tem a mesma probabilidade e " +
  "cada sorteio é independente. Descreva apenas o que os dados mostram (frequência, " +
  "atraso, soma, paridade) e deixe claro que os jogos são montados a partir de " +
  "padrões passados. Seja direto e curto (no máximo 6 frases).";

function buildOnlinePrompt(analysis: LotteryAnalysis): string {
  const top = (ns: number[]) => ns.slice(0, 8).join(", ");
  return [
    `Modalidade: ${analysis.rule.displayName}. Sorteios analisados: ${analysis.drawsAnalyzed}.`,
    `Dezenas mais frequentes: ${top(analysis.hot)}.`,
    `Dezenas há mais tempo sem sair: ${top(analysis.cold)}.`,
    `Soma média: ${analysis.sums.mean} (mediana ${analysis.sums.median}). Paridade média: ${analysis.parity.meanEvens} pares por concurso.`,
    `Repetição média do concurso anterior: ${analysis.repeats.meanFromPrevious}.`,
    `Explique esses padrões em linguagem simples para um apostador, sem prometer acertos.`,
  ].join("\n");
}

/**
 * Roda o pipeline completo para uma modalidade.
 * Dado desatualizado (stale) nunca alimenta a análise sem ser marcado:
 * o resultado carrega stale/source/fallbackDate e a explicação avisa.
 */
export async function runAnalysisPipeline(
  lotteryId: string,
  opts: PipelineOptions = {},
): Promise<PipelineResult> {
  const rule = getLotteryRule(lotteryId);
  if (!rule) throw new Error(`Loteria não encontrada: ${lotteryId}`);

  const latest = await fetchAnalysisLatestDraw(lotteryId);
  const historyWindow = opts.historyWindow ?? 30;
  const draws = await fetchAnalysisHistoricalDraws(lotteryId, historyWindow);
  const latestContest = latest?.numero ?? latest?.contestNumber ?? null;
  const latestNumbers = latest?.dezenas?.map(Number) ?? latest?.listaDezenas?.map(Number) ?? [];
  const stale = latest?.stale ?? draws.length === 0;
  const source = latest?.source ?? "indisponível";

  const analysis = analyzeDraws(rule, draws, {
    gamesCount: opts.gamesCount ?? 3,
    gameSize: opts.gameSize,
    objective: opts.objective,
    // Conjunto diversificado: teto de sobreposição par a par entre os
    // jogos sugeridos (evita jogos quase iguais; não muda probabilidade).
    diversify: true,
  });
  const games = analysis.suggestedGames;
  const portfolio = analyzePortfolio(rule, games.map((game) => game.numbers));
  const validation = games.map((g) => ({
    numbers: g.numbers,
    ...validateGame(rule, g.numbers, analysis),
  }));

  // Explicação: motor sempre; online só se pedido — com fallback para o motor.
  let explanation: PipelineResult["explanation"] = {
    source: "engine",
    texts: analysis.explanations,
  };
  if (opts.explain === "online") {
    try {
      const text = await callBestProvider(buildOnlinePrompt(analysis), HONEST_SYSTEM_PROMPT, opts.userId);
      if (text?.trim()) {
        explanation = { source: "online-ai", texts: [text.trim()] };
      }
    } catch (err) {
      logger.warn({ err, lotteryId }, "orchestrator: API de IA falhou — explicação do motor");
    }
  }

  // Persistência + aprendizado (best-effort, nunca quebra o pipeline).
  let learning: PipelineResult["learning"] = null;
  if (opts.persistHistory !== false) {
    try {
      let isNewContest = false;
      if (latest && latestContest && latestNumbers.length > 0) {
        isNewContest = await persistDraw(
          lotteryId,
          latestContest,
          latestNumbers,
          latest.dataApuracao ?? null,
          source,
          latest.stale ?? false,
          prizeExtrasFromDraw(lotteryId, latest),
        );
      }
      // Só o concurso mais recente é persistido aqui: o número dele é
      // conhecido. Persistir os anteriores inferindo o concurso pela
      // posição no array (latest-i) rotulava errado quando uma busca do
      // histórico falhava e o array deslocava — o aprendizado podia
      // pontuar jogos contra o resultado de outro concurso. Concursos
      // antigos que faltam são buscados um a um pelo loop autônomo
      // (fetchDrawByContest, concurso exato).
      // Concurso novo → confere jogos do sistema e re-pesa o aprendizado
      // (uma única vez por concurso — guarda no learningStore).
      if (isNewContest && latestContest && latestNumbers.length > 0 && !latest?.stale) {
        const scored = await scoreEngineGamesAndReweight(
          lotteryId,
          latestNumbers,
          latestContest,
          latest && !["super6", "super5", "lotinha", "chispaloto"].includes(lotteryId) ? parsePrizeTiers(latest) : undefined,
          latest ? prizeExtrasFromDraw(lotteryId, latest) : undefined,
        );
        learning = { state: scored.state, events: scored.events };
      } else {
        learning = { state: await getLearningState(lotteryId), events: [] };
      }
    } catch (err) {
      logger.warn({ err, lotteryId }, "orchestrator: persistência/aprendizado indisponível");
      learning = { state: await getLearningState(lotteryId), events: [] };
    }
  }

  return {
    lotteryId,
    lotteryName: rule.displayName,
    analysis,
    games,
    portfolio,
    validation,
    data: {
      drawsAnalyzed: analysis.drawsAnalyzed,
      latestContest,
      latestDrawDate: latest?.dataApuracao ?? null,
      stale,
      source,
      fallbackDate: latest?.fallbackDate,
      draws,
    },
    explanation,
    learning,
  };
}

/**
 * Gera N jogos com o motor, usando a mistura aprendida para as lógicas além
 * das 3 primeiras. Usado pelas rotas de geração existentes (mantém o formato
 * de resposta delas). Devolve os jogos com lógica, explicação e fitScore.
 */
export async function generateEngineGames(
  lotteryId: string,
  draws: number[][],
  count: number,
  gameSize?: number,
  logicsOverride?: GameLogic[],
  objective?: GameObjective,
): Promise<SuggestedGame[]> {
  const rule = getLotteryRule(lotteryId);
  if (!rule) throw new Error(`Loteria não encontrada: ${lotteryId}`);
  const state = await getLearningState(lotteryId);
  // Com objetivo e sem logics explícito, quem escolhe as lógicas é o
  // motor (faixas: balanced predominante; cravar: ciclo padrão com pesos
  // achatados). Sem objetivo, vale a mistura aprendida de sempre.
  const logics: GameLogic[] | undefined =
    logicsOverride && logicsOverride.length > 0
      ? Array.from({ length: count }, (_, i) => logicsOverride[i % logicsOverride.length])
      : objective
        ? undefined
        : count <= 3
          ? (["balanced", "hot", "cold"] as GameLogic[]).slice(0, count)
          : [
              "balanced",
              "hot",
              "cold",
              ...Array.from({ length: count - 3 }, () => pickLogic(state.mix)),
            ];
  const analysis = analyzeDraws(rule, draws, {
    gamesCount: count,
    gameSize,
    logics,
    objective,
    diversify: true,
  });
  return analysis.suggestedGames;
}

export { LOTTERIES };
