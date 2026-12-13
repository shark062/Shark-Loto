import { Router, type Request, type Response } from "express";
import { LOTTERIES, fetchLatestDraw, fetchHistoricalDraws, computeFrequencies, type LatestDraw } from "../lib/lotteryData";
import { parsePrizeTiers } from "../lib/prize";
import { fetchAlternativeDrawInfo } from "../lib/alternativeLotteryData";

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

/** Converte data DD/MM/YYYY para instante UTC correspondente ao horário de Brasília. */
function weekdayFromCaixaDate(dateStr: string): number | null {
  if (!/^\\d{2}\\/\\d{2}\\/\\d{4}$/.test(dateStr)) return null;
  const [day, month, year] = dateStr.split('/').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return Number.isNaN(date.getTime()) ? null : date.getUTCDay();
}

function timeForWeekday(drawTime: string, sundayDrawTime: string | undefined, weekday: number): string {
  return weekday === 0 && sundayDrawTime ? sundayDrawTime : drawTime;
}

function getDrawTimeForDate(date: Date, drawTime: string, sundayDrawTime?: string): string {
  const brtDate = new Date(date.getTime() - 3 * 60 * 60 * 1000);
  return timeForWeekday(drawTime, sundayDrawTime, brtDate.getUTCDay());
}

function parseCaixaDate(dateStr: string, drawTime: string, sundayDrawTime?: string): Date | null {
  const weekday = weekdayFromCaixaDate(dateStr);
  if (weekday === null) return null;
  const [day, month, year] = dateStr.split('/').map(Number);
  const time = timeForWeekday(drawTime, sundayDrawTime, weekday);
  const [h, m] = time.split(':').map(Number);
  return new Date(Date.UTC(year, month - 1, day, h + 3, m, 0, 0));
}

function getNextDrawDate(
  drawDays: string[],
  drawTime: string,
  caixaNextDate?: string | null,
  sundayDrawTime?: string,
): Date {
  if (caixaNextDate) {
    const parsed = parseCaixaDate(caixaNextDate, drawTime, sundayDrawTime);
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
  const brazilNow = new Date(Date.now() - 3 * 60 * 60 * 1000);
  const today = brazilNow.getUTCDay();
  const minutesNow = brazilNow.getUTCHours() * 60 + brazilNow.getUTCMinutes();
  const dayNumbers = drawDays.map(d => dayMap[d.toLowerCase()] ?? -1).filter(d => d >= 0);
  if (dayNumbers.length === 0) dayNumbers.push(3);

  for (let offset = 0; offset <= 7; offset++) {
    const weekday = (today + offset) % 7;
    if (!dayNumbers.includes(weekday)) continue;
    const time = timeForWeekday(drawTime, sundayDrawTime, weekday);
    const [h, m] = time.split(':').map(Number);
    const drawMinutes = h * 60 + m;
    if (offset === 0 && minutesNow > drawMinutes + 70) continue;
    const target = new Date(Date.UTC(
      brazilNow.getUTCFullYear(), brazilNow.getUTCMonth(), brazilNow.getUTCDate() + offset,
      h + 3, m, 0, 0,
    ));
    if (target.getTime() > Date.now() || offset === 0) return target;
  }
  throw new Error('Não foi possível calcular o próximo sorteio.');
}

function getIsLive(drawDays: string[], drawTime: string, sundayDrawTime?: string): boolean {
  const dayMap: Record<string, number> = {
    'domingo': 0, 'sunday': 0, 'dom': 0,
    'segunda': 1, 'segunda-feira': 1, 'seg': 1, 'monday': 1,
    'terça': 2, 'terca': 2, 'ter': 2, 'tuesday': 2,
    'quarta': 3, 'qua': 3, 'wednesday': 3,
    'quinta': 4, 'qui': 4, 'thursday': 4,
    'sexta': 5, 'sex': 5, 'friday': 5,
    'sábado': 6, 'sabado': 6, 'sáb': 6, 'saturday': 6,
  };
  const brazilNow = new Date(Date.now() - 3 * 60 * 60 * 1000);
  const weekday = brazilNow.getUTCDay();
  if (!drawDays.some(d => (dayMap[d.toLowerCase()] ?? -1) === weekday)) return false;
  const time = timeForWeekday(drawTime, sundayDrawTime, weekday);
  const [h, m] = time.split(':').map(Number);
  const minutesNow = brazilNow.getUTCHours() * 60 + brazilNow.getUTCMinutes();
  const drawMinutes = h * 60 + m;
  return minutesNow >= drawMinutes - 60 && minutesNow <= drawMinutes + 70;
}

function getIsLiveVerified(
  data: LatestDraw | null,
  drawTime: string,
  sundayDrawTime?: string,
): boolean {
  if (!data) return false;
  const brazilNow = new Date(Date.now() - 3 * 60 * 60 * 1000);
  const dd = brazilNow.getUTCDate().toString().padStart(2, '0');
  const mm = (brazilNow.getUTCMonth() + 1).toString().padStart(2, '0');
  const yyyy = brazilNow.getUTCFullYear();
  const todayStr = `${dd}/${mm}/${yyyy}`;
  const dateToCheck = data.dataProximoConcurso === todayStr
    ? data.dataProximoConcurso
    : data.dataApuracao === todayStr ? data.dataApuracao : null;
  if (!dateToCheck) return false;
  const weekday = weekdayFromCaixaDate(dateToCheck);
  if (weekday === null) return false;
  const time = timeForWeekday(drawTime, sundayDrawTime, weekday);
  const [h, m] = time.split(':').map(Number);
  const drawMinutes = h * 60 + m;
  const minutesNow = brazilNow.getUTCHours() * 60 + brazilNow.getUTCMinutes();
  const lowerBound = data.dataApuracao === todayStr ? drawMinutes : drawMinutes - 60;
  return minutesNow >= lowerBound && minutesNow <= drawMinutes + 70;
}

// GET /api/lotteries
router.get("/", (req, res) => {
  res.json(LOTTERIES);
});

// GET /api/lotteries/live-status
// isLive = verificado contra os dados da Caixa (há sorteio hoje na janela).
// inWindow = relógio + calendário do dia, respeitando 21h nos dias regulares
// e 11h aos domingos para modalidades com sessão dominical, mesmo
// que a API da Caixa esteja fora do ar — o frontend mostra o card ao vivo
// na janela e, sem verificação, o link do canal em vez de um player vazio.
router.get("/live-status", async (req, res) => {
  const windowLotteries = LOTTERIES.filter(l => l.isActive && getIsLive(l.drawDays, l.drawTime, l.sundayDrawTime)).map(l => l.id);
  const inWindow = windowLotteries.length > 0;

  // Próximo sorteio (o mais próximo entre as modalidades ativas)
  let nextDrawAt: string | null = null;
  try {
    const nextDates = LOTTERIES.filter(l => l.isActive).map(l => getNextDrawDate(l.drawDays, l.drawTime, null, l.sundayDrawTime).getTime());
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
        if (getIsLiveVerified(data, l.drawTime, l.sundayDrawTime)) {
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
  const inWindow = LOTTERIES.some(l => l.isActive && getIsLive(l.drawDays, l.drawTime, l.sundayDrawTime));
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
  const lottery = LOTTERIES.find(l => l.id === req.params.id);
  if (!lottery) { res.status(404).json({ message: 'Lottery not found' }); return; }
  try {
    const data = await fetchLatestDraw(req.params.id);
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
  const lottery = LOTTERIES.find(l => l.id === req.params.id);
  if (!lottery) { res.status(404).json({ message: 'Lottery not found' }); return; }

  try {
    const data = await fetchLatestDraw(req.params.id);
    const caixaNextDate: string | null = data?.dataProximoConcurso || null;

    // Usa data real da Caixa quando disponível (mais preciso, evita erros em feriados)
    const nextDrawDate = getNextDrawDate(lottery.drawDays, lottery.drawTime, caixaNextDate, lottery.sundayDrawTime);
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

    const isLive = getIsLiveVerified(data, lottery.drawTime, lottery.sundayDrawTime);

    res.json({
      contestNumber,
      drawDate: nextDrawDate.toISOString(),
      drawTime: getDrawTimeForDate(nextDrawDate, lottery.drawTime, lottery.sundayDrawTime),
      timeRemaining: { days, hours, minutes, seconds },
      estimatedPrize,
      isLive,
      accumulated,
      nextDrawDateCaixa: caixaNextDate,
    });
  } catch {
    // Fallback sem API da Caixa
    const nextDrawDate = getNextDrawDate(lottery.drawDays, lottery.drawTime, null, lottery.sundayDrawTime);
    const now = new Date();
    const diff = Math.max(0, nextDrawDate.getTime() - now.getTime());
    const days    = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours   = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diff % (1000 * 60)) / 1000);
    const isLive  = getIsLive(lottery.drawDays, lottery.drawTime, lottery.sundayDrawTime);
    res.json({
      // Sem dados da Caixa não há como saber o próximo concurso — null em
      // vez de inventar 1. O frontend mostra "---" (LotteryCard usa
      // `nextDraw?.contestNumber || "---"`).
      contestNumber: null,
      drawDate: nextDrawDate.toISOString(),
      drawTime: getDrawTimeForDate(nextDrawDate, lottery.drawTime, lottery.sundayDrawTime),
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
  const lottery = LOTTERIES.find(l => l.id === req.params.id);
  if (!lottery) { res.status(404).json({ message: 'Lottery not found' }); return; }

  try {
    const draws       = await fetchHistoricalDraws(req.params.id, 30);
    const frequencies = computeFrequencies(lottery.totalNumbers, draws, lottery.startNumber ?? 1);

    const hot  = frequencies.filter(f => f.temperature === 'hot');
    const cold = frequencies.filter(f => f.temperature === 'cold');
    const warm = frequencies.filter(f => f.temperature === 'warm');

    res.json({
      frequencies,
      meta: {
        lotteryId: lottery.id,
        totalNumbers: lottery.totalNumbers,
        minNumbers: lottery.minNumbers,
        drawsAnalyzed: draws.length,
        recentWindow: Math.min(10, draws.length),
        topHot:  hot.slice(0, 10).map(f => f.number),
        topCold: cold.slice(0, 10).map(f => f.number),
        topWarm: warm.slice(0, 10).map(f => f.number),
        topFrequency: frequencies.slice(0, 15).map(f => ({ number: f.number, frequency: f.frequency, temperature: f.temperature })),
      },
    });
  } catch {
    res.json({ frequencies: computeFrequencies(lottery.totalNumbers, [], lottery.startNumber ?? 1), meta: {} });
  }
});

// POST /api/lotteries/:id/update-frequency
// Força recálculo das frequências (busca os últimos sorteios e recomputa)
router.post("/:id/update-frequency", async (req, res) => {
  const lottery = LOTTERIES.find(l => l.id === req.params.id);
  if (!lottery) { res.status(404).json({ message: 'Lottery not found' }); return; }

  try {
    const draws       = await fetchHistoricalDraws(req.params.id, 30);
    const frequencies = computeFrequencies(lottery.totalNumbers, draws, lottery.startNumber ?? 1);

    const hot  = frequencies.filter(f => f.temperature === 'hot');
    const cold = frequencies.filter(f => f.temperature === 'cold');
    const warm = frequencies.filter(f => f.temperature === 'warm');

    res.json({
      updated: true,
      frequencies,
      meta: {
        lotteryId: lottery.id,
        totalNumbers: lottery.totalNumbers,
        drawsAnalyzed: draws.length,
        topHot:  hot.slice(0, 10).map(f => f.number),
        topCold: cold.slice(0, 10).map(f => f.number),
        topWarm: warm.slice(0, 10).map(f => f.number),
        updatedAt: new Date().toISOString(),
      },
    });
  } catch {
    res.status(500).json({ message: 'Erro ao atualizar frequências.', updated: false });
  }
});

// GET /api/lotteries/:id/history
router.get("/:id/history", async (req, res) => {
  const lottery = LOTTERIES.find(l => l.id === req.params.id);
  if (!lottery) { res.status(404).json({ message: 'Lottery not found' }); return; }

  try {
    const count = Math.min(parseInt(req.query.count as string) || 20, 50);
    const draws = await fetchHistoricalDraws(req.params.id, count);
    res.json({ lotteryId: req.params.id, drawCount: draws.length, draws });
  } catch {
    res.json({ lotteryId: req.params.id, drawCount: 0, draws: [] });
  }
});


export default router;
