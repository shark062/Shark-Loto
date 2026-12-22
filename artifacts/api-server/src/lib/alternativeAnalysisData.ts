import {
  fetchDrawByContest,
  fetchHistoricalDraws,
  fetchLatestDraw,
  type LatestDraw,
} from "./lotteryData";
import { getStoredDrawRecords } from "./learningStore";

const OFFICIAL_SOURCE: Record<string, string> = {
  super6: "megasena",
  super5: "quina",
  lotinha: "lotofacil",
};

const CHISPALOTO_URL = "https://superjogo.loteriabr.com/admin/bets/games/create/26";
const CACHE_TTL = 60_000;

type ParsedPlatformDraw = { contest: number; date: string; time: string; numbers: number[] };
const historyCache = new Map<string, { at: number; draws: number[][]; records: ParsedPlatformDraw[]; latest: LatestDraw }>();

function decodePage(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function parsePlatformDraws(html: string): ParsedPlatformDraw[] {
  const text = decodePage(html);
  const pattern = /Sorteio\s+#CHI(\d+)[A-Z]?\s+(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}:\d{2})(?::\d{2})?\s+Resultado\s+((?:\d{2}\s+){4}\d{2})/gi;
  const draws: ParsedPlatformDraw[] = [];
  for (const match of text.matchAll(pattern)) {
    const numbers = match[6].trim().split(/\s+/).map(Number);
    if (numbers.length !== 5 || new Set(numbers).size !== 5 || numbers.some((n) => n < 1 || n > 28)) continue;
    const date = `${match[4]}-${match[3]}-${match[2]}`;
    draws.push({ contest: Number(match[1]), date, time: match[5], numbers: numbers.sort((a, b) => a - b) });
  }
  const unique = new Map<number, ParsedPlatformDraw>();
  for (const draw of draws) if (!unique.has(draw.contest)) unique.set(draw.contest, draw);
  return [...unique.values()].sort((a, b) => b.contest - a.contest);
}

async function fetchChispalotoPage(): Promise<string> {
  const response = await fetch(CHISPALOTO_URL, {
    headers: {
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "pt-BR,pt;q=0.9",
      "User-Agent": "Mozilla/5.0 (compatible; SharkLoto/1.0; +https://github.com/shark062/Shark-Loto)",
      "Cache-Control": "no-cache",
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`SuperJogo/Chispaloto respondeu HTTP ${response.status}.`);
  const html = await response.text();
  if (html.length < 1000) throw new Error("Página de resultados do Chispaloto inválida.");
  return html;
}

async function getChispalotoData(): Promise<{ draws: number[][]; records: ParsedPlatformDraw[]; latest: LatestDraw }> {
  const cached = historyCache.get("chispaloto");
  if (cached && Date.now() - cached.at < CACHE_TTL) return { draws: cached.draws, records: cached.records, latest: cached.latest };

  const html = await fetchChispalotoPage();
  const parsed = parsePlatformDraws(html);
  if (parsed.length === 0) throw new Error("A fonte não apresentou resultados verificáveis do Chispaloto.");

  const newest = parsed[0];
  // A grade pública informa explicitamente o próximo concurso. O número
  // não é inferido por incremento: os IDs publicados podem saltar concursos.
  const pageText = decodePage(html);
  const upcoming = /CHISPALOTO\s+CHI(\d+)[A-Z]?\s+(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}:\d{2})(?::\d{2})?/i.exec(pageText);
  const drawDate = new Date(`${newest.date}T${newest.time}:00-03:00`);
  const ageMs = Date.now() - drawDate.getTime();
  const latest: LatestDraw = {
    numero: newest.contest,
    contestNumber: newest.contest,
    dezenas: newest.numbers.map((n) => String(n).padStart(2, "0")),
    dataApuracao: newest.date,
    ...(upcoming ? {
      numeroConcursoProximo: Number(upcoming[1]),
      dataProximoConcurso: `${upcoming[2]}/${upcoming[3]}/${upcoming[4]}`,
    } : {}),
    stale: !Number.isFinite(drawDate.getTime()) || ageMs > 36 * 60 * 60 * 1000 || ageMs < -60 * 60 * 1000,
    source: "superjogo-chispaloto",
  };
  const draws = parsed.map((draw) => draw.numbers);
  historyCache.set("chispaloto", { at: Date.now(), draws, records: parsed, latest });
  return { draws, records: parsed, latest };
}

/** Último resultado real, preservando a origem e o estado de atualidade. */
export async function fetchAnalysisLatestDraw(
  lotteryId: string,
  options: { bypassCache?: boolean } = {},
): Promise<LatestDraw | null> {
  if (lotteryId === "chispaloto") {
    if (options.bypassCache) historyCache.delete("chispaloto");
    return (await getChispalotoData()).latest;
  }
  const sourceId = OFFICIAL_SOURCE[lotteryId];
  return fetchLatestDraw(sourceId ?? lotteryId, options);
}

/** Histórico mais recente primeiro. Cada alternativa mantém seu próprio ID no banco. */
export async function fetchAnalysisHistoricalDraws(lotteryId: string, count = 30): Promise<number[][]> {
  if (lotteryId === "chispaloto") {
    // Une os resultados publicados com o histórico real já salvo no banco.
    // A página pode mostrar menos de 30 concursos; os registros persistidos
    // continuam alimentando frequência, atrasos e mapa de calor.
    const stored = await getStoredDrawRecords("chispaloto", count);
    let published: ParsedPlatformDraw[] = [];
    try {
      published = (await getChispalotoData()).records;
    } catch {
      // Se a fonte estiver fora do ar, preserva o histórico persistido.
    }
    const byContest = new Map<number, number[]>();
    for (const draw of stored) byContest.set(draw.contestNumber, draw.numbers);
    for (const draw of published) if (!byContest.has(draw.contest)) byContest.set(draw.contest, draw.numbers);
    return [...byContest.entries()]
      .sort((a, b) => b[0] - a[0])
      .slice(0, Math.max(1, count))
      .map(([, numbers]) => numbers);
  }
  const sourceId = OFFICIAL_SOURCE[lotteryId];
  return fetchHistoricalDraws(sourceId ?? lotteryId, count);
}

/** Histórico verificável com metadados para persistir cada concurso sem inferir números ou datas. */
export async function fetchAnalysisHistoricalRecords(lotteryId: string, count = 30): Promise<Array<{ contest: number; date: string; numbers: number[]; source: string }>> {
  if (lotteryId !== "chispaloto") return [];
  const stored = await getStoredDrawRecords("chispaloto", count);
  let published: ParsedPlatformDraw[] = [];
  try {
    published = (await getChispalotoData()).records;
  } catch {
    // A fonte indisponível não apaga o histórico já persistido.
  }
  const byContest = new Map<number, { contest: number; date: string; numbers: number[]; source: string }>();
  for (const draw of stored) {
    byContest.set(draw.contestNumber, {
      contest: draw.contestNumber,
      date: draw.date ?? "",
      numbers: draw.numbers,
      source: draw.source ?? "draw_history",
    });
  }
  for (const draw of published) {
    if (!byContest.has(draw.contest)) byContest.set(draw.contest, {
      contest: draw.contest,
      date: draw.date,
      numbers: draw.numbers,
      source: "superjogo-chispaloto",
    });
  }
  return [...byContest.values()].sort((a, b) => b.contest - a.contest).slice(0, Math.max(1, count));
}

/** Busca concurso exato para catch-up, sem inferir o número pela posição. */
export async function fetchAnalysisDrawByContest(
  lotteryId: string,
  contestNumber: number,
): Promise<number[] | null> {
  if (lotteryId === "chispaloto") {
    // processLottery já carrega/persiste o histórico publicado no início do
    // ciclo. Reutiliza o cache de 5 min de getChispalotoData em vez de baixar
    // a mesma página novamente para cada concurso pendente do catch-up.
    const { records } = await getChispalotoData();
    return records.find((draw) => draw.contest === contestNumber)?.numbers ?? null;
  }
  const sourceId = OFFICIAL_SOURCE[lotteryId];
  return fetchDrawByContest(sourceId ?? lotteryId, contestNumber);
}
