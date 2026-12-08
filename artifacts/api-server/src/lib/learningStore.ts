/**
 * Persistência do aprendizado contínuo (Fase 4) — lib/learningStore.ts.
 *
 * Tabelas (criadas em runMigrations, @workspace/db):
 * - draw_history: cada sorteio novo (cobre o item 7.2 pendente da Fase 3).
 * - learning_state: mistura das lógicas + acertos vs esperados por modalidade.
 * - learning_events: auditoria de cada re-peso.
 *
 * Tudo aqui é best-effort: sem banco (modo degradado) as funções apenas
 * logam e devolvem valores padrão — a análise nunca quebra por causa disso.
 */
import { db, drawHistoryTable, learningEventsTable, learningStateTable, userGamesTable } from "@workspace/db";
import { and, desc, eq, isNull, or } from "drizzle-orm";
import {
  defaultLearningState,
  expectedHitsForGame,
  getLotteryRule,
  reweightLearning,
  type GameLogic,
  type LearningState,
  type ScoredResult,
} from "@workspace/lottery-engine";
import { logger } from "./logger";

export async function getLearningState(lotteryId: string): Promise<LearningState> {
  try {
    const [row] = await db
      .select()
      .from(learningStateTable)
      .where(eq(learningStateTable.lotteryId, lotteryId))
      .limit(1);
    if (!row) return defaultLearningState(lotteryId);
    return {
      lotteryId: row.lotteryId,
      mix: row.mix as Record<GameLogic, number>,
      gamesScored: row.gamesScored,
      totalHits: row.totalHits,
      expectedHits: Number(row.expectedHits),
      perLogic: row.perLogic as Record<GameLogic, { games: number; hits: number; expectedHits: number }>,
      updatedAt: row.updatedAt.toISOString(),
    };
  } catch (err) {
    logger.warn({ err, lotteryId }, "learningStore: sem banco — estado padrão");
    return defaultLearningState(lotteryId);
  }
}

export async function saveLearningState(state: LearningState): Promise<void> {
  try {
    await db
      .insert(learningStateTable)
      .values({
        lotteryId: state.lotteryId,
        mix: state.mix,
        gamesScored: state.gamesScored,
        totalHits: state.totalHits,
        expectedHits: String(state.expectedHits),
        perLogic: state.perLogic,
      })
      .onConflictDoUpdate({
        target: learningStateTable.lotteryId,
        set: {
          mix: state.mix,
          gamesScored: state.gamesScored,
          totalHits: state.totalHits,
          expectedHits: String(state.expectedHits),
          perLogic: state.perLogic,
          updatedAt: new Date(),
        },
      });
  } catch (err) {
    logger.warn({ err, lotteryId: state.lotteryId }, "learningStore: não foi possível salvar estado");
  }
}

export async function recordLearningEvent(
  lotteryId: string,
  contestNumber: number | null,
  results: ScoredResult[],
  weightsBefore: Record<GameLogic, number>,
  weightsAfter: Record<GameLogic, number>,
): Promise<void> {
  try {
    const avgHits = results.length ? results.reduce((s, r) => s + r.hits, 0) / results.length : 0;
    const avgExpected = results.length ? results.reduce((s, r) => s + r.expectedHits, 0) / results.length : 0;
    await db.insert(learningEventsTable).values({
      lotteryId,
      contestNumber,
      gamesScored: results.length,
      avgHits: String(Math.round(avgHits * 100) / 100),
      expectedAvgHits: String(Math.round(avgExpected * 100) / 100),
      weightsBefore,
      weightsAfter,
    });
  } catch (err) {
    logger.warn({ err, lotteryId }, "learningStore: não foi possível registrar evento");
  }
}

/**
 * Persiste um sorteio no histórico. Devolve true se era NOVO (não existia).
 * Sorteios de fallback estático são persistidos com stale=true — nunca como
 * se fossem atuais.
 */
export async function persistDraw(
  lotteryId: string,
  contestNumber: number,
  numbers: number[],
  drawDate: string | null,
  source: string,
  stale: boolean,
): Promise<boolean> {
  try {
    const inserted = await db
      .insert(drawHistoryTable)
      .values({ lotteryId, contestNumber, numbers, drawDate, source, stale })
      .onConflictDoNothing()
      .returning({ id: drawHistoryTable.id });
    return inserted.length > 0;
  } catch (err) {
    logger.warn({ err, lotteryId, contestNumber }, "learningStore: não foi possível persistir sorteio");
    return false;
  }
}

/** Últimos sorteios persistidos (mais recente primeiro). */
export async function getStoredDraws(lotteryId: string, count: number): Promise<number[][]> {
  try {
    const rows = await db
      .select()
      .from(drawHistoryTable)
      .where(eq(drawHistoryTable.lotteryId, lotteryId))
      .orderBy(desc(drawHistoryTable.contestNumber))
      .limit(count);
    return rows.map((r) => r.numbers as number[]);
  } catch {
    return [];
  }
}

function logicFromGame(game: { strategy: string; sharkContexto: unknown }): GameLogic {
  const ctx = game.sharkContexto as { logic?: string } | null;
  if (ctx?.logic === "hot" || ctx?.logic === "cold" || ctx?.logic === "balanced") return ctx.logic;
  return "balanced";
}

/**
 * Confere os jogos pendentes gerados pelo motor contra o resultado que saiu
 * e re-pesa o aprendizado. Só jogos com shark_origem='lottery-engine' entram
 * aqui — jogos de outros motores não alimentam este aprendizado.
 * Devolve os resultados conferidos (vazio se não havia jogo pendente).
 */
export async function scoreEngineGamesAndReweight(
  lotteryId: string,
  drawNumbers: number[],
  contestNumber: number,
): Promise<{ results: ScoredResult[]; state: LearningState; events: string[] }> {
  const state = await getLearningState(lotteryId);
  const rule = getLotteryRule(lotteryId);
  if (!rule) return { results: [], state, events: [] };

  let pending: Array<{ id: number; selectedNumbers: number[]; strategy: string; sharkContexto: unknown }> = [];
  try {
    pending = await db
      .select()
      .from(userGamesTable)
      .where(
        and(
          eq(userGamesTable.lotteryId, lotteryId),
          eq(userGamesTable.status, "pending"),
          eq(userGamesTable.sharkOrigem, "lottery-engine"),
          // Só o concurso sorteado (ou sem concurso definido, ex.: salvo
          // à mão). Antes, um jogo gerado para o concurso N+1 era
          // conferido contra o resultado do concurso N — won/lost falso
          // e aprendizado re-pesado com acertos do concurso errado.
          or(
            isNull(userGamesTable.contestNumber),
            eq(userGamesTable.contestNumber, contestNumber),
          ),
        ),
      );
  } catch (err) {
    logger.warn({ err, lotteryId }, "learningStore: sem banco — aprendizado adiado");
    return { results: [], state, events: [] };
  }

  if (pending.length === 0) return { results: [], state, events: [] };

  const results: ScoredResult[] = [];
  for (const game of pending) {
    const nums = (game.selectedNumbers ?? []) as number[];
    const hits = nums.filter((n) => drawNumbers.includes(n)).length;
    const won = hits >= rule.minHits;
    try {
      await db
        .update(userGamesTable)
        .set({ matches: hits, hits, status: won ? "won" : "lost", contestNumber })
        .where(eq(userGamesTable.id, game.id));
    } catch (err) {
      logger.warn({ err, gameId: game.id }, "learningStore: falha ao atualizar jogo conferido");
      continue;
    }
    results.push({
      logic: logicFromGame(game),
      hits,
      expectedHits: expectedHitsForGame(rule, nums.length),
    });
  }

  if (results.length === 0) return { results: [], state, events: [] };

  const weightsBefore = { ...state.mix };
  const { state: next, events } = reweightLearning(state, results);
  await saveLearningState(next);
  await recordLearningEvent(lotteryId, contestNumber, results, weightsBefore, next.mix);
  return { results, state: next, events };
}
