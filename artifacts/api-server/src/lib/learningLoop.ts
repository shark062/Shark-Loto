/**
 * Loop autônomo de aprendizado contínuo — lib/learningLoop.ts.
 *
 * Roda sozinho no servidor, mesmo sem ninguém online: a cada
 * LEARNING_LOOP_MINUTES (padrão 5; 0 desliga) e uma vez ~30s após o boot
 * (catch-up), para cada modalidade:
 *
 *  1. Busca o último resultado (sem cache dentro da janela de sorteio
 *     19:50–22:00 America/Sao_Paulo; sorteio oficial às 20:50).
 *     Resultado fresco é persistido.
 *  2. Catch-up: concursos pendentes em draw_history (instância dormiu e
 *     perdeu o sorteio) são aprendidos em ordem; concursos com sondas ou
 *     jogos aguardando cujo sorteio ainda não foi persistido são buscados
 *     um a um pelo número exato.
 *  3. O aprendizado de cada concurso roda exatamente uma vez (guarda no
 *     learningStore) e pontua jogos automáticos de usuários + sondas.
 *  4. Sondas: garante 9 jogos-sonda (3 por lógica) para o próximo
 *     concurso, gerados pelo motor atual — autonomia mesmo sem usuários.
 *     Só gera com resultado fresco em mãos: com a fonte desatualizada, o
 *     "próximo concurso" é incerto e a sonda poderia nascer contaminada
 *     por um resultado que já saiu mas a fonte ainda não mostrou.
 *
 * Single-flight (ciclos nunca se sobrepõem), try/catch por modalidade,
 * logs estruturados e best-effort sem banco: o loop nunca derruba o
 * processo. Honestidade: o aprendizado ajusta os pesos dos padrões
 * históricos a partir dos acertos conferidos — não muda a probabilidade
 * de sorteios futuros.
 */
import type { GameLogic, SuggestedGame } from "@workspace/lottery-engine";
import { runMigrations } from "@workspace/db";
import {
  type LatestDraw,
} from "./lotteryData";
import { ALL_LOTTERY_RULES } from "@workspace/lottery-engine";
import { fetchAnalysisDrawByContest, fetchAnalysisHistoricalDraws, fetchAnalysisHistoricalRecords, fetchAnalysisLatestDraw } from "./alternativeAnalysisData";
import { generateEngineGames } from "./orchestrator";
import {
  countProbes,
  createProbesIfAbsent,
  getContestsNeedingDraw,
  getPendingStoredContests,
  learnFromContest,
  persistDraw,
} from "./learningStore";
import { logger } from "./logger";
import { parsePrizeTiers, prizeExtrasFromDraw } from "./prize";

export interface LearningLoopDeps {
  fetchLatest: (lotteryId: string, opts?: { bypassCache?: boolean }) => Promise<LatestDraw | null>;
  fetchHistorical: (lotteryId: string, count: number) => Promise<number[][]>;
  fetchByContest: (lotteryId: string, contestNumber: number) => Promise<number[] | null>;
  generateGames: (
    lotteryId: string,
    draws: number[][],
    count: number,
    gameSize: number | undefined,
    logics: GameLogic[],
  ) => Promise<SuggestedGame[]>;
  now: () => Date;
  lotteryIds: string[];
}

const defaultDeps: LearningLoopDeps = {
  fetchLatest: fetchAnalysisLatestDraw,
  fetchHistorical: fetchAnalysisHistoricalDraws,
  fetchByContest: fetchAnalysisDrawByContest,
  generateGames: generateEngineGames,
  now: () => new Date(),
  lotteryIds: ALL_LOTTERY_RULES.map((l) => l.id),
};

const PROBE_LOGICS: GameLogic[] = [
  "hot", "hot", "hot",
  "cold", "cold", "cold",
  "balanced", "balanced", "balanced",
];

/** Janela de sorteio 19:50–22:00 em America/Sao_Paulo (sorteio às 20:50). */
export function isInDrawWindow(now: Date): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    weekday: "short",
  }).format(now);
  const minutes = hour * 60 + minute;
  const weekdayEvening = minutes >= 20 * 60 && minutes <= 22 * 60 + 10;
  const sundayMorning = weekday === "Sun" && minutes >= 10 * 60 && minutes <= 12 * 60 + 10;
  const chispalotoWindow = minutes >= 17 * 60 && minutes <= 19 * 60 + 10;
  return weekdayEvening || sundayMorning || chispalotoWindow;
}

function drawNumbers(latest: LatestDraw): number[] {
  return latest.dezenas?.map(Number) ?? latest.listaDezenas?.map(Number) ?? [];
}

async function ensureProbes(
  lotteryId: string,
  nextContest: number,
  deps: LearningLoopDeps,
): Promise<void> {
  const existing = await countProbes(lotteryId, nextContest);
  if (existing > 0) return;
  const draws = await deps.fetchHistorical(lotteryId, 30);
  // Usa o histórico realmente disponível. Chispaloto começa com os concursos
  // que a fonte publica hoje; o alvo continua sendo 30 conforme a fonte ampliar.
  const minimumTrainingDraws = 2;
  if (draws.length < minimumTrainingDraws) {
    logger.warn(
      { lotteryId, nextContest, draws: draws.length },
      "learningLoop: histórico insuficiente para gerar sondas — tenta no próximo ciclo",
    );
    return;
  }
  const games = await deps.generateGames(lotteryId, draws, PROBE_LOGICS.length, undefined, PROBE_LOGICS);
  const created = await createProbesIfAbsent(
    lotteryId,
    nextContest,
    games.map((g) => ({ logic: g.logic, numbers: g.numbers })),
  );
  if (created > 0) {
    logger.info(
      { lotteryId, nextContest, probes: created },
      "learningLoop: sondas geradas para o próximo concurso",
    );
  }
}

async function processLottery(lotteryId: string, deps: LearningLoopDeps): Promise<void> {
  // A página do Chispaloto pode disponibilizar menos de 30 concursos no início.
  // Persiste cada concurso identificado pela própria fonte, sem inferir IDs/datas.
  if (lotteryId === "chispaloto") {
    const records = await fetchAnalysisHistoricalRecords(lotteryId, 30);
    for (const record of records) {
      const inserted = await persistDraw(
        lotteryId, record.contest, record.numbers, record.date, record.source, false,
      );
      if (inserted) {
        logger.info(
          { lotteryId, contestNumber: record.contest, source: record.source },
          "learningLoop: histórico disponível do Chispaloto persistido",
        );
      }
    }
  }

  const inWindow = isInDrawWindow(deps.now());
  const latest = await deps.fetchLatest(lotteryId, { bypassCache: inWindow });

  let freshContest: number | null = null;
  let nextContest: number | null = null;
  if (latest && !latest.stale) {
    const contest = latest.numero ?? latest.contestNumber ?? 0;
    const numbers = drawNumbers(latest);
    if (contest > 0 && numbers.length > 0) {
      freshContest = contest;
      const declaredNext = latest.numeroConcursoProximo ?? (contest + 1);
      nextContest = declaredNext > contest ? declaredNext : contest + 1;
      const isNew = await persistDraw(
        lotteryId,
        contest,
        numbers,
        latest.dataApuracao ?? null,
        latest.source,
        false,
        prizeExtrasFromDraw(lotteryId, latest),
      );
      if (isNew) {
        logger.info(
          { lotteryId, contestNumber: contest, source: latest.source },
          "learningLoop: resultado novo persistido",
        );
      }
      // Concursos com sondas/jogos aguardando cujo sorteio não foi
      // persistido (instância dormiu): busca cada um pelo número exato.
      const needing = await getContestsNeedingDraw(lotteryId, contest);
      const unavailableCatchUp: number[] = [];
      for (const needed of needing) {
        const nums = await deps.fetchByContest(lotteryId, needed);
        if (nums && nums.length > 0) {
          await persistDraw(lotteryId, needed, nums, null, "historico", false);
          logger.info(
            { lotteryId, contestNumber: needed },
            "learningLoop: sorteio de catch-up persistido",
          );
        } else {
          unavailableCatchUp.push(needed);
        }
      }
      // A fonte do Chispaloto publica uma janela limitada de concursos.
      // Consolida ausências em um único aviso por ciclo para evitar uma
      // linha de log por concurso pendente, sem descartar pendências ou
      // marcar resultados ausentes como aprendidos.
      if (unavailableCatchUp.length > 0) {
        logger.warn(
          {
            lotteryId,
            unavailableCount: unavailableCatchUp.length,
            contestNumbers: unavailableCatchUp,
          },
          "learningLoop: concursos de catch-up ainda não publicados pela fonte — serão reavaliados no próximo ciclo",
        );
      }
    }
  } else if (latest?.stale) {
    logger.debug(
      { lotteryId, source: latest.source },
      "learningLoop: fonte desatualizada — sem persistir/aprender resultado novo neste ciclo",
    );
  }

  // Catch-up + concurso novo: aprende tudo que está persistido e pendente,
  // em ordem. Jogos sem concurso definido só entram no concurso mais
  // recente fresco (ver LearnOptions.includeUnassigned).
  const pending = await getPendingStoredContests(lotteryId);
  for (const contest of pending) {
    const isFreshContest = freshContest != null && contest.contestNumber === freshContest;
    const learned = await learnFromContest(lotteryId, contest.numbers, contest.contestNumber, {
      includeUnassigned: isFreshContest,
      // Rateio só do concurso mais recente (é dele que a fonte traz as
      // faixas); catch-up de concurso antigo aprende sem prêmio e o
      // valor é preenchido depois pela conferência, se o rateio aparecer.
      prizeTiers: isFreshContest && latest && !["super6", "super5", "lotinha", "chispaloto"].includes(lotteryId) ? parsePrizeTiers(latest) : undefined,
      // Extras da etapa 2: do sorteio fresco ou dos persistidos no
      // histórico (catch-up confere 2º sorteio/time/mês também).
      prizeExtras:
        isFreshContest && latest
          ? prizeExtrasFromDraw(lotteryId, latest)
          : {
              secondDrawNumbers: contest.secondDrawNumbers,
              drawnTeam: contest.drawnTeam,
              drawnMonth: contest.drawnMonth,
            },
    });
    if (!learned.alreadyLearned) {
      logger.info(
        {
          lotteryId,
          contestNumber: contest.contestNumber,
          userGamesScored: learned.userGamesScored,
          probesScored: learned.probesScored,
          mix: learned.state.mix,
        },
        "learningLoop: concurso aprendido",
      );
    }
  }

  // Retroativo do prêmio: se o concurso mais recente já foi aprendido
  // (ex.: antes da correção, ou quando a fonte ainda não trazia o
  // rateio), esta chamada não re-pesa nada — só preenche prizeWon dos
  // jogos won com prêmio zerado, agora que o rateio está disponível.
  if (freshContest != null && latest) {
    const backfill = await learnFromContest(
      lotteryId,
      drawNumbers(latest),
      freshContest,
      {
        includeUnassigned: true,
        prizeTiers: ["super6", "super5", "lotinha", "chispaloto"].includes(lotteryId) ? undefined : parsePrizeTiers(latest),
        prizeExtras: prizeExtrasFromDraw(lotteryId, latest),
      },
    );
    if (backfill.prizesBackfilled && backfill.prizesBackfilled > 0) {
      logger.info(
        { lotteryId, contestNumber: freshContest, prizesBackfilled: backfill.prizesBackfilled },
        "learningLoop: prêmio preenchido retroativamente pelo rateio",
      );
    }
  }

  // Sondas para o próximo concurso (só com resultado fresco — ver cabeçalho).
  if (freshContest != null && nextContest != null) {
    await ensureProbes(lotteryId, nextContest, deps);
  }
}

let cycleRunning = false;
let migrationsOk = false;

/**
 * Se o banco estava fora no boot, as migrations do app falharam e as
 * tabelas podem não existir. O loop tenta de novo a cada ciclo até
 * conseguir — autonomia de verdade, sem depender de restart manual.
 */
async function ensureMigrations(): Promise<void> {
  if (migrationsOk) return;
  try {
    await runMigrations();
    migrationsOk = true;
  } catch (err) {
    logger.warn({ err }, "learningLoop: migrations ainda indisponíveis — tenta no próximo ciclo");
  }
}

/** Um ciclo completo do loop. Single-flight: chamadas sobrepostas são ignoradas. */
export async function runLearningCycle(
  overrides: Partial<LearningLoopDeps> = {},
): Promise<{ skipped: boolean }> {
  if (cycleRunning) {
    logger.debug("learningLoop: ciclo anterior ainda rodando — ignorando");
    return { skipped: true };
  }
  cycleRunning = true;
  const deps: LearningLoopDeps = { ...defaultDeps, ...overrides };
  try {
    await ensureMigrations();
    for (const lotteryId of deps.lotteryIds) {
      try {
        await processLottery(lotteryId, deps);
      } catch (err) {
        logger.warn({ err, lotteryId }, "learningLoop: falha na modalidade — segue para a próxima");
      }
    }
    return { skipped: false };
  } finally {
    cycleRunning = false;
  }
}

let intervalTimer: NodeJS.Timeout | null = null;
let initialTimer: NodeJS.Timeout | null = null;

/**
 * Inicia o loop no boot da API. LEARNING_LOOP_MINUTES: padrão 5, 0 desliga,
 * mínimo 1 (não martelar as fontes). Primeiro ciclo ~30s após o boot
 * (catch-up do que saiu enquanto a instância estava fora).
 */
export function startLearningLoop(): void {
  if (intervalTimer || initialTimer) return;
  const raw = process.env.LEARNING_LOOP_MINUTES;
  const parsed = raw == null || raw.trim() === "" ? 5 : Number(raw);
  if (Number.isFinite(parsed) && parsed <= 0) {
    logger.info("learningLoop: desativado por LEARNING_LOOP_MINUTES=0");
    return;
  }
  const minutes = Number.isFinite(parsed) ? Math.max(1, parsed) : 5;

  const tick = () => {
    runLearningCycle().catch((err) =>
      logger.warn({ err }, "learningLoop: ciclo falhou (best-effort, próximo ciclo tenta de novo)"),
    );
  };
  initialTimer = setTimeout(tick, 30_000);
  initialTimer.unref();
  intervalTimer = setInterval(tick, minutes * 60_000);
  intervalTimer.unref();
  logger.info({ minutes }, "learningLoop: aprendizado autônomo ativo");
}

export function stopLearningLoop(): void {
  if (initialTimer) clearTimeout(initialTimer);
  if (intervalTimer) clearInterval(intervalTimer);
  initialTimer = null;
  intervalTimer = null;
}
