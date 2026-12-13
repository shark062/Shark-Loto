import { Router, type Request, type Response } from "express";
import { LOTTERIES, fetchLatestDraw, type LatestDraw } from "../lib/lotteryData";
import { parsePrizeTiers } from "../lib/prize";
import { fetchAlternativeDrawInfo } from "../lib/alternativeLotteryData";
import { getLotteryRule, analyzeDraws } from "@workspace/lottery-engine";
import { fetchAnalysisHistoricalDraws, fetchAnalysisLatestDraw } from "../lib/alternativeAnalysisData";

const router = Router();

function formatBRL(value: unknown): string {
  const n = Number(value);
  if (!n || n <= 0) return 'R$ 0,00';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 }).format(n);
}

function normalizeDrawData(data: LatestDraw | null, lotteryId: string) {
  if (!data) return null;
  const numbers = data.dezenas?.map(Number) || data.listaDezenas?.map(Number) || data.numbers || [];
  return {
    id: data.numero || data.contestNumber || 1,
    lotteryId,
    contestNumber: data.numero || data.contestNumber || 1,
    drawnNumbers: numbers,
    // Sem data na fonte, devolve null — nunca fabrica "hoje" como data do
    // sorteio. O frontend já tolera null (latest-all usa `?? null` e
    // Results.tsx renderiza `drawDate ?? ''`).
    drawDate: data.dataApuracao || data.data || data.drawDate || null,
    prizeAmount: formatBRL(data.valorArrecadado ?? data.premio ?? data.prizeAmount),
    // Prefere o próximo concurso informado pela fonte; só calcula numero+1
    // quando ela não informa.
    nextContestNumber: data.numeroConcursoProximo ?? ((data.numero || 0) + 1),
    estimatedPrize: formatBRL(data.valorEstimadoProximoConcurso),
    accumulated: data.acumulado ?? false,
  };
}

/**
 * Converte data no formato "DD/MM/YYYY" para um Date UTC no horário do sorteio (Brasília = UTC-3).
 */
function parseCaixaDate(dateStr: string, drawTime: string): Date | null {
  if (!dateStr || !/^\d{2}\/\d{2}\/\d{4}$/.test(dateStr)) return null;
  const [day, month, year] = dateStr.split('/').map(Number);
  const [h, m] = drawTime.split(':').map(Number);
  // Horário de Brasília é UTC-3: para UTC somamos 3h
  const utc = new Date(Date.UTC(year, month - 1, day, h + 3, m, 0, 0));
  return isNaN(utc.getTime()) ? null : utc;
}

function getNextDrawDate(drawDays: string[], drawTime: string, caixaNextDate?: string | null): Date {
  // Prioridade 1: usa data real da Caixa (evita erros por feriados/remarcações)
  if (caixaNextDate) {
    const parsed = parseCaixaDate(caixaNextDate, drawTime);
    if (parsed && parsed.getTime() > Date.now()) return parsed;
  }

  const dayMap: Record<string, number> = {
    'domingo': 0, 'sunday': 0, 'dom': 0,
    'segunda': 1, 'segunda-feira': 1, 'seg': 1, 'monday': 1,
    'terça': 2, 'terca': 2, 'ter': 2, 'tuesday': 2,
    'quarta': 3, 'qua': 3, 'wednesday': 3,
    'quinta': 4, 'qui': 4, 'thursday': 4,
    'sexta': 5, 'sex': 5, 'friday': 5,
    'sábado': 6, 'sabado': 6, 'sáb': 6, 'saturday': 6,
  };

  // Horário de Brasília = UTC-3
  const BRAZIL_OFFSET_MS = 3 * 60 * 60 * 1000;
  const brazilNow = new Date(Date.now() - BRAZIL_OFFSET_MS);
  const today = brazilNow.getUTCDay();
  const [h, m] = drawTime.split(':').map(Number);

  const drawDayNumbers = drawDays.map(d => dayMap[d.toLowerCase()] ?? -1).filter(d => d >= 0);
  if (drawDayNumbers.length === 0) drawDayNumbers.push(3);

  const brazilH = brazilNow.getUTCHours();
  const brazilMin = brazilNow.getUTCMinutes();
  const minutesFromMidnight = brazilH * 60 + brazilMin;
  const drawMinutes = h * 60 + m;

  const LIVE_BEFORE_MIN = 60;
  const LIVE_AFTER_MIN = 70;

  if (drawDayNumbers.includes(today)) {
    // Ainda antes do sorteio de hoje
    if (minutesFromMidnight < drawMinutes - LIVE_BEFORE_MIN) {
      // A data é a de Brasília (brazilNow), não a UTC de `now`: entre
      // 21:00–22:00 BRT a data UTC já virou e o sorteio saía um dia adiantado.
      const todayDraw = new Date(Date.UTC(brazilNow.getUTCFullYear(), brazilNow.getUTCMonth(), brazilNow.getUTCDate(), h + 3, m, 0, 0));
      return todayDraw;
    }
    // Dentro da janela ao vivo (inclui antes + logo depois)
    if (minutesFromMidnight <= drawMinutes + LIVE_AFTER_MIN) {
      const todayDraw = new Date(Date.UTC(brazilNow.getUTCFullYear(), brazilNow.getUTCMonth(), brazilNow.getUTCDate(), h + 3, m, 0, 0));
      return todayDraw;
    }
  }

  // Próximo dia de sorteio (considerando todos os dias da semana)
  let daysUntilNext = 7;
  for (const dayNum of drawDayNumbers) {
    let diff = dayNum - today;
    if (diff <= 0) diff += 7;
    if (diff < daysUntilNext) daysUntilNext = diff;
  }

  const next = new Date(brazilNow);
  next.setUTCDate(brazilNow.getUTCDate() + daysUntilNext);
  next.setUTCHours(h + 3, m, 0, 0);
  return next;
}

function getIsLive(drawDays: string[], drawTime: string): boolean {
  const dayMap: Record<string, number> = {
    'domingo': 0, 'sunday': 0, 'dom': 0,
    'segunda': 1, 'segunda-feira': 1, 'seg': 1, 'monday': 1,
    'terça': 2, 'terca': 2, 'ter': 2, 'tuesday': 2,
    'quarta': 3, 'qua': 3, 'wednesday': 3,
    'quinta': 4, 'qui': 4, 'thursday': 4,
    'sexta': 5, 'sex': 5, 'friday': 5,
    'sábado': 6, 'sabado': 6, 'sáb': 6, 'saturday': 6,
  };
  const BRAZIL_OFFSET_MS = 3 * 60 * 60 * 1000;
  const now = new Date();
  const brazilNow = new Date(now.getTime() - BRAZIL_OFFSET_MS);
  const today = brazilNow.getUTCDay();
  const [h, m] = drawTime.split(':').map(Number);
  const drawDayNumbers = drawDays.map(d => dayMap[d.toLowerCase()] ?? -1).filter(d => d >= 0);
  if (!drawDayNumbers.includes(today)) return false;
  const minutesFromMidnight = brazilNow.getUTCHours() * 60 + brazilNow.getUTCMinutes();
  const drawMinutes = h * 60 + m;
  return minutesFromMidnight >= drawMinutes - 60 && minutesFromMidnight <= drawMinutes + 70;
}

function getIsLiveVerified(data: LatestDraw | null, drawTime: string): boolean {
  if (!data) return false;
  const BRAZIL_OFFSET_MS = 3 * 60 * 60 * 1000;
  const now = new Date();
  const brazilNow = new Date(now.getTime() - BRAZIL_OFFSET_MS);

  const dd    = brazilNow.getUTCDate().toString().padStart(2, '0');
  const mm    = (brazilNow.getUTCMonth() + 1).toString().padStart(2, '0');
  const yyyy  = brazilNow.getUTCFullYear();
  const todayStr = `${dd}/${mm}/${yyyy}`;

  const [h, m] = drawTime.split(':').map(Number);
  const drawMinutes = h * 60 + m;
  const minutesNow  = brazilNow.getUTCHours() * 60 + brazilNow.getUTCMinutes();

  if (data.dataProximoConcurso === todayStr) {
    return minutesNow >= drawMinutes - 60 && minutesNow <= drawMinutes + 70;
  }
  if (data.dataApuracao === todayStr) {
    return minutesNow >= drawMinutes && minutesNow <= drawMinutes + 70;
  }
  return false;
}

// GET /api/lotteries
router.get("/", (req, res) => {
  res.json(LOTTERIES);
});

// GET /api/lotteries/live-status
// isLive = verificado contra os dados da Caixa (há sorteio hoje na janela).
// inWindow = só relógio + calendário (19:50–22:00 no dia de sorteio, com
// sorteio oficial às 20:50), mesmo
// que a API da Caixa esteja fora do ar — o frontend mostra o card ao vivo
// na janela e, sem verificação, o link do canal em vez de um player vazio.
router.get("/live-status", async (req, res) => {
  const windowLotteries = LOTTERIES.filter(l => l.isActive && getIsLive(l.drawDays, l.drawTime)).map(l => l.id);
  const inWindow = windowLotteries.length > 0;

  // Próximo sorteio (o mais próximo entre as modalidades ativas)
  let nextDrawAt: string | null = null;
  try {
    const nextDates = LOTTERIES.filter(l => l.isActive).map(l => getNextDrawDate(l.drawDays, l.drawTime, null).getTime());
    if (nextDates.length > 0) nextDrawAt = new Date(Math.min(...nextDates)).toISOString();
  } catch {}

  const candidates = LOTTERIES.filter(l => windowLotteries.includes(l.id));

  if (candidates.length === 0) {
    res.json({ isLive: false, inWindow: false, windowLotteries: [], activeLotteries: [], nextDrawAt, checkedAt: new Date().toISOString() }); return;
  }

  const activeLotteries: string[] = [];

  await Promise.allSettled(
    candidates.map(async l => {
      try {
        const data = await fetchLatestDraw(l.id);
        if (getIsLiveVerified(data, l.drawTime)) {
          activeLotteries.push(l.id);
        }
      } catch {}
    })
  );

  res.json({ isLive: activeLotteries.length > 0, inWindow, windowLotteries, activeLotteries, nextDrawAt, checkedAt: new Date().toISOString() });
});

// GET /api/lotteries/latest-all — último concurso de TODAS as modalidades
// em uma só chamada (para o painel de resultados em tempo real). Durante a
// janela de sorteio o cache de 2 min do fetchLatestDraw é ignorado, para o
// concurso novo aparecer na hora em que a Caixa publicar. Cada item carrega
// stale/source: dado desatualizado ou indisponível é marcado, nunca
// apresentado como resultado novo.
router.get("/latest-all", async (req, res) => {
  const inWindow = LOTTERIES.some(l => l.isActive && getIsLive(l.drawDays, l.drawTime));
  const fetchedAt = new Date().toISOString();

  const results = await Promise.all(
    LOTTERIES.filter(l => l.isActive).map(async (l) => {
      try {
        const data = await fetchLatestDraw(l.id, { bypassCache: inWindow });
        if (!data) {
          return {
            lotteryId: l.id, displayName: l.displayName,
            contestNumber: null, drawnNumbers: [], drawDate: null,
            estimatedPrize: 'R$ 0,00', stale: true, source: 'indisponivel', available: false,
            nextContestNumber: null, nextDrawDate: null, accumulated: false, specialPrizeReserve: null,
          };
        }
        const normalized = normalizeDrawData(data, l.id);
        return {
          lotteryId: l.id,
          displayName: l.displayName,
          contestNumber: normalized?.contestNumber ?? null,
          drawnNumbers: normalized?.drawnNumbers ?? [],
          drawDate: normalized?.drawDate ?? null,
          estimatedPrize: normalized?.estimatedPrize ?? 'R$ 0,00',
          stale: data.stale ?? false,
          source: data.source ?? 'desconhecida',
          available: true,
          // Próximo concurso segundo a fonte (dados da Caixa): quando um
          // especial anual vira o próximo concurso da modalidade, é aqui que
          // aparecem o número, a data e a estimativa reais dele — a Home usa
          // para confirmar o especial ativo sem inventar prêmio.
          nextContestNumber: normalized?.nextContestNumber ?? null,
          nextDrawDate: data.dataProximoConcurso ?? null,
          accumulated: normalized?.accumulated ?? false,
          // Reserva acumulada para o concurso especial anual da modalidade
          // (valorAcumuladoConcursoEspecial da Caixa — o valor que o app
          // oficial exibe para a Mega da Virada etc. durante a temporada).
          specialPrizeReserve: Number(data.valorAcumuladoConcursoEspecial) > 0
            ? formatBRL(data.valorAcumuladoConcursoEspecial)
            : null,
        };
      } catch {
        return {
          lotteryId: l.id, displayName: l.displayName,
          contestNumber: null, drawnNumbers: [], drawDate: null,
          estimatedPrize: 'R$ 0,00', stale: true, source: 'indisponivel', available: false,
          nextContestNumber: null, nextDrawDate: null, accumulated: false, specialPrizeReserve: null,
        };
      }
    })
  );

  res.json({ lotteries: results, fetchedAt, inWindow });
});

// GET /api/lotteries/alternativas/:id/info — dados atuais das quatro modalidades
// independentes, raspados da página pública da plataforma de resultados.
// O cache é curto e a fonte nunca é substituída por valores simulados.
router.get("/alternativas/:id/info", async (req, res) => {
  try {
    const info = await fetchAlternativeDrawInfo(
      req.params.id,
      { bypassCache: req.query.refresh === "1" },
    );
    res.setHeader("Cache-Control", "public, max-age=30");
    res.json(info);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Fonte temporariamente indisponível.";
    res.status(503).json({ message, source: "superjogo.loteriabr.com" });
  }
});

// GET /api/lotteries/:id
router.get("/:id", async (req, res) => {
  const lottery = LOTTERIES.find(l => l.id === req.params.id);
  if (!lottery) { res.status(404).json({ message: 'Lottery not found' }); return; }
  res.json(lottery);
});

async function drawsHandler(req: Request<{ id: string }>, res: Response) {
  const lottery = getLotteryRule(req.params.id);
  if (!lottery) { res.status(404).json({ message: 'Lottery not found' }); return; }
  try {
    const data = await fetchAnalysisLatestDraw(req.params.id);
    const normalized = normalizeDrawData(data, req.params.id);
    res.json(normalized ? [normalized] : []);
  } catch {
    res.json([]);
  }
}

router.get("/:id/draws", drawsHandler);
router.get("/:id/draws/:extra", drawsHandler);

// GET /api/lotteries/:id/next-draw
router.get("/:id/next-draw", async (req, res) => {
  const lotteryId = req.params.id;
  const lottery = LOTTERIES.find(l => l.id === lotteryId);
  if (!lottery && getLotteryRule(lotteryId)) {
    try {
      const info = await fetchAlternativeDrawInfo(lotteryId);
      if (!info.drawDate || info.stale) {
        res.status(503).json({ message: "Próximo sorteio indisponível ou desatualizado.", stale: info.stale, source: info.sourceUrl });
        return;
      }
      const drawDate = new Date(info.drawDate);
      const diff = Math.max(0, drawDate.getTime() - Date.now());
      res.json({
        contestNumber: info.contestNumber.replace(/^[A-Z]+/i, ""),
        drawDate: info.drawDate,
        drawTime: info.drawTime,
        timeRemaining: {
          days: Math.floor(diff / 86400000),
          hours: Math.floor((diff % 86400000) / 3600000),
          minutes: Math.floor((diff % 3600000) / 60000),
          seconds: Math.floor((diff % 60000) / 1000),
        },
        estimatedPrize: "—",
        platformMaxPrize: info.prizeDisplay,
        isLive: diff === 0,
        accumulated: false,
        source: info.sourceUrl,
        stale: info.stale,
      });
    } catch (error) {
      res.status(503).json({ message: error instanceof Error ? error.message : "Dados da modalidade indisponíveis." });
    }
    return;
  }
  if (!lottery) { res.status(404).json({ message: 'Lottery not found' }); return; }

  try {
    const data = await fetchLatestDraw(req.params.id);
    const caixaNextDate: string | null = data?.dataProximoConcurso || null;

    // Usa data real da Caixa quando disponível (mais preciso, evita erros em feriados)
    const nextDrawDate = getNextDrawDate(lottery.drawDays, lottery.drawTime, caixaNextDate);
    const now = new Date();
    const diff = Math.max(0, nextDrawDate.getTime() - now.getTime());

    const days    = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours   = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diff % (1000 * 60)) / 1000);

    const contestNumber  = data?.numeroConcursoProximo ?? ((data?.numero ?? 0) + 1);
    const accumulated    = data?.acumulado ?? false;

    // Prêmio: usa o valor estimado para o próximo concurso.
    // Quando acumulado, prefere o maior entre o estimado e o acumulado.
    const estimatedRaw  = Number(data?.valorEstimadoProximoConcurso ?? 0);
    const acumuladoRaw  = Number(data?.valorAcumuladoProximoConcurso ?? 0);
    const prizeRaw      = accumulated && acumuladoRaw > estimatedRaw ? acumuladoRaw : estimatedRaw;
    const estimatedPrize = formatBRL(prizeRaw > 0 ? prizeRaw : estimatedRaw);

    const isLive = getIsLiveVerified(data, lottery.drawTime);

    res.json({
      contestNumber,
      drawDate: nextDrawDate.toISOString(),
      drawTime: lottery.drawTime,
      timeRemaining: { days, hours, minutes, seconds },
      estimatedPrize,
      isLive,
      accumulated,
      nextDrawDateCaixa: caixaNextDate,
    });
  } catch {
    // Fallback sem API da Caixa
    const nextDrawDate = getNextDrawDate(lottery.drawDays, lottery.drawTime, null);
    const now = new Date();
    const diff = Math.max(0, nextDrawDate.getTime() - now.getTime());
    const days    = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours   = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diff % (1000 * 60)) / 1000);
    const isLive  = getIsLive(lottery.drawDays, lottery.drawTime);
    res.json({
      // Sem dados da Caixa não há como saber o próximo concurso — null em
      // vez de inventar 1. O frontend mostra "---" (LotteryCard usa
      // `nextDraw?.contestNumber || "---"`).
      contestNumber: null,
      drawDate: nextDrawDate.toISOString(),
      drawTime: lottery.drawTime,
      timeRemaining: { days, hours, minutes, seconds },
      estimatedPrize: 'R$ 0,00',
      isLive,
      nextDrawDateCaixa: null,
    });
  }
});

// GET /api/lotteries/:id/prizes
router.get("/:id/prizes", async (req, res) => {
  const lottery = LOTTERIES.find(l => l.id === req.params.id);
  if (!lottery) { res.status(404).json({ message: 'Lottery not found' }); return; }

  try {
    const data = await fetchLatestDraw(req.params.id);
    if (!data) { res.status(503).json({ message: 'Dados indisponíveis no momento' }); return; }

    const contestNumber   = data.numero || data.contestNumber || 0;
    const nextContest     = contestNumber + 1;
    const estimatedPrize  = data.valorEstimadoProximoConcurso || 0;
    const drawDate        = data.dataApuracao || data.data || null;
    const accumulated     = data.acumulado ?? false;

    // Mesmo parsing do rateio usado na conferência (lib/prize.ts) — a
    // resposta mantém o formato de sempre, incluindo faixas especiais.
    const prizes = parsePrizeTiers(data).map((p, i) => ({
      tier: i + 1,
      name: p.name,
      winners: p.winners,
      prizeAmount: p.prizeAmount,
      prizeFormatted: p.prizeAmount > 0
        ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 }).format(p.prizeAmount)
        : '—',
      isAccumulated: p.winners === 0,
    }));

    res.json({
      lotteryId: req.params.id,
      contestNumber,
      nextContest,
      drawDate,
      accumulated,
      estimatedPrize: Number(estimatedPrize),
      estimatedPrizeFormatted: Number(estimatedPrize) > 0
        ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 }).format(Number(estimatedPrize))
        : '—',
      prizes,
    });
  } catch {
    res.status(503).json({ message: 'Erro ao buscar prêmios.' });
  }
});

// GET /api/lotteries/:id/frequency
router.get("/:id/frequency", async (req, res) => {
  const lottery = getLotteryRule(req.params.id);
  if (!lottery) { res.status(404).json({ message: 'Lottery not found' }); return; }
  try {
    const draws = await fetchAnalysisHistoricalDraws(req.params.id, 30);
    const analysis = analyzeDraws(lottery, draws);
    const frequencies = analysis.frequencies.map(f => ({
      number: f.number, frequency: f.count, recentFrequency: f.recentCount,
      delay: f.delay, percentage: Math.round((f.count / Math.max(draws.length, 1)) * 100),
      recentPercentage: Math.round((f.recentCount / Math.max(Math.min(10, draws.length), 1)) * 100),
      temperature: f.temperature, rank: f.rank, isHot: f.temperature === 'hot', isCold: f.temperature === 'cold',
    }));
    const hot = frequencies.filter(f => f.temperature === 'hot');
    const cold = frequencies.filter(f => f.temperature === 'cold');
    const warm = frequencies.filter(f => f.temperature === 'warm');
    res.json({
      frequencies,
      meta: {
        lotteryId: lottery.id, totalNumbers: lottery.totalNumbers, minNumbers: lottery.minNumbers,
        drawsAnalyzed: analysis.drawsAnalyzed, recentWindow: Math.min(10, draws.length),
        topHot: hot.slice(0, 10).map(f => f.number), topCold: cold.slice(0, 10).map(f => f.number),
        topWarm: warm.slice(0, 10).map(f => f.number),
        topFrequency: frequencies.slice(0, 15).map(f => ({ number: f.number, frequency: f.frequency, temperature: f.temperature })),
      },
    });
  } catch {
    res.status(503).json({ message: "Histórico indisponível para esta modalidade.", frequencies: [], meta: {} });
  }
});

// POST /api/lotteries/:id/update-frequency
// POST /api/lotteries/:id/update-frequency
// Força recálculo das frequências (busca os últimos sorteios e recomputa)
router.post("/:id/update-frequency", async (req, res) => {
  const lottery = getLotteryRule(req.params.id);
  if (!lottery) { res.status(404).json({ message: 'Lottery not found' }); return; }
  try {
    const draws = await fetchAnalysisHistoricalDraws(req.params.id, 30);
    const analysis = analyzeDraws(lottery, draws);
    const frequencies = analysis.frequencies.map(f => ({
      number: f.number, frequency: f.count, recentFrequency: f.recentCount,
      delay: f.delay, percentage: Math.round((f.count / Math.max(draws.length, 1)) * 100),
      recentPercentage: Math.round((f.recentCount / Math.max(Math.min(10, draws.length), 1)) * 100),
      temperature: f.temperature, rank: f.rank, isHot: f.temperature === 'hot', isCold: f.temperature === 'cold',
    }));
    res.json({ updated: true, frequencies, meta: { lotteryId: lottery.id, totalNumbers: lottery.totalNumbers, drawsAnalyzed: analysis.drawsAnalyzed, updatedAt: new Date().toISOString() } });
  } catch {
    res.status(503).json({ message: 'Histórico indisponível para atualizar frequências.', updated: false });
  }
});

// GET /api/lotteries/:id/history
// GET /api/lotteries/:id/history
router.get("/:id/history", async (req, res) => {
  const lottery = getLotteryRule(req.params.id);
  if (!lottery) { res.status(404).json({ message: 'Lottery not found' }); return; }
  try {
    const count = Math.min(parseInt(req.query.count as string) || 20, 50);
    const draws = await fetchAnalysisHistoricalDraws(req.params.id, count);
    res.json({ lotteryId: req.params.id, drawCount: draws.length, draws });
  } catch {
    res.status(503).json({ lotteryId: req.params.id, drawCount: 0, draws: [], message: "Histórico indisponível." });
  }
});


export default router;
