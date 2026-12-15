import { Router, type Request, type Response } from "express";
import { LOTTERIES, fetchLatestDraw, fetchHistoricalTrevos, type LatestDraw } from "../lib/lotteryData";
import { parsePrizeTiers } from "../lib/prize";
import { fetchAlternativeDrawInfo } from "../lib/alternativeLotteryData";
import { getLotteryRule, analyzeDraws, ALTERNATIVE_LOTTERIES } from "@workspace/lottery-engine";
import { fetchAnalysisHistoricalDraws, fetchAnalysisHistoricalRecords, fetchAnalysisLatestDraw } from "../lib/alternativeAnalysisData";

const router = Router();

function formatBRL(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "—";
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
    drawnTrevos: lotteryId === "maismilionaria"
      ? (data.trevosSorteados?.map(Number) ?? [])
      : [],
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

/** Datas e horários interpretados no fuso de Brasília (UTC-3). */
function weekdayFromCaixaDate(dateStr: string): number | null {
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(dateStr)) return null;
  const [day, month, year] = dateStr.split("/").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return Number.isNaN(date.getTime()) ? null : date.getUTCDay();
}

function timeForWeekday(drawTime: string, sundayDrawTime: string | undefined, weekday: number): string {
  return weekday === 0 && sundayDrawTime ? sundayDrawTime : drawTime;
}

function parseCaixaDate(dateStr: string, drawTime: string, sundayDrawTime?: string): Date | null {
  const weekday = weekdayFromCaixaDate(dateStr);
  if (weekday === null) return null;
  const [day, month, year] = dateStr.split("/").map(Number);
  const [hour, minute] = timeForWeekday(drawTime, sundayDrawTime, weekday).split(":").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day, hour + 3, minute, 0, 0));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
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
    domingo: 0, sunday: 0, dom: 0,
    segunda: 1, "segunda-feira": 1, seg: 1, monday: 1,
    terça: 2, terca: 2, ter: 2, tuesday: 2,
    quarta: 3, qua: 3, wednesday: 3,
    quinta: 4, qui: 4, thursday: 4,
    sexta: 5, sex: 5, friday: 5,
    sábado: 6, sabado: 6, sáb: 6, saturday: 6,
  };
  const days = drawDays.map(day => dayMap[day.toLowerCase()] ?? -1).filter(day => day >= 0);
  if (days.length === 0) throw new Error("A modalidade não possui calendário fixo de sorteio.");
  const now = new Date();
  const brazilNow = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  const today = brazilNow.getUTCDay();
  const minutesNow = brazilNow.getUTCHours() * 60 + brazilNow.getUTCMinutes();
  for (let offset = 0; offset <= 7; offset++) {
    const weekday = (today + offset) % 7;
    if (!days.includes(weekday)) continue;
    const [hour, minute] = timeForWeekday(drawTime, sundayDrawTime, weekday).split(":").map(Number);
    const drawMinutes = hour * 60 + minute;
    if (offset === 0 && minutesNow > drawMinutes + 70) continue;
    const target = new Date(Date.UTC(
      brazilNow.getUTCFullYear(), brazilNow.getUTCMonth(), brazilNow.getUTCDate() + offset,
      hour + 3, minute, 0, 0,
    ));
    if (target.getTime() > now.getTime() || offset === 0) return target;
  }
  throw new Error("Não foi possível calcular o próximo sorteio.");
}

function getIsLive(drawDays: string[], drawTime: string, sundayDrawTime?: string): boolean {
  const dayMap: Record<string, number> = {
    domingo: 0, sunday: 0, dom: 0,
    segunda: 1, "segunda-feira": 1, seg: 1, monday: 1,
    terça: 2, terca: 2, ter: 2, tuesday: 2,
    quarta: 3, qua: 3, wednesday: 3,
    quinta: 4, qui: 4, thursday: 4,
    sexta: 5, sex: 5, friday: 5,
    sábado: 6, sabado: 6, sáb: 6, saturday: 6,
  };
  const brazilNow = new Date(Date.now() - 3 * 60 * 60 * 1000);
  const weekday = brazilNow.getUTCDay();
  if (!drawDays.some(day => (dayMap[day.toLowerCase()] ?? -1) === weekday)) return false;
  const [hour, minute] = timeForWeekday(drawTime, sundayDrawTime, weekday).split(":").map(Number);
  const minutesNow = brazilNow.getUTCHours() * 60 + brazilNow.getUTCMinutes();
  const drawMinutes = hour * 60 + minute;
  return minutesNow >= drawMinutes - 60 && minutesNow <= drawMinutes + 70;
}

function getIsLiveVerified(data: LatestDraw | null, drawTime: string, sundayDrawTime?: string): boolean {
  if (!data) return false;
  const brazilNow = new Date(Date.now() - 3 * 60 * 60 * 1000);
  const today = `${brazilNow.getUTCDate().toString().padStart(2, "0")}/${(brazilNow.getUTCMonth() + 1).toString().padStart(2, "0")}/${brazilNow.getUTCFullYear()}`;
  const date = data.dataProximoConcurso === today
    ? data.dataProximoConcurso
    : data.dataApuracao === today ? data.dataApuracao : null;
  if (!date) return false;
  const weekday = weekdayFromCaixaDate(date);
  if (weekday === null) return false;
  const [hour, minute] = timeForWeekday(drawTime, sundayDrawTime, weekday).split(":").map(Number);
  const drawMinutes = hour * 60 + minute;
  const minutesNow = brazilNow.getUTCHours() * 60 + brazilNow.getUTCMinutes();
  const lowerBound = data.dataApuracao === today ? drawMinutes : drawMinutes - 60;
  return minutesNow >= lowerBound && minutesNow <= drawMinutes + 70;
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
  // Inclui também as quatro modalidades alternativas no mesmo feed consumido
  // pela tela de resultados. Antes, LOTTERIES continha somente as modalidades
  // oficiais e os cards alternativos nunca recebiam um item neste endpoint.
  const allLotteries = [...LOTTERIES, ...ALTERNATIVE_LOTTERIES].filter(l => l.isActive);
  const alternativeIds = new Set(ALTERNATIVE_LOTTERIES.map(l => l.id));
  const inWindow = allLotteries.some(l => getIsLive(l.drawDays, l.drawTime, l.sundayDrawTime));
  const fetchedAt = new Date().toISOString();

  const results = await Promise.all(
    allLotteries.map(async (l) => {
      try {
        const data = alternativeIds.has(l.id)
          ? await fetchAnalysisLatestDraw(l.id, { bypassCache: inWindow })
          : await fetchLatestDraw(l.id, { bypassCache: inWindow });
        if (!data) {
          return {
            lotteryId: l.id, displayName: l.displayName,
            contestNumber: null, drawnNumbers: [], drawDate: null,
            estimatedPrize: '—', stale: true, source: 'indisponivel', available: false,
            nextContestNumber: null, nextDrawDate: null, accumulated: false, specialPrizeReserve: null,
          };
        }
        const normalized = normalizeDrawData(data, l.id);
        return {
          lotteryId: l.id,
          displayName: l.displayName,
          contestNumber: normalized?.contestNumber ?? null,
          drawnNumbers: normalized?.drawnNumbers ?? [],
          drawnTrevos: normalized?.drawnTrevos ?? [],
          drawDate: normalized?.drawDate ?? null,
          estimatedPrize: normalized?.estimatedPrize ?? '—',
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
          estimatedPrize: '—', stale: true, source: 'indisponivel', available: false,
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
    if (req.params.id === "maismilionaria") {
      const data = await fetchLatestDraw("maismilionaria", { bypassCache: req.query.refresh === "1" });
      const rule = getLotteryRule("maismilionaria");
      const lottery = LOTTERIES.find((item) => item.id === "maismilionaria");
      if (!data || data.stale || data.source === "static-fallback" || data.source === "cache-expirado" || !lottery) {
        res.status(503).json({ message: "Informações oficiais da +Milionária indisponíveis ou desatualizadas.", stale: true });
        return;
      }
      const prize = Number(data.valorEstimadoProximoConcurso ?? 0);
      const nextContest = Number(data.numeroConcursoProximo ?? Number(data.numero ?? 0) + 1);
      const nextDraw = getNextDrawDate(
        lottery.drawDays,
        lottery.drawTime,
        data.dataProximoConcurso ?? null,
        lottery.sundayDrawTime,
      );
      const weekday = new Date(nextDraw.getTime() - 3 * 60 * 60 * 1000).getUTCDay();
      res.setHeader("Cache-Control", "public, max-age=30");
      res.json({
        lotteryId: "maismilionaria",
        displayName: "+Milionária",
        contestNumber: String(nextContest),
        drawDate: nextDraw.toISOString(),
        drawTime: timeForWeekday(lottery.drawTime, lottery.sundayDrawTime, weekday),
        prizeDisplay: prize > 0 ? formatBRL(prize) : "A consultar",
        maxPrize: prize,
        minimumBet: null,
        minNumbers: rule?.minNumbers ?? 6,
        maxNumbers: rule?.maxNumbers ?? 12,
        totalNumbers: rule?.totalNumbers ?? 50,
        sourceUrl: "https://loterias.caixa.gov.br/Paginas/+milionaria.aspx",
        fetchedAt: new Date().toISOString(),
        stale: false,
      });
      return;
    }
    const info = await fetchAlternativeDrawInfo(
      req.params.id,
      { bypassCache: req.query.refresh === "1" },
    );
    res.setHeader("Cache-Control", "public, max-age=30");
    res.json(info);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Fonte temporariamente indisponível.";
    console.error(`[AlternativeLotteryInfo] ${req.params.id}: ${message}`, error);
    res.status(503).json({ message, source: "superjogo.loteriabr.com" });
  }
});

// GET /api/lotteries/:id
router.get("/:id", async (req, res) => {
  const lottery = LOTTERIES.find(l => l.id === req.params.id);
  if (!lottery) { res.status(404).json({ message: 'Lottery not found' }); return; }
  res.json(lottery);
});

// GET /api/lotteries/:id/latest — último resultado oficial de uma modalidade.
router.get("/:id/latest", async (req, res) => {
  const lotteryId = req.params.id;
  if (!getLotteryRule(lotteryId)) {
    res.status(404).json({ message: "Lottery not found" });
    return;
  }
  try {
    const data = await fetchLatestDraw(lotteryId, { bypassCache: req.query.refresh === "1" });
    if (!data || data.stale || data.source === "static-fallback" || data.source === "cache-expirado") {
      res.status(503).json({ message: "Resultado indisponível ou desatualizado.", stale: true });
      return;
    }
    res.setHeader("Cache-Control", "public, max-age=30");
    res.json({
      ...normalizeDrawData(data, lotteryId),
      stale: false,
      source: data.source ?? "desconhecida",
      estimatedPrize: formatBRL(data.valorEstimadoProximoConcurso),
      nextDrawDate: data.dataProximoConcurso ?? null,
    });
  } catch {
    res.status(503).json({ message: "Resultado indisponível no momento." });
  }
});

// GET /api/lotteries/maismilionaria/trevos — histórico real da matriz de trevos.
router.get("/:id/trevos", async (req, res) => {
  if (req.params.id !== "maismilionaria") {
    res.status(404).json({ message: "Matriz de trevos disponível somente na +Milionária." });
    return;
  }
  try {
    const draws = await fetchHistoricalTrevos(30);
    res.setHeader("Cache-Control", "public, max-age=60");
    res.json({ lotteryId: "maismilionaria", matrix: "trevos", drawsAnalyzed: draws.length, draws });
  } catch {
    res.status(503).json({ message: "Histórico de trevos indisponível no momento." });
  }
});

async function drawsHandler(req: Request<{ id: string }>, res: Response) {
  const lottery = getLotteryRule(req.params.id);
  if (!lottery) { res.status(404).json({ message: 'Lottery not found' }); return; }
  try {
    if (req.params.id === "chispaloto") {
      const records = await fetchAnalysisHistoricalRecords("chispaloto", 30);
      res.setHeader("Cache-Control", "public, max-age=60");
      res.json(records.map((record) => ({
        id: record.contest,
        lotteryId: "chispaloto",
        contestNumber: record.contest,
        drawnNumbers: record.numbers,
        drawDate: record.date,
        prizeAmount: "Não informado pela fonte",
        source: record.source,
        stale: false,
      })));
      return;
    }
    const data = await fetchAnalysisLatestDraw(req.params.id);
    const normalized = normalizeDrawData(data, req.params.id);
    res.json(normalized ? [normalized] : []);
  } catch {
    res.json([]);
  }
}

router.get("/:id/draws", drawsHandler);
router.get("/:id/draws/:extra", drawsHandler);

// GET /api/lotteries/maismilionaria/trevos/frequency
// A matriz de trevos é analisada separadamente da matriz de 6 dezenas.
router.get("/:id/trevos/frequency", async (req, res) => {
  if (req.params.id !== "maismilionaria") {
    res.status(404).json({ message: "Matriz de trevos disponível somente na +Milionária." });
    return;
  }
  try {
    const draws = await fetchHistoricalTrevos(30);
    const recent = draws.slice(0, 10);
    const frequencies = Array.from({ length: 6 }, (_, index) => {
      const number = index + 1;
      const frequency = draws.filter(draw => draw.trevos.includes(number)).length;
      const recentFrequency = recent.filter(draw => draw.trevos.includes(number)).length;
      const firstSeen = draws.findIndex(draw => draw.trevos.includes(number));
      return {
        number,
        frequency,
        recentFrequency,
        delay: firstSeen < 0 ? draws.length : firstSeen,
        percentage: draws.length ? Number(((frequency / draws.length) * 100).toFixed(1)) : 0,
      };
    });
    const ranked = [...frequencies].sort((a, b) => b.frequency - a.frequency || a.number - b.number);
    const rankByNumber = new Map(ranked.map((item, index) => [item.number, index + 1]));
    res.json({
      lotteryId: "maismilionaria",
      matrix: "trevos",
      drawsAnalyzed: draws.length,
      latestContest: draws[0]?.contestNumber ?? null,
      insufficient: draws.length < 2,
      frequencies: frequencies.map(item => ({
        ...item,
        rank: rankByNumber.get(item.number) ?? 0,
        temperature: draws.length < 2 ? "warm" : (rankByNumber.get(item.number) ?? 0) <= 2 ? "hot" : (rankByNumber.get(item.number) ?? 0) >= 5 ? "cold" : "warm",
      })),
      note: draws.length < 2
        ? "Histórico de trevos insuficiente na fonte disponível. Nenhuma frequência foi estimada."
        : "Frequências e atrasos calculados somente com trevos publicados nos concursos recuperados; não são previsões.",
    });
  } catch {
    res.status(503).json({ message: "Histórico de trevos indisponível no momento." });
  }
});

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
        // Mantém o identificador próprio da modalidade (SP6..., SP5..., LTN...).
        contestNumber: info.contestNumber,
        drawDate: info.drawDate,
        drawTime: info.drawTime,
        timeRemaining: {
          days: Math.floor(diff / 86400000),
          hours: Math.floor((diff % 86400000) / 3600000),
          minutes: Math.floor((diff % 3600000) / 60000),
          seconds: Math.floor((diff % 60000) / 1000),
        },
        // Nas modalidades alternativas o prêmio é a cotação máxima publicada
        // pela plataforma, não a estimativa de prêmio da loteria oficial.
        estimatedPrize: info.prizeDisplay,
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
      drawTime: (() => { const weekday = new Date(nextDrawDate.getTime() - 3 * 60 * 60 * 1000).getUTCDay(); return timeForWeekday(lottery.drawTime, lottery.sundayDrawTime, weekday); })(),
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
      drawTime: (() => { const weekday = new Date(nextDrawDate.getTime() - 3 * 60 * 60 * 1000).getUTCDay(); return timeForWeekday(lottery.drawTime, lottery.sundayDrawTime, weekday); })(),
      timeRemaining: { days, hours, minutes, seconds },
      estimatedPrize: '—',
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
    const requestedCount = Number(req.query.count);
    const count = Number.isInteger(requestedCount) && requestedCount > 0
      ? Math.min(requestedCount, 50)
      : 30;
    const draws = await fetchAnalysisHistoricalDraws(req.params.id, count);
    res.json({ lotteryId: req.params.id, drawCount: draws.length, draws });
  } catch {
    res.status(503).json({ lotteryId: req.params.id, drawCount: 0, draws: [], message: "Histórico indisponível." });
  }
});


export default router;
