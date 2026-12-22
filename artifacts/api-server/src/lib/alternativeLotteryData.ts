import { fetchLatestDraw } from "./lotteryData";
import { getLotteryRule } from "@workspace/lottery-engine";
export type AlternativeLotteryId = "super6" | "super5" | "lotinha" | "chispaloto";

export interface AlternativeDrawInfo {
  lotteryId: AlternativeLotteryId;
  displayName: string;
  contestNumber: string;
  drawDate: string | null;
  drawTime: string | null;
  prizeDisplay: string;
  maxPrize: number;
  quotes: Array<{ markedNumbers: number; prizeForBaseBet: number; prizeFormatted: string }>;
  minimumBet: number | null;
  minNumbers: number | null;
  maxNumbers: number | null;
  totalNumbers: number | null;
  sourceUrl: string;
  fetchedAt: string;
  stale: boolean;
}

const SOURCES: Record<AlternativeLotteryId, { name: string; pageId: number; contestPrefix: string }> = {
  super6: { name: "Super 6", pageId: 8, contestPrefix: "SP6" },
  super5: { name: "Super 5", pageId: 2, contestPrefix: "SP5" },
  lotinha: { name: "Lotinha", pageId: 1, contestPrefix: "LTN" },
  chispaloto: { name: "Chispaloto", pageId: 26, contestPrefix: "CHI" },
};

const cache = new Map<AlternativeLotteryId, { value: AlternativeDrawInfo; expiresAt: number }>();
const CACHE_TTL_MS = 60_000;

// As extrações oficiais da CAIXA determinam concurso e calendário destas
// modalidades. A premiação máxima permanece separada, vinda do SuperJogo.
const CAIXA_SOURCE: Partial<Record<AlternativeLotteryId, string>> = {
  lotinha: "lotofacil",
  super6: "megasena",
  super5: "quina",
};


function decodeText(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function parseMoney(value: string): number {
  const normalized = value.replace(/[^0-9,.-]/g, "").replace(/\./g, "").replace(",", ".");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatBRL(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 2,
  }).format(value);
}

function parseContestDate(date: string, time: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date);
  if (!match || !/^\d{2}:\d{2}:\d{2}$/.test(time)) return null;
  const [, day, month, year] = match;
  const iso = `${year}-${month}-${day}T${time}-03:00`;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function scheduledDrawTime(text: string, date: string, lotteryId?: AlternativeLotteryId): string | null {
  const dateMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date);
  if (!dateMatch) return null;
  const [, day, month, year] = dateMatch;
  const weekday = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).getUTCDay();

  // Chispaloto possui grade própria, todos os dias às 18h.
  const daily = /Sorteios:\s*Todos os dias,?\s*às\s*(\d{1,2})h(\d{2})?/i.exec(text);
  if (daily) return `${daily[1].padStart(2, "0")}:${(daily[2] ?? "00").padStart(2, "0")}`;

  // A descrição da plataforma informa o horário efetivo; a tabela informa
  // o encerramento das apostas (20:55/10:55), que não deve ser usado.
  // A descrição pode publicar dois horários: sessão regular e sessão
  // dominical. A tabela da grade traz o fechamento das apostas e não serve
  // para determinar o horário do sorteio.
  const scheduleMatches = [...text.matchAll(/Horário do sorteio:\s*(\d{1,2})h(\d{2})?/gi)];
  if (scheduleMatches.length > 0) {
    const selected = weekday === 0
      ? scheduleMatches[scheduleMatches.length - 1]
      : scheduleMatches[0];
    return `${selected[1].padStart(2, "0")}:${(selected[2] ?? "00").padStart(2, "0")}`;
  }
  // Super 6, Super 5 e Lotinha usam o calendário oficial da CAIXA.
  // A página comercial pode omitir o texto "Horário do sorteio"; nesse
  // caso, usa-se a regra já cadastrada no motor, sem bloquear os dados.
  const rule = getLotteryRule(lotteryId ?? "");
  if (rule) return weekday === 0 && rule.sundayDrawTime ? rule.sundayDrawTime : rule.drawTime;
  return null;
}

export function extractInfo(html: string, lotteryId: AlternativeLotteryId): AlternativeDrawInfo {
  const source = SOURCES[lotteryId];
  const text = decodeText(html);

  // O HTML pode variar na marcação da tabela. Procura o primeiro registro
  // do concurso em todo o texto já normalizado, sem depender dos cabeçalhos.
  const contestPattern = new RegExp(
    "\\b(" + source.contestPrefix + "\\d+[A-Z]?)\\s+(\\d{2}/\\d{2}/\\d{4})\\s+(\\d{2}:\\d{2}:\\d{2})",
    "i",
  );
  // A tabela de cotação pode continuar válida mesmo quando a página
  // comercial não publica temporariamente o próximo concurso. A ausência
  // desse metadado não deve bloquear as informações de prêmio.
  const contest = contestPattern.exec(text);

  const maxPrizeMatch = /Prêmio máximo[^.]{0,100}?R\$\s*([0-9.]+(?:,[0-9]{2})?)/i.exec(text);
  const maxPrize = maxPrizeMatch ? parseMoney(maxPrizeMatch[1]) : 0;
  if (maxPrize <= 0) {
    throw new Error(`A cotação de prêmio de ${source.name} não foi encontrada na fonte.`);
  }

  const quotes = [...text.matchAll(/(\d{1,2})\s+dezenas[\s|]+R\$\s*([0-9.]+(?:,[0-9]{1,2})?)/gi)]
    .map((match) => {
      const markedNumbers = Number(match[1]);
      const prizeForBaseBet = parseMoney(match[2]);
      return { markedNumbers, prizeForBaseBet, prizeFormatted: formatBRL(prizeForBaseBet) };
    })
    .filter((quote) => Number.isInteger(quote.markedNumbers) && quote.markedNumbers > 0 && quote.prizeForBaseBet > 0);
  if (lotteryId === "super6" && quotes.length !== 12) {
    throw new Error(`A fonte apresentou ${quotes.length} de 12 faixas de cotação do Super 6.`);
  }

  const minBetMatch = /APOSTAS?\s+A PARTIR DE\s+R\$\s*([0-9.,]+)/i.exec(text);
  const minBet = minBetMatch ? parseMoney(minBetMatch[1]) : null;
  const rulesMatch = /Escolha de\s*(\d+)\s*a\s*(\d+)\s*números\s*\(de\s*0?1\s*até\s*(\d+)\)/i.exec(text);
  const scheduleTime = contest ? scheduledDrawTime(text, contest[2], lotteryId) : null;
  if (contest && !scheduleTime) {
    throw new Error(`Horário efetivo do sorteio de ${source.name} não encontrado na descrição da plataforma.`);
  }
  const drawDate = contest && scheduleTime ? parseContestDate(contest[2], `${scheduleTime}:00`) : null;
  const stale = !drawDate || new Date(drawDate).getTime() <= Date.now();

  return {
    lotteryId,
    displayName: source.name,
    // Não inferir o ID da modalidade alternativa pelo concurso da Caixa.
    contestNumber: contest?.[1].toUpperCase() ?? "",
    drawDate: stale ? null : drawDate,
    drawTime: scheduleTime,
    prizeDisplay: `Até ${formatBRL(maxPrize)}`,
    maxPrize,
    quotes,
    minimumBet: minBet,
    minNumbers: rulesMatch ? Number(rulesMatch[1]) : null,
    maxNumbers: rulesMatch ? Number(rulesMatch[2]) : null,
    totalNumbers: rulesMatch ? Number(rulesMatch[3]) : null,
    sourceUrl: `https://superjogo.loteriabr.com/admin/bets/games/create/${source.pageId}`,
    fetchedAt: new Date().toISOString(),
    stale,
  };
}

export async function fetchAlternativeDrawInfo(
  lotteryId: string,
  options: { bypassCache?: boolean } = {},
): Promise<AlternativeDrawInfo> {
  if (!(lotteryId in SOURCES)) throw new Error("Modalidade alternativa desconhecida.");
  const id = lotteryId as AlternativeLotteryId;
  const cached = cache.get(id);
  if (!options.bypassCache && cached && cached.expiresAt > Date.now()) return cached.value;

  const source = SOURCES[id];
  const sourceUrl = `https://superjogo.loteriabr.com/admin/bets/games/create/${source.pageId}`;
  const response = await fetch(sourceUrl, {
    headers: {
      "Accept": "text/html,application/xhtml+xml",
      "Accept-Language": "pt-BR,pt;q=0.9",
      "User-Agent": "Mozilla/5.0 (compatible; SharkLoto/1.0; +https://github.com/shark062/Shark-Loto)",
      "Cache-Control": "no-cache",
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Fonte ${source.name} respondeu HTTP ${response.status}.`);

  const html = await response.text();
  if (!html || html.length < 1000) throw new Error(`Resposta inválida da fonte de ${source.name}.`);

  const text = decodeText(html);
  const value = extractInfo(html, id);
  const caixaLotteryId = CAIXA_SOURCE[id];
  if (caixaLotteryId) {
    const official = await fetchLatestDraw(caixaLotteryId);
    // A API principal da CAIXA pode bloquear requisições do Render (HTTP 403).
    // fetchLatestDraw usa mirrors que reproduzem os concursos da CAIXA e valida
    // a atualidade pelo calendário. Aceitamos esses mirrors somente quando
    // o dado está fresco; nunca usamos cache expirado nem fallback estático.
    if (
      !official ||
      official.stale ||
      official.source === "static-fallback" ||
      official.source === "cache-expirado"
    ) {
      throw new Error(`Resultado da CAIXA indisponível ou desatualizado para ${source.name}.`);
    }
    const nextContest = Number(official.numeroConcursoProximo);
    const nextDate = official.dataProximoConcurso;
    if (!Number.isFinite(nextContest) || nextContest <= 0 || !nextDate) {
      throw new Error(`A CAIXA não informou o próximo concurso/data ou a plataforma não informou o horário de ${source.name}.`);
    }
    const dateMatch = /^([0-9]{2})[/]([0-9]{2})[/]([0-9]{4})$/.exec(nextDate);
    if (!dateMatch) throw new Error(`Data oficial inválida para ${source.name}.`);
    const [, day, month, year] = dateMatch;
    // A coluna "Data do Sorteio" da grade é o encerramento das apostas
    // (20:55/10:55), não o horário efetivo do sorteio. A sessão oficial
    // ocorre às 21h em dias noturnos e às 11h aos domingos.
    const scheduleTime = scheduledDrawTime(text, nextDate, id);
    if (!scheduleTime) throw new Error(`Horário efetivo do próximo sorteio de ${source.name} não encontrado para a data oficial.`);
    const nextDraw = new Date(`${year}-${month}-${day}T${scheduleTime}:00-03:00`);
    if (Number.isNaN(nextDraw.getTime()) || nextDraw.getTime() <= Date.now()) {
      throw new Error(`A data/horário do próximo sorteio de ${source.name} precisa ser atualizada.`);
    }
    // O concurso exibido no card pertence à modalidade alternativa
    // (SP6..., SP5..., LTN...), não ao concurso da loteria oficial usada
    // apenas para fornecer a extração e o calendário.
    value.drawDate = nextDraw.toISOString();
    value.drawTime = scheduleTime;
    value.stale = false;
  }
  cache.set(id, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}
