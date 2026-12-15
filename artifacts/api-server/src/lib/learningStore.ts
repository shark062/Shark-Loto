/**
 * Persistência do aprendizado contínuo — lib/learningStore.ts.
 *
 * Tabelas (criadas em runMigrations, @workspace/db):
 * - draw_history: cada sorteio conhecido (um por concurso/modalidade).
 * - learning_state: mistura das lógicas + acertos vs esperados por modalidade.
 * - learning_events: auditoria de cada aprendizado — e a GUARDA de
 *   exatamente-uma-vez: se já existe evento para (modalidade, concurso),
 *   o aprendizado daquele concurso NÃO roda de novo (nem pelo loop
 *   autônomo, nem pelo endpoint manual, nem pelo orquestrador).
 * - learning_probes: jogos-sonda gerados pelo sistema (3 por lógica) para o
 *   próximo concurso, mesmo sem usuários. Pontuados junto com os jogos de
 *   usuários no mesmo re-peso; nunca aparecem para usuários.
 *
 * Quem alimenta o aprendizado: TODOS os jogos gerados pelo sistema para o
 * concurso (motor estatístico, Shark Master, avançado e demais estratégias
 * automáticas), estejam pendentes ou já conferidos pelo cliente — os
 * acertos são recalculados a partir dos números do sorteio, então a
 * conferência do cliente não "rouba" jogos do aprendizado. Jogos MANUAIS
 * (strategy='manual') ficam fora: são escolha do usuário, não do sistema.
 *
 * Tudo aqui é best-effort: sem banco (modo degradado) as funções apenas
 * logam e devolvem valores padrão — a análise nunca quebra por causa disso.
 * A escrita do aprendizado (jogos + sondas + estado + evento) é uma única
 * transação com advisory lock por modalidade: ou grava tudo, ou nada —
 * um crash no meio não gera contagem dupla na próxima tentativa.
 */
import {
  db,
  drawHistoryTable,
  learningEventsTable,
  learningProbesTable,
  learningStateTable,
  userGamesTable,
} from "@workspace/db";
import { and, asc, desc, eq, gte, isNull, lte, ne, or, sql } from "drizzle-orm";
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
import {
  calculateGamePrize,
  prizeWonValue,
  type PrizeExtras,
  type PrizeTier,
} from "./prize";

type Executor = Pick<typeof db, "select" | "insert" | "update">;

async function readLearningState(lotteryId: string, executor: Executor): Promise<LearningState> {
  const [row] = await executor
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
}

export async function getLearningState(lotteryId: string): Promise<LearningState> {
  try {
    return await readLearningState(lotteryId, db);
  } catch (err) {
    logger.warn({ err, lotteryId }, "learningStore: sem banco — estado padrão");
    return defaultLearningState(lotteryId);
  }
}

async function writeLearningState(state: LearningState, executor: Executor): Promise<void> {
  await executor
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
}

export async function saveLearningState(state: LearningState): Promise<void> {
  try {
    await writeLearningState(state, db);
  } catch (err) {
    logger.warn({ err, lotteryId: state.lotteryId }, "learningStore: não foi possível salvar estado");
  }
}

async function writeLearningEvent(
  executor: Executor,
  lotteryId: string,
  contestNumber: number | null,
  results: ScoredResult[],
  weightsBefore: Record<GameLogic, number>,
  weightsAfter: Record<GameLogic, number>,
): Promise<void> {
  const avgHits = results.length ? results.reduce((s, r) => s + r.hits, 0) / results.length : 0;
  const avgExpected = results.length ? results.reduce((s, r) => s + r.expectedHits, 0) / results.length : 0;
  await executor.insert(learningEventsTable).values({
    lotteryId,
    contestNumber,
    gamesScored: results.length,
    avgHits: String(Math.round(avgHits * 100) / 100),
    expectedAvgHits: String(Math.round(avgExpected * 100) / 100),
    weightsBefore,
    weightsAfter,
  });
}

export async function recordLearningEvent(
  lotteryId: string,
  contestNumber: number | null,
  results: ScoredResult[],
  weightsBefore: Record<GameLogic, number>,
  weightsAfter: Record<GameLogic, number>,
): Promise<void> {
  try {
    await writeLearningEvent(db, lotteryId, contestNumber, results, weightsBefore, weightsAfter);
  } catch (err) {
    logger.warn({ err, lotteryId }, "learningStore: não foi possível registrar evento");
  }
}

export interface LastLearningEvent {
  contestNumber: number | null;
  learnedAt: string;
  gamesScored: number;
  avgHits: number | null;
  expectedAvgHits: number | null;
}

/** Último evento de aprendizado da modalidade (para a tela de métricas). */
export async function getLastLearningEvent(lotteryId: string): Promise<LastLearningEvent | null> {
  try {
    const [row] = await db
      .select()
      .from(learningEventsTable)
      .where(eq(learningEventsTable.lotteryId, lotteryId))
      .orderBy(desc(learningEventsTable.contestNumber), desc(learningEventsTable.createdAt))
      .limit(1);
    if (!row) return null;
    return {
      contestNumber: row.contestNumber,
      learnedAt: row.createdAt.toISOString(),
      gamesScored: row.gamesScored,
      avgHits: row.avgHits != null ? Number(row.avgHits) : null,
      expectedAvgHits: row.expectedAvgHits != null ? Number(row.expectedAvgHits) : null,
    };
  } catch (err) {
    logger.warn({ err, lotteryId }, "learningStore: sem banco — sem último evento");
    return null;
  }
}

/**
 * Persiste um sorteio no histórico. Devolve true se era NOVO (não existia).
 * Se já existia marcado como stale e agora chegou fresco, a linha é
 * promovida (números/fonte/stale atualizados) — sem isso, um concurso
 * gravado como desatualizado nunca entraria no catch-up do aprendizado.
 */
export interface DrawExtras {
  secondDrawNumbers?: number[] | null;
  drawnTeam?: string | null;
  drawnMonth?: string | null;
}

export async function persistDraw(
  lotteryId: string,
  contestNumber: number,
  numbers: number[],
  drawDate: string | null,
  source: string,
  stale: boolean,
  extras: DrawExtras = {},
): Promise<boolean> {
  const extraValues = {
    secondDrawNumbers: extras.secondDrawNumbers?.length ? extras.secondDrawNumbers : null,
    drawnTeam: extras.drawnTeam ?? null,
    drawnMonth: extras.drawnMonth ?? null,
  };
  try {
    const [existing] = await db
      .select({
        id: drawHistoryTable.id,
        stale: drawHistoryTable.stale,
        secondDrawNumbers: drawHistoryTable.secondDrawNumbers,
        drawnTeam: drawHistoryTable.drawnTeam,
        drawnMonth: drawHistoryTable.drawnMonth,
      })
      .from(drawHistoryTable)
      .where(
        and(
          eq(drawHistoryTable.lotteryId, lotteryId),
          eq(drawHistoryTable.contestNumber, contestNumber),
        ),
      )
      .limit(1);
    if (existing) {
      if (existing.stale && !stale) {
        await db
          .update(drawHistoryTable)
          .set({ numbers, drawDate, source, stale: false, ...extraValues })
          .where(eq(drawHistoryTable.id, existing.id));
      } else if (
        // Completa extras que faltavam (ex.: gravado por fonte sem 2º
        // sorteio/time/mês e agora a fonte trouxe) — sem apagar os que já há.
        (existing.secondDrawNumbers == null && extraValues.secondDrawNumbers != null) ||
        (existing.drawnTeam == null && extraValues.drawnTeam != null) ||
        (existing.drawnMonth == null && extraValues.drawnMonth != null)
      ) {
        await db
          .update(drawHistoryTable)
          .set({
            secondDrawNumbers: existing.secondDrawNumbers ?? extraValues.secondDrawNumbers,
            drawnTeam: existing.drawnTeam ?? extraValues.drawnTeam,
            drawnMonth: existing.drawnMonth ?? extraValues.drawnMonth,
          })
          .where(eq(drawHistoryTable.id, existing.id));
      }
      return false;
    }
    const inserted = await db
      .insert(drawHistoryTable)
      .values({ lotteryId, contestNumber, numbers, drawDate, source, stale, ...extraValues })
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

export async function getStoredDrawRecords(
  lotteryId: string,
  count: number,
): Promise<Array<{ contestNumber: number; numbers: number[]; date: string | null; source: string | null }>> {
  try {
    const rows = await db
      .select({
        contestNumber: drawHistoryTable.contestNumber,
        numbers: drawHistoryTable.numbers,
        date: drawHistoryTable.drawDate,
        source: drawHistoryTable.source,
      })
      .from(drawHistoryTable)
      .where(and(eq(drawHistoryTable.lotteryId, lotteryId), eq(drawHistoryTable.stale, false)))
      .orderBy(desc(drawHistoryTable.contestNumber))
      .limit(Math.max(1, Math.min(100, Math.floor(count))));
    return rows.map((row) => ({
      contestNumber: row.contestNumber,
      numbers: row.numbers as number[],
      date: row.date ?? null,
      source: row.source ?? null,
    }));
  } catch (err) {
    logger.warn({ err, lotteryId }, "learningStore: não foi possível ler histórico persistido");
    return [];
  }
}

export interface PendingStoredContest {
  contestNumber: number;
  numbers: number[];
  secondDrawNumbers: number[] | null;
  drawnTeam: string | null;
  drawnMonth: string | null;
}

/**
 * Concursos já persistidos (frescos) que ainda NÃO foram aprendidos —
 * o catch-up do loop autônomo (ex.: instância dormiu e perdeu o sorteio).
 * Mais antigos primeiro, para o estado evoluir na ordem dos concursos.
 */
export async function getPendingStoredContests(
  lotteryId: string,
  limit = 50,
): Promise<PendingStoredContest[]> {
  try {
    const rows = await db
      .select({
        contestNumber: drawHistoryTable.contestNumber,
        numbers: drawHistoryTable.numbers,
        secondDrawNumbers: drawHistoryTable.secondDrawNumbers,
        drawnTeam: drawHistoryTable.drawnTeam,
        drawnMonth: drawHistoryTable.drawnMonth,
      })
      .from(drawHistoryTable)
      .leftJoin(
        learningEventsTable,
        and(
          eq(learningEventsTable.lotteryId, drawHistoryTable.lotteryId),
          eq(learningEventsTable.contestNumber, drawHistoryTable.contestNumber),
        ),
      )
      .where(
        and(
          eq(drawHistoryTable.lotteryId, lotteryId),
          eq(drawHistoryTable.stale, false),
          isNull(learningEventsTable.id),
        ),
      )
      .orderBy(asc(drawHistoryTable.contestNumber))
      .limit(limit);
    return rows.map((r) => ({
      contestNumber: r.contestNumber,
      numbers: r.numbers as number[],
      secondDrawNumbers: (r.secondDrawNumbers as number[] | null) ?? null,
      drawnTeam: r.drawnTeam ?? null,
      drawnMonth: r.drawnMonth ?? null,
    }));
  } catch (err) {
    logger.warn({ err, lotteryId }, "learningStore: sem banco — sem catch-up");
    return [];
  }
}

/**
 * Concursos (até `upToContest`) que têm sondas ou jogos automáticos
 * aguardando resultado, mas cujo sorteio ainda não está em draw_history
 * nem foi aprendido — o loop busca esses sorteios um a um (concurso exato)
 * para o catch-up não depender de alguém abrir o app.
 */
export async function getContestsNeedingDraw(
  lotteryId: string,
  upToContest: number,
): Promise<number[]> {
  try {
    // Consultas sequenciais de propósito: o loop é background, não precisa
    // de rajada paralela no pool.
    const probeRows = await db
      .selectDistinct({ contestNumber: learningProbesTable.contestNumber })
      .from(learningProbesTable)
      .where(
        and(
          eq(learningProbesTable.lotteryId, lotteryId),
          lte(learningProbesTable.contestNumber, upToContest),
        ),
      );
    const gameRows = await db
      .selectDistinct({ contestNumber: userGamesTable.contestNumber })
      .from(userGamesTable)
      .where(
        and(
          eq(userGamesTable.lotteryId, lotteryId),
          ne(userGamesTable.strategy, "manual"),
          gte(userGamesTable.contestNumber, upToContest - 30),
          lte(userGamesTable.contestNumber, upToContest),
        ),
      );
    const storedRows = await db
      .select({ contestNumber: drawHistoryTable.contestNumber })
      .from(drawHistoryTable)
      .where(
        and(
          eq(drawHistoryTable.lotteryId, lotteryId),
          eq(drawHistoryTable.stale, false),
        ),
      );
    const eventRows = await db
      .select({ contestNumber: learningEventsTable.contestNumber })
      .from(learningEventsTable)
      .where(eq(learningEventsTable.lotteryId, lotteryId));
    const stored = new Set(storedRows.map((r) => r.contestNumber));
    const learned = new Set(
      eventRows.map((r) => r.contestNumber).filter((c): c is number => c != null),
    );
    const needed = new Set<number>();
    for (const r of [...probeRows, ...gameRows]) {
      const c = r.contestNumber;
      if (c != null && c <= upToContest && !stored.has(c) && !learned.has(c)) {
        needed.add(c);
      }
    }
    return [...needed].sort((a, b) => a - b);
  } catch (err) {
    logger.warn({ err, lotteryId }, "learningStore: sem banco — sem busca de concursos pendentes");
    return [];
  }
}

/** Quantas sondas já existem para (modalidade, concurso). */
export async function countProbes(lotteryId: string, contestNumber: number): Promise<number> {
  try {
    const rows = await db
      .select({ id: learningProbesTable.id })
      .from(learningProbesTable)
      .where(
        and(
          eq(learningProbesTable.lotteryId, lotteryId),
          eq(learningProbesTable.contestNumber, contestNumber),
        ),
      );
    return rows.length;
  } catch {
    return 0;
  }
}

export interface NewProbe {
  logic: GameLogic;
  numbers: number[];
}

/**
 * Grava as sondas do concurso se ainda não houver nenhuma — com advisory
 * lock para duas instâncias não gerarem sondas duplicadas. Devolve quantas
 * foram criadas (0 se já existiam ou sem banco).
 */
export async function createProbesIfAbsent(
  lotteryId: string,
  contestNumber: number,
  probes: NewProbe[],
): Promise<number> {
  if (probes.length === 0) return 0;
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`learning-probes:${lotteryId}:${contestNumber}`}))`,
      );
      const existing = await tx
        .select({ id: learningProbesTable.id })
        .from(learningProbesTable)
        .where(
          and(
            eq(learningProbesTable.lotteryId, lotteryId),
            eq(learningProbesTable.contestNumber, contestNumber),
          ),
        )
        .limit(1);
      if (existing.length > 0) return 0;
      await tx.insert(learningProbesTable).values(
        probes.map((p) => ({
          lotteryId,
          contestNumber,
          logic: p.logic,
          numbers: p.numbers,
        })),
      );
      return probes.length;
    });
  } catch (err) {
    logger.warn({ err, lotteryId, contestNumber }, "learningStore: não foi possível gravar sondas");
    return 0;
  }
}

// Estratégias automáticas reconhecidas. Jogos salvos à mão pelo usuário
// (POST /user/games sem origem do sistema) ficam fora de propósito:
// só entra no aprendizado o que o sistema gerou.
const AUTOMATIC_STRATEGIES = new Set([
  "engine",
  "shark",
  "avancado",
  "hot",
  "cold",
  "ai",
]);

interface LearnableGame {
  strategy: string;
  sharkOrigem: string | null;
  sharkContexto: unknown;
}

function isAutomaticGame(game: LearnableGame): boolean {
  if (game.strategy === "manual") return false;
  if (game.sharkOrigem) return true;
  return AUTOMATIC_STRATEGIES.has(game.strategy);
}

/**
 * Mapeia um jogo para uma das 3 lógicas do aprendizado, de forma
 * conservadora e documentada:
 * - sharkContexto.logic válido (motor estatístico) → a própria lógica;
 * - strategy 'hot'/'cold' → quentes/frias;
 * - todo o resto (shark master, avançado, mixed, ai, desdobramento,
 *   origens internas como 'compensacao'/'peso_dinamico'/'aleatorio') →
 *   'balanced': são motores que misturam frequência e atraso, sem evidência
 *   para atribuí-los ao balde quente ou frio.
 */
function logicFromGame(game: LearnableGame): GameLogic {
  const ctx = game.sharkContexto as { logic?: string } | null;
  if (ctx?.logic === "hot" || ctx?.logic === "cold" || ctx?.logic === "balanced") {
    return ctx.logic;
  }
  if (game.strategy === "hot") return "hot";
  if (game.strategy === "cold") return "cold";
  return "balanced";
}

export interface LearnResult {
  results: ScoredResult[];
  state: LearningState;
  events: string[];
  /** true se o concurso já tinha sido aprendido (nada foi re-pesado). */
  alreadyLearned: boolean;
  userGamesScored: number;
  probesScored: number;
  /** Jogos won com prizeWon zerado preenchidos retroativamente (rateio). */
  prizesBackfilled?: number;
}

// Serializa o aprendizado por modalidade dentro do processo (loop ×
// endpoint manual × orquestrador). Entre instâncias, o advisory lock da
// transação faz o mesmo papel.
const learningLocks = new Map<string, Promise<unknown>>();

export interface LearnOptions {
  /**
   * Inclui jogos automáticos sem concurso definido (contest_number NULL,
   * gerados quando a busca do próximo concurso falhou). Só faz sentido ao
   * aprender o concurso mais recente — num catch-up de concurso antigo,
   * um jogo sem concurso não pode ser atribuído sem risco de contar no
   * concurso errado.
   */
  includeUnassigned?: boolean;
  /**
   * Faixas do rateio do concurso (lib/prize.ts), quando a fonte as traz.
   * Com rateio, o prêmio é gravado junto com status/hits; sem rateio,
   * prizeWon fica como está (0) — valor nunca é inventado. Se o concurso
   * já foi aprendido sem rateio, uma chamada posterior COM rateio
   * preenche retroativamente os jogos won com prêmio zerado, sem
   * re-pesar o aprendizado.
   */
  prizeTiers?: PrizeTier[];
  /**
   * Extras da etapa 2 do sorteio (2º sorteio da Dupla Sena, time/mês
   * sorteados), quando a fonte os traz. A escolha de cada jogo vem da
   * coluna special_choice; sem extras/escolha, essas faixas ficam de fora.
   */
  prizeExtras?: Omit<PrizeExtras, "specialChoice">;
}

/**
 * Aprende com um concurso: pontua todos os jogos automáticos dele (de
 * usuários, pendentes ou já conferidos, + sondas do sistema), atualiza
 * status/hits e re-pesa a mistura — exatamente uma vez por concurso,
 * guardado pela existência do learning_event.
 */
export async function learnFromContest(
  lotteryId: string,
  drawNumbers: number[],
  contestNumber: number,
  opts: LearnOptions = {},
): Promise<LearnResult> {
  const previous = learningLocks.get(lotteryId) ?? Promise.resolve();
  const run = previous
    .catch(() => undefined)
    .then(() => learnFromContestLocked(lotteryId, drawNumbers, contestNumber, opts));
  learningLocks.set(lotteryId, run);
  try {
    return await run;
  } finally {
    if (learningLocks.get(lotteryId) === run) learningLocks.delete(lotteryId);
  }
}

async function learnFromContestLocked(
  lotteryId: string,
  drawNumbers: number[],
  contestNumber: number,
  opts: LearnOptions,
): Promise<LearnResult> {
  const rule = getLotteryRule(lotteryId);
  if (!rule) {
    return {
      results: [],
      state: defaultLearningState(lotteryId),
      events: [],
      alreadyLearned: false,
      userGamesScored: 0,
      probesScored: 0,
    };
  }

  try {
    return await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`learning:${lotteryId}`}))`,
      );

      const state = await readLearningState(lotteryId, tx);

      const [existingEvent] = await tx
        .select({ id: learningEventsTable.id })
        .from(learningEventsTable)
        .where(
          and(
            eq(learningEventsTable.lotteryId, lotteryId),
            eq(learningEventsTable.contestNumber, contestNumber),
          ),
        )
        .limit(1);
      if (existingEvent) {
        // Retroativo do prêmio: concurso aprendido antes da correção (ou
        // quando a fonte ainda não trazia o rateio) — com rateio em mãos,
        // preenche os jogos automáticos won com prizeWon zerado. Não
        // re-pesa nada: resultados/estado ficam intactos.
        let prizesBackfilled = 0;
        // Alternativa não depende de rateio: roda mesmo sem faixas.
        if (opts.prizeTiers) {
          const games = await tx
            .select()
            .from(userGamesTable)
            .where(
              and(
                eq(userGamesTable.lotteryId, lotteryId),
                eq(userGamesTable.contestNumber, contestNumber),
              ),
            );
          for (const game of games.filter(isAutomaticGame)) {
            const prize = calculateGamePrize({
              lotteryId,
              selectedNumbers: (game.selectedNumbers ?? []) as number[],
              drawNumbers,
              tiers: opts.prizeTiers,
              extras: { ...opts.prizeExtras, specialChoice: game.specialChoice },
              checkMode: game.checkMode,
              ticketValue: game.ticketValue,
            });
            // Só completa/corrige para cima: prêmio zerado ou parcial
            // (ex.: conferido só com o 1º sorteio da Dupla Sena) recebe o
            // valor completo; nunca rebaixa um prêmio já gravado.
            if (prize.amount <= prizeWonValue(game.prizeWon)) continue;
            await tx
              .update(userGamesTable)
              .set({
                matches: prize.hits,
                hits: prize.hits,
                status: "won",
                prizeWon: prize.prizeWon,
              })
              .where(eq(userGamesTable.id, game.id));
            prizesBackfilled++;
          }
        }
        return {
          results: [],
          state,
          events: [
            `Concurso ${contestNumber} já aprendido anteriormente — nada foi re-pesado.`,
          ],
          alreadyLearned: true,
          userGamesScored: 0,
          probesScored: 0,
          prizesBackfilled,
        };
      }

      const contestFilter = opts.includeUnassigned
        ? or(
            isNull(userGamesTable.contestNumber),
            eq(userGamesTable.contestNumber, contestNumber),
          )
        : eq(userGamesTable.contestNumber, contestNumber);

      const games = await tx
        .select()
        .from(userGamesTable)
        .where(and(eq(userGamesTable.lotteryId, lotteryId), contestFilter));
      const automaticGames = games.filter(isAutomaticGame);

      const probes = await tx
        .select()
        .from(learningProbesTable)
        .where(
          and(
            eq(learningProbesTable.lotteryId, lotteryId),
            eq(learningProbesTable.contestNumber, contestNumber),
          ),
        );

      const drawSet = new Set(drawNumbers);
      const results: ScoredResult[] = [];

      for (const game of automaticGames) {
        const nums = (game.selectedNumbers ?? []) as number[];
        // Prêmio pelo rateio (dezenas extras via soma combinatória em
        // lib/prize.ts). Sem rateio, amount = 0 e prizeWon não é tocado —
        // uma conferência anterior que já preencheu nunca é apagada.
        const prize = calculateGamePrize({
          lotteryId,
          selectedNumbers: nums,
          drawNumbers,
          tiers: opts.prizeTiers ?? [],
          extras: { ...opts.prizeExtras, specialChoice: game.specialChoice },
          checkMode: game.checkMode,
          ticketValue: game.ticketValue,
        });
        // hits gravado = maior acerto entre os sorteios (Dupla Sena).
        const hits = prize.hits;
        // amount > 0 cobre a faixa de 0 acertos da Lotomania. Na
        // alternativa quem manda é a tabela (12 em 19 dezenas = lost).
        const won = prize.mode === "alternative"
          ? prize.amount > 0
          : hits >= rule.minHits || prize.amount > 0;
        await tx
          .update(userGamesTable)
          .set({
            matches: hits,
            hits,
            status: won ? "won" : "lost",
            contestNumber,
            ...(prize.amount > 0 ? { prizeWon: prize.prizeWon } : {}),
          })
          .where(eq(userGamesTable.id, game.id));
        results.push({
          logic: logicFromGame(game),
          // Aprendizado pontua pelo 1º sorteio: é o acerto comparável ao
          // esperado de um sorteio (o 2º da Dupla Sena dobraria a média).
          hits: prize.hitsFirstDraw,
          expectedHits: expectedHitsForGame(rule, nums.length),
        });
      }

      for (const probe of probes) {
        const nums = (probe.numbers ?? []) as number[];
        const hits = nums.filter((n) => drawSet.has(n)).length;
        await tx
          .update(learningProbesTable)
          .set({ hits, scoredAt: new Date() })
          .where(eq(learningProbesTable.id, probe.id));
        const logic: GameLogic =
          probe.logic === "hot" || probe.logic === "cold" ? probe.logic : "balanced";
        results.push({
          logic,
          hits,
          expectedHits: expectedHitsForGame(rule, nums.length),
        });
      }

      const weightsBefore = { ...state.mix };
      const { state: next, events } = reweightLearning(state, results);
      if (results.length > 0) {
        await writeLearningState(next, tx);
      }
      // O evento é gravado mesmo com 0 jogos: é ele que marca o concurso
      // como aprendido e impede reprocessamento a cada ciclo.
      await writeLearningEvent(tx, lotteryId, contestNumber, results, weightsBefore, next.mix);

      return {
        results,
        state: next,
        events,
        alreadyLearned: false,
        userGamesScored: automaticGames.length,
        probesScored: probes.length,
      };
    });
  } catch (err) {
    logger.warn(
      { err, lotteryId, contestNumber },
      "learningStore: aprendizado adiado (banco indisponível?)",
    );
    return {
      results: [],
      state: await getLearningState(lotteryId),
      events: [],
      alreadyLearned: false,
      userGamesScored: 0,
      probesScored: 0,
    };
  }
}

/**
 * Compatibilidade: orquestrador e endpoint manual aprendem o concurso mais
 * recente (incluindo jogos automáticos sem concurso definido, como antes).
 */
export async function scoreEngineGamesAndReweight(
  lotteryId: string,
  drawNumbers: number[],
  contestNumber: number,
  prizeTiers?: PrizeTier[],
  prizeExtras?: Omit<PrizeExtras, "specialChoice">,
): Promise<LearnResult> {
  return learnFromContest(lotteryId, drawNumbers, contestNumber, {
    includeUnassigned: true,
    prizeTiers,
    prizeExtras,
  });
}
