import {
  LOTTERIES as ENGINE_LOTTERIES,
  ALL_LOTTERY_RULES,
  analyzeDraws,
  getLotteryRule as getEngineRule,
  type LotteryRule as EngineLotteryRule,
} from "@workspace/lottery-engine";

const CAIXA_API = 'https://servicebus2.caixa.gov.br/portaldeloterias/api';

// Lista de fallbacks em ordem de prioridade
// 1 - API principal da Caixa (oficial; pode dar 403 fora do Brasil)
// 2 - Mirror superfacil (dados abertos, sem chave — atualizado logo após cada
//     sorteio; formato próprio, adaptado em fetchLatestDraw)
// 3 - Mirror loteriasapi (Vercel)
// 4 - API alternativa loteria-alt (Vercel)
// 5 - Mirror loteriascaixa (Heroku, devolve o histórico em array; usa-se o
//     concurso mais recente — formato próprio, adaptado em fetchLatestDraw)
export type FallbackFormat = 'caixa' | 'superfacil' | 'array' | 'acheconcursos' | 'heroku' | 'riodepremios';
export interface CaixaFallback { name: string; baseUrl: string; timeout: number; path?: (lotteryId: string) => string; format?: FallbackFormat; exactUrl?: boolean; onlyFor?: string[] }
export const CAIXA_FALLBACKS: CaixaFallback[] = [
  { name: 'caixa-principal',  baseUrl: 'https://servicebus2.caixa.gov.br/portaldeloterias/api', timeout: 10000 },
  // O Heroku documenta /{loteria}/latest; o endpoint sem /latest era o histórico
  // e podia devolver um concurso anterior. Mirrors alternativos têm timeout curto.
  { name: 'loteriascaixa-latest', baseUrl: 'https://loteriascaixa-api.herokuapp.com/api', timeout: 2500, path: (id) => `/${id}/latest`, format: 'heroku', onlyFor: ['quina'] },
  { name: 'loterias-gutotech',   baseUrl: 'https://loterias-gutotech.herokuapp.com/api',      timeout: 2500, path: (id) => `/${id}/latest`, format: 'heroku', onlyFor: ['quina'] },
  { name: 'loterias-caixa-gov',  baseUrl: 'https://loterias-caixa-gov.herokuapp.com/api',      timeout: 2500, path: (id) => `/${id}/latest`, format: 'heroku', onlyFor: ['quina'] },
  // Para Quina, a página secundária é tentada antes do espelho JSON histórico.
  { name: 'acheconcursos',    baseUrl: 'https://www.acheconcursos.com.br/loterias/quina',       timeout: 2500, format: 'acheconcursos', exactUrl: true, onlyFor: ['quina'] },
  { name: 'superfacil',       baseUrl: 'https://loteria.superfacil.site/api/v1',                    timeout: 10000, path: (id) => `/${id}/ultimo/`, format: 'superfacil' },
  { name: 'loteriasapi',      baseUrl: 'https://loteriasapi.vercel.app/api',                    timeout: 8000  },
  { name: 'loteria-alt',      baseUrl: 'https://loterias-api.vercel.app/api',                   timeout: 8000  },
  { name: 'loteriascaixa',    baseUrl: 'https://loteriascaixa-api.herokuapp.com/api',            timeout: 10000, format: 'array' },
  // Espelho editorial secundário para Super Sete. Só é aceito quando a data
  // coincide com o último sorteio previsto no calendário; a origem permanece
  // identificada como terceira parte, nunca como CAIXA oficial.
  { name: 'riodepremios-super-sete', baseUrl: 'https://www.riodepremios.com.br/super-sete/', timeout: 4000, format: 'riodepremios', exactUrl: true, onlyFor: ['supersete'] },
];

const CAIXA_HEADERS = {
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  'Referer': 'https://loterias.caixa.gov.br/',
  'Origin': 'https://loterias.caixa.gov.br',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Cache-Control': 'no-cache',
};

// ── Regras das modalidades — fonte única: @workspace/lottery-engine (Fase 4) ──
// LOTTERIES agora é o array do motor (mesmos campos de antes + drawCount,
// gridCols e minHits). Nada aqui duplica as regras: quem precisar da regra
// completa usa getEngineRule(); quem precisar da visão legada {min,max,count}
// (mcp-gateway) usa getLotteryRule(s) abaixo.
export const LOTTERIES: EngineLotteryRule[] = ENGINE_LOTTERIES;

export interface NumberFrequency {
  number: number;
  frequency: number;
  recentFrequency: number;
  delay: number;
  percentage: number;
  recentPercentage: number;
  temperature: 'hot' | 'warm' | 'cold';
  rank: number;
  isHot?: boolean;
  isCold?: boolean;
}

// Dados estáticos usados como último recurso quando TODAS as APIs falham
// (ex: Render bloqueando outbound para servicebus2.caixa.gov.br).
// ATENÇÃO (4.2): são dados de junho/2026 e NUNCA devem ser apresentados como
// resultado atual — fetchLatestDraw os devolve marcados com
// `stale: true, source: "static-fallback"` e o frontend deve avisar o usuário.
export interface StaticDrawFallback {
  numero: number;
  dezenas: string[];
  dataApuracao: string;
  valorEstimadoProximoConcurso: number;
  numeroConcursoProximo: number;
  dataProximoConcurso: string;
}

const STATIC_DRAW_FALLBACKS: Record<string, StaticDrawFallback> = {
  megasena:   { numero: 3025, dezenas: ['04','16','28','36','48','60'], dataApuracao: '2026-06-28', valorEstimadoProximoConcurso: 23000000, numeroConcursoProximo: 3026, dataProximoConcurso: '01/07/2026' },
  lotofacil:  { numero: 3722, dezenas: ['01','03','05','07','09','11','13','15','17','19','21','23','24','25','04'], dataApuracao: '2026-06-28', valorEstimadoProximoConcurso: 1500000,  numeroConcursoProximo: 3723, dataProximoConcurso: '29/06/2026' },
  quina:      { numero: 7052, dezenas: ['03','15','27','44','68'], dataApuracao: '2026-06-28', valorEstimadoProximoConcurso: 500000,    numeroConcursoProximo: 7053, dataProximoConcurso: '29/06/2026' },
  // Lotomania (4.1): 20 dezenas REAIS do concurso 2943, sorteado em 29/06/2026
  // (conferido em oficinadanet, lotonacional e lotto.dev.br):
  // 03-09-10-11-13-14-18-23-29-32-51-64-65-70-78-84-85-87-95-96.
  // O valor anterior (50 dezenas em progressão aritmética) era inválido.
  lotomania:  { numero: 2943, dezenas: ['03','09','10','11','13','14','18','23','29','32','51','64','65','70','78','84','85','87','95','96'], dataApuracao: '2026-06-29', valorEstimadoProximoConcurso: 1100000, numeroConcursoProximo: 2944, dataProximoConcurso: '01/07/2026' },
  duplasena:  { numero: 2976, dezenas: ['05','12','24','38','42','50'], dataApuracao: '2026-06-28', valorEstimadoProximoConcurso: 5800000,  numeroConcursoProximo: 2977, dataProximoConcurso: '01/07/2026' },
  timemania:  { numero: 2410, dezenas: ['01','07','14','21','28','35','42','49','56','63'], dataApuracao: '2026-06-28', valorEstimadoProximoConcurso: 2700000,  numeroConcursoProximo: 2411, dataProximoConcurso: '01/07/2026' },
  diadesorte: { numero: 1232, dezenas: ['04','08','12','16','20','24','28'], dataApuracao: '2026-06-26', valorEstimadoProximoConcurso: 100000,    numeroConcursoProximo: 1233, dataProximoConcurso: '01/07/2026' },
  supersete:  { numero:  866, dezenas: ['0','1','2','3','4','5','6'],       dataApuracao: '2026-06-26', valorEstimadoProximoConcurso: 2400000,  numeroConcursoProximo:  867, dataProximoConcurso: '01/07/2026' },
};

// ── Regras por modalidade derivadas de LOTTERIES (6.3) ───────────────────────
// Fonte única de verdade: o motor (@workspace/lottery-engine). A visão legada
// {min, max, count} é derivada da regra completa — o MCP gateway (e qualquer
// outro consumidor legado) continua usando getLotteryRule(s) sem mudanças.
export interface LotteryRule {
  min: number;
  max: number;
  count: number;
  totalNumbers: number;
  startNumber: number;
}

export function getLotteryRule(lotteryId: string): LotteryRule | undefined {
  const r = getEngineRule(lotteryId);
  if (!r) return undefined;
  return {
    min: r.startNumber,
    max: r.startNumber + r.totalNumbers - 1,
    count: r.minNumbers,
    totalNumbers: r.totalNumbers,
    startNumber: r.startNumber,
  };
}

export function getLotteryRules(): Record<string, LotteryRule> {
  const rules: Record<string, LotteryRule> = {};
  for (const l of LOTTERIES) {
    const rule = getLotteryRule(l.id);
    if (rule) rules[l.id] = rule;
  }
  return rules;
}

/** Regra completa do motor (com drawCount, gridCols, minHits). */
export function getFullLotteryRule(lotteryId: string): EngineLotteryRule | undefined {
  return getEngineRule(lotteryId);
}

// ── Tipo do último sorteio (dados brutos da Caixa + marcação de origem) ──────
// `stale`/`source` (4.2): todo dado devolvido por fetchLatestDraw carrega de
// onde veio — "caixa-principal" | mirror | "cache-expirado" | "static-fallback".
// O frontend usa `stale: true` para avisar que o resultado pode estar
// desatualizado; `fallbackDate` é a data do sorteio estático (junho/2026).
export interface LatestDraw {
  numero?: number;
  contestNumber?: number;
  dezenas?: string[];
  listaDezenas?: string[];
  dezenasOrdemSorteio?: string[];
  /** Dezenas do 2º sorteio (Dupla Sena), quando a fonte as traz. */
  dezenasSegundoSorteio?: string[];
  /** Trevos sorteados na +Milionária (matriz independente de 1 a 6). */
  trevosSorteados?: string[];
  /** Time do coração sorteado (Timemania), ex.: "MANAUS/AM". */
  timeDoCoracao?: string;
  /** Mês da sorte sorteado (Dia de Sorte), ex.: "Novembro". */
  mesDaSorte?: string;
  dataApuracao?: string;
  valorEstimadoProximoConcurso?: number;
  numeroConcursoProximo?: number;
  dataProximoConcurso?: string;
  valorArrecadado?: string | number;
  acumulado?: boolean;
  stale: boolean;
  source: string;
  fallbackDate?: string;
  [key: string]: unknown;
}

type DrawCache = { draws: number[][]; latestContest: number; fetchedAt: number; cachedCount: number };
const cache: Record<string, DrawCache> = {};
const CACHE_TTL = 30 * 60 * 1000; // 30 minutos

// Cache separado para fetchLatestDraw (dado bruto da Caixa) — TTL 2 minutos
type LatestCache = { data: LatestDraw; fetchedAt: number };
const latestCache: Record<string, LatestCache> = {};
const LATEST_TTL = 2 * 60 * 1000; // 2 minutos

async function tryFetchCaixa(url: string, timeout = 10000): Promise<unknown> {
  try {
    const resp = await fetch(url, {
      headers: CAIXA_HEADERS,
      signal: AbortSignal.timeout(timeout),
    });
    if (resp.ok) return (await resp.json()) as unknown;
    console.error(`[Caixa] ${url} → HTTP ${resp.status}`);
  } catch (err) {
    console.error(`[Caixa] ${url} → ERRO: ${err instanceof Error ? err.message : String(err)}`);
  }
  return null;
}

const HTML_SOURCE_CACHE = new Map<string, { text: string; fetchedAt: number }>();
const HTML_SOURCE_CACHE_TTL_MS = 60_000;

async function tryFetchText(url: string, timeout = 8000): Promise<string | null> {
  const cached = HTML_SOURCE_CACHE.get(url);
  if (cached && Date.now() - cached.fetchedAt < HTML_SOURCE_CACHE_TTL_MS) {
    return cached.text;
  }
  try {
    const resp = await fetch(url, {
      headers: { ...CAIXA_HEADERS, Accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(timeout),
    });
    if (resp.ok) {
      const text = await resp.text();
      if (text.length >= 1000) HTML_SOURCE_CACHE.set(url, { text, fetchedAt: Date.now() });
      return text;
    }
    console.error(`[Caixa] ${url} → HTTP ${resp.status}`);
  } catch (err) {
    console.error(`[Caixa] ${url} → ERRO: ${err instanceof Error ? err.message : String(err)}`);
  }
  return null;
}

// ── Adaptadores de mirrors (formatos diferentes do da Caixa) ───────────────
// Convertem a resposta de cada mirror para o formato da Caixa (dezenas como
// strings "03", dataApuracao "DD/MM/YYYY", numero, numeroConcursoProximo,
// dataProximoConcurso). Devolvem null se a resposta não trouxer um sorteio válido.

function toBRDate(iso: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function parseDrawDate(s: string): Date | null {
  let m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return null;
}

const DAY_MAP: Record<string, number> = {
  dom: 0, domingo: 0, sunday: 0,
  seg: 1, segunda: 1, 'segunda-feira': 1, monday: 1,
  ter: 2, 'terça': 2, terca: 2, tuesday: 2,
  qua: 3, quarta: 3, wednesday: 3,
  qui: 4, quinta: 4, thursday: 4,
  sex: 5, sexta: 5, friday: 5,
  'sáb': 6, sab: 6, 'sábado': 6, sabado: 6, saturday: 6,
};

// Próxima data de sorteio (DD/MM/YYYY) depois de `from` (exclusivo), segundo
// os dias da semana da modalidade. Usado quando o mirror não informa a data
// do próximo concurso — nunca se usa data estática antiga para isso.
function nextDrawDateStr(rule: EngineLotteryRule, from: Date): string | null {
  const days = rule.drawDays.map(d => DAY_MAP[d.toLowerCase()] ?? -1).filter(d => d >= 0);
  if (days.length === 0) return null;
  for (let add = 1; add <= 7; add++) {
    const cand = new Date(from.getTime() + add * 24 * 60 * 60 * 1000);
    if (days.includes(cand.getUTCDay())) {
      const dd = cand.getUTCDate().toString().padStart(2, '0');
      const mm = (cand.getUTCMonth() + 1).toString().padStart(2, '0');
      return `${dd}/${mm}/${cand.getUTCFullYear()}`;
    }
  }
  return null;
}

// Data do sorteio mais recente que já deveria ter sido publicado, segundo o
// calendário da modalidade (dias de sorteio às drawTime, com 45 min de
// tolerância para a publicação, sem esconder por muito tempo um espelho atrasado). Serve para detectar mirror desatualizado:
// se o último concurso do mirror é anterior a essa data, o mirror está
// atrasado e o dado é marcado como desatualizado — nunca apresentado como novo.
// (Em feriado sem sorteio pode marcar como desatualizado por engano; o dado
// continua sendo exibido, só com o aviso — e se corrige no próximo sorteio.)
function expectedLatestDrawDate(rule: EngineLotteryRule, now: Date): Date | null {
  const days = rule.drawDays.map(d => DAY_MAP[d.toLowerCase()] ?? -1).filter(d => d >= 0);
  if (days.length === 0) return null;
  // "Hoje" em Brasília (UTC-3). Domingo pode ter horário próprio (11h).
  const brazilNow = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  const todayMin = brazilNow.getUTCHours() * 60 + brazilNow.getUTCMinutes();
  for (let back = 0; back <= 7; back++) {
    const cand = new Date(Date.UTC(brazilNow.getUTCFullYear(), brazilNow.getUTCMonth(), brazilNow.getUTCDate() - back));
    const weekday = cand.getUTCDay();
    if (!days.includes(weekday)) continue;
    const drawTime = weekday === 0 && rule.sundayDrawTime ? rule.sundayDrawTime : rule.drawTime;
    const [h, m] = drawTime.split(':').map(Number);
    const drawMinutes = h * 60 + m;
    // No dia do sorteio, só conta depois do horário + 45 min para permitir
    // a apuração, mas sem tratar um concurso anterior como atual por tempo excessivo.
    if (back === 0 && todayMin < drawMinutes + 45) continue;
    return cand;
  }
  return null;
}

// Extras da etapa 2 do prêmio, nos nomes de cada fonte (conferidos no JSON
// bruto do superfacil em 2026-12-09: segundo_sorteio.dezenas, time_do_coracao,
// mes_da_sorte; na Caixa: listaDezenasSegundoSorteio e
// nomeTimeCoracaoMesSorte — mesmo campo para time/mês, a modalidade
// desambigua). Campo ausente/nulo na fonte → undefined, nunca inventado.
function drawExtras(
  lotteryId: string | undefined,
  raw: Record<string, unknown>,
): { dezenasSegundoSorteio?: string[]; trevosSorteados?: string[]; timeDoCoracao?: string; mesDaSorte?: string } {
  const segundo = raw.segundo_sorteio as { dezenas?: unknown } | null | undefined;
  const segundoDezenas =
    (Array.isArray(raw.dezenasSegundoSorteio) ? raw.dezenasSegundoSorteio : undefined) ??
    (Array.isArray(raw.listaDezenasSegundoSorteio) ? raw.listaDezenasSegundoSorteio : undefined) ??
    (Array.isArray(segundo?.dezenas) ? segundo.dezenas : undefined);
  const trevos =
    (Array.isArray(raw.trevosSorteados) ? raw.trevosSorteados : undefined) ??
    (Array.isArray(raw.listaDezenasTrevos) ? raw.listaDezenasTrevos : undefined) ??
    (Array.isArray(raw.listaTrevos) ? raw.listaTrevos : undefined) ??
    (Array.isArray(raw.trevos) ? raw.trevos : undefined) ??
    (Array.isArray(raw.dezenasTrevos) ? raw.dezenasTrevos : undefined);
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  return {
    dezenasSegundoSorteio:
      lotteryId !== "maismilionaria" && segundoDezenas && segundoDezenas.length > 0
        ? segundoDezenas.map(n => String(n).padStart(2, '0'))
        : undefined,
    trevosSorteados:
      lotteryId === "maismilionaria" && (trevos ?? segundoDezenas)?.length
        ? (trevos ?? segundoDezenas)!.map(n => String(n).padStart(1, '0'))
        : undefined,
    timeDoCoracao:
      text(raw.timeDoCoracao) ??
      text(raw.time_do_coracao) ??
      (lotteryId === 'timemania' ? text(raw.nomeTimeCoracaoMesSorte) : undefined),
    mesDaSorte:
      text(raw.mesDaSorte) ??
      text(raw.mes_da_sorte) ??
      (lotteryId === 'diadesorte' ? text(raw.nomeTimeCoracaoMesSorte) : undefined),
  };
}

export function adaptSuperfacil(
  raw: Record<string, unknown>,
  lotteryId?: string,
): Record<string, unknown> | null {
  const rule = lotteryId ? LOTTERIES.find(l => l.id === lotteryId) : undefined;
  const concurso = Number(raw.concurso);
  const dezenas = raw.dezenas as number[] | undefined;
  const data = typeof raw.data === 'string' ? raw.data : '';
  if (!concurso || !Array.isArray(dezenas) || dezenas.length === 0 || !data) return null;
  const proximo = raw.proximo_concurso as { concurso?: number; data?: string } | undefined;
  return {
    numero: concurso,
    dezenas: dezenas.map(n => String(n).padStart(2, '0')),
    dezenasOrdemSorteio: Array.isArray(raw.ordem_sorteio)
      ? (raw.ordem_sorteio as number[]).map(n => String(n).padStart(2, '0'))
      : undefined,
    ...drawExtras(lotteryId, raw),
    dataApuracao: toBRDate(data) ?? data,
    acumulado: raw.acumulou ?? false,
    valorArrecadado: raw.arrecadacao ?? 0,
    valorEstimadoProximoConcurso: raw.estimativa_proximo ?? 0,
    // Reserva acumulada para o concurso especial anual (Mega da Virada etc.):
    // a Caixa expõe como valorAcumuladoConcursoEspecial e o app oficial mostra
    // esse valor crescendo durante o ano. Mapeia qualquer nome que a fonte use;
    // ausente → undefined, nunca inventado.
    valorAcumuladoConcursoEspecial:
      raw.valorAcumuladoConcursoEspecial ?? raw.acumulado_especial ??
      raw.valor_acumulado_concurso_especial ?? raw.reserva_especial ?? undefined,
    numeroConcursoProximo: proximo?.concurso ?? concurso + 1,
    // Alguns mirrors entregam o último resultado sem o objeto
    // proximo_concurso. Nessa situação, calcula-se somente a data pelo
    // calendário da modalidade; o número continua concurso + 1.
    dataProximoConcurso: proximo?.data
      ? (toBRDate(proximo.data) ?? undefined)
      : (rule && parseDrawDate(data) ? nextDrawDateStr(rule, parseDrawDate(data)!) ?? undefined : undefined),
    listaRateioPremio: Array.isArray(raw.rateio) ? raw.rateio : undefined,
  };
}

export function adaptArrayDraw(raw: unknown, rule?: EngineLotteryRule): Record<string, unknown> | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  // O Heroku nem sempre devolve o histórico ordenado: o elemento [0] já foi
  // visto desatualizado (concurso anterior ao mais recente). Ordena por
  // concurso desc e usa o maior — nunca assume que [0] é o mais recente.
  const sorted = [...raw].sort((a, b) => {
    const ca = Number((a as Record<string, unknown>).concurso ?? 0);
    const cb = Number((b as Record<string, unknown>).concurso ?? 0);
    return cb - ca;
  });
  const el = sorted[0] as Record<string, unknown>;
  const concurso = Number(el.concurso);
  const dezenas = el.dezenas as string[] | undefined;
  const data = typeof el.data === 'string' ? el.data : '';
  if (!concurso || !Array.isArray(dezenas) || dezenas.length === 0 || !data) return null;
  const drawDate = parseDrawDate(data);
  return {
    numero: concurso,
    dezenas,
    dezenasOrdemSorteio: el.dezenasOrdemSorteio,
    // Extras da etapa 2 quando este mirror os traz (hoje o Heroku não traz
    // rateio nem 2º sorteio/time/mês — ficam undefined, sem inventar).
    ...drawExtras(rule?.id, el),
    dataApuracao: data,
    // Campos que este mirror traz e eram descartados (conferidos no payload
    // bruto em 2026-12-11): estimativa do próximo concurso, acumulado e a
    // RESERVA do concurso especial anual (valorAcumuladoConcursoEspecial —
    // ex.: Mega-Sena 3097 trazia R$ 179.538.429,28 para a Mega da Virada,
    // o mesmo valor que o app oficial Loterias Caixa exibe).
    acumulado: el.acumulou ?? false,
    valorArrecadado: el.valorArrecadado ?? 0,
    valorEstimadoProximoConcurso: el.valorEstimadoProximoConcurso ?? 0,
    valorAcumuladoProximoConcurso: el.valorAcumuladoProximoConcurso ?? undefined,
    valorAcumuladoConcursoEspecial: el.valorAcumuladoConcursoEspecial ?? undefined,
    concursoEspecial: el.concursoEspecial ?? undefined,
    numeroConcursoProximo: Number(el.proximoConcurso) || concurso + 1,
    dataProximoConcurso:
      (typeof el.dataProximoConcurso === 'string' && el.dataProximoConcurso) ||
      (rule && drawDate ? nextDrawDateStr(rule, drawDate) ?? undefined : undefined),
  };
}

/** Adapta a página secundária do Rio de Prêmios para Super Sete.
 *  A origem é identificada como terceiro, e o fetchLatestDraw só aceita
 *  resultado fresco se a data corresponder ao calendário oficial.
 */
export function adaptRioDePremiosSuperSete(html: string): Record<string, unknown> | null {
  if (!html || html.length < 1000) return null;
  const text = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
  const match = /Super Sete\s+Concurso\s+(\d+)\s*[·-]\s*(\d{2}\/\d{2}\/\d{4})\s+Acumulou!?\s+(\d)\s+(\d)\s+(\d)\s+(\d)\s+(\d)\s+(\d)\s+(\d)/i.exec(text);
  if (!match) return null;
  const contest = Number(match[1]);
  const numbers = match.slice(3, 10).map(Number);
  if (!Number.isInteger(contest) || contest <= 0 || numbers.length !== 7 ||
      numbers.some((number) => !Number.isInteger(number) || number < 0 || number > 9)) return null;

  const nextMatch = /Próximo concurso\s*:?\s*Concurso\s+(\d+)/i.exec(text);
  const prizeMatch = /Próximo concurso[\s\S]{0,260}?prêmio estimado(?: em)?\s+R\$\s*([\d.,]+)\s*(milhões?|mil)?/i.exec(text);
  let estimatedPrize: number | undefined;
  if (prizeMatch) {
    const amount = Number(prizeMatch[1].replace(/\./g, "").replace(",", "."));
    const unit = (prizeMatch[2] ?? "").toLowerCase();
    if (Number.isFinite(amount) && amount > 0) {
      estimatedPrize = amount * (unit.startsWith("milh") ? 1_000_000 : unit === "mil" ? 1_000 : 1);
    }
  }
  return {
    numero: contest,
    dezenas: numbers.map(String),
    dataApuracao: match[2],
    acumulado: true,
    ...(estimatedPrize ? { valorEstimadoProximoConcurso: estimatedPrize } : {}),
    numeroConcursoProximo: nextMatch && Number(nextMatch[1]) > contest ? Number(nextMatch[1]) : contest + 1,
  };
}

/** Adapta o objeto JSON do endpoint Heroku /{loteria}/latest. */
export function adaptHerokuLatest(raw: unknown, rule?: EngineLotteryRule): Record<string, unknown> | null {
  return adaptArrayDraw([raw], rule);
}

/** Adapta a página de resultados da Quina para o formato comum da CAIXA.
 *  É uma fonte secundária: o campo source identifica a origem e o controle
 *  stale do fetchLatestDraw continua obrigatório antes de exibir como atual.
 */
export function adaptAcheConcursosQuina(html: string): Record<string, unknown> | null {
  if (!html || html.length < 1000) return null;
  const text = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
  const match = /Resultado da Quina de hoje,?\s*concurso\s+(\d+)\s*\((\d{2}\/\d{2}\/\d{4})\)\s*:\s*(\d{1,2})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})/i.exec(text);
  if (!match) return null;
  const concurso = Number(match[1]);
  const dezenas = match.slice(3, 8).map(Number);
  if (!Number.isInteger(concurso) || concurso <= 0 || new Set(dezenas).size !== 5 || dezenas.some(n => !Number.isInteger(n) || n < 1 || n > 80)) return null;

  const drawDate = parseDrawDate(match[2]);
  if (!drawDate) return null;
  const upcoming = /Próximo concurso\s+(\d+)[\s\S]{0,180}?(\d{2})\/(\d{2})(?:\/(\d{4}))?[\s\S]{0,180}?Prêmio estimado\s+R\$\s*([\d.,]+)\s*(milhões?|mil)?/i.exec(text);
  let nextContest = concurso + 1;
  let nextDate: string | undefined;
  let estimatedPrize: number | undefined;
  if (upcoming) {
    nextContest = Number(upcoming[1]);
    const day = Number(upcoming[2]);
    const month = Number(upcoming[3]);
    const year = Number(upcoming[4] ?? (month < drawDate.getUTCMonth() + 1 ? drawDate.getUTCFullYear() + 1 : drawDate.getUTCFullYear()));
    const candidate = new Date(Date.UTC(year, month - 1, day));
    if (candidate.getUTCDate() === day && candidate.getUTCMonth() === month - 1) {
      nextDate = String(day).padStart(2, '0') + '/' + String(month).padStart(2, '0') + '/' + year;
    }
    const amount = Number(upcoming[5].replace(/\./g, '').replace(',', '.'));
    const unit = (upcoming[6] ?? '').toLowerCase();
    estimatedPrize = amount * (unit.startsWith('milh') ? 1_000_000 : unit === 'mil' ? 1_000 : 1);
  }
  const rule = LOTTERIES.find(l => l.id === 'quina');
  if (!nextDate && rule) nextDate = nextDrawDateStr(rule, drawDate) ?? undefined;
  const nearbyText = text.slice(match.index, match.index + 500);
  return {
    numero: concurso,
    dezenas: dezenas.map(n => String(n).padStart(2, '0')),
    dataApuracao: match[2],
    acumulado: /acumulou|ninguém acertou a faixa principal/i.test(nearbyText),
    valorEstimadoProximoConcurso: estimatedPrize,
    numeroConcursoProximo: Number.isFinite(nextContest) && nextContest > concurso ? nextContest : concurso + 1,
    dataProximoConcurso: nextDate,
  };
}

/** Fallback de notícia UOL para Quina quando os espelhos JSON e a página Ache Concursos falham. */
export function adaptUolQuina(html: string, expectedDate: Date, expectedContest: number): Record<string, unknown> | null {
  if (!html || html.length < 1000) return null;
  const text = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
  const contestMatch = /A Caixa realizou hoje o sorteio do concurso\s+(\d+)\s+da Quina/i.exec(text)
    ?? /A Caixa sorteou o concurso\s+(\d+)\s+da Quina/i.exec(text);
  if (!contestMatch || Number(contestMatch[1]) !== expectedContest) return null;
  const numbersMatch = /Os números sorteados foram\s+(\d{1,2})\s*[-,]\s*(\d{1,2})\s*[-,]\s*(\d{1,2})\s*[-,]\s*(\d{1,2})\s*[-,]\s*(\d{1,2})/i.exec(text)
    ?? /As dezenas foram\s+(\d{1,2})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})\s*e\s*(\d{1,2})/i.exec(text);
  if (!numbersMatch) return null;
  const dezenas = numbersMatch.slice(1, 6).map(Number);
  if (new Set(dezenas).size !== 5 || dezenas.some(n => !Number.isInteger(n) || n < 1 || n > 80)) return null;
  const prizeMatch = /prêmio\s+(?:sobe\s+para|vai\s+a|chega\s+a)\s+R\$\s*([\d.,]+)\s*(milhões?|mil)/i.exec(text);
  const amount = prizeMatch ? Number(prizeMatch[1].replace(/\./g, '').replace(',', '.')) : 0;
  const unit = (prizeMatch?.[2] ?? '').toLowerCase();
  const estimatedPrize = amount * (unit.startsWith('milh') ? 1_000_000 : unit === 'mil' ? 1_000 : 1);
  const day = String(expectedDate.getUTCDate()).padStart(2, '0');
  const month = String(expectedDate.getUTCMonth() + 1).padStart(2, '0');
  const year = expectedDate.getUTCFullYear();
  const rule = LOTTERIES.find(l => l.id === 'quina');
  return {
    numero: expectedContest,
    dezenas: dezenas.map(n => String(n).padStart(2, '0')),
    dataApuracao: day + '/' + month + '/' + year,
    acumulado: /acumula|ninguém acertou|nenhuma aposta/i.test(text.slice(0, 1200)),
    ...(estimatedPrize > 0 ? { valorEstimadoProximoConcurso: estimatedPrize } : {}),
    numeroConcursoProximo: expectedContest + 1,
    dataProximoConcurso: rule ? nextDrawDateStr(rule, expectedDate) ?? undefined : undefined,
  };
}

function buildUolQuinaUrl(contest: number, date: Date): string {
  const months = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const day = date.getUTCDate();
  const month = date.getUTCMonth() + 1;
  const year = date.getUTCFullYear();
  const monthName = months[month - 1];
  return 'https://noticias.uol.com.br/ultimas-noticias/redacao/' +
    year + '/' + String(month).padStart(2, '0') + '/' + String(day).padStart(2, '0') +
    '/quina-concurso-' + contest + '-sorteio-' + day + '-de-' + monthName + '.ghtm';
}

// Reserva do concurso especial: nem toda fonte expõe
// valorAcumuladoConcursoEspecial (o superfacil, fonte principal, não traz;
// o mirror loteriascaixa/Heroku traz, direto dos dados da Caixa). Quando o
// dado principal vem sem a reserva, busca SÓ esse campo no mirror, com cache
// próprio — sem trocar a fonte do resultado. Falha → sem reserva (honesto).
const specialReserveCache: Record<string, { value: number | null; fetchedAt: number }> = {};
const SPECIAL_RESERVE_TTL = 10 * 60 * 1000;

async function fetchSpecialReserve(lotteryId: string): Promise<number | null> {
  const cached = specialReserveCache[lotteryId];
  if (cached && Date.now() - cached.fetchedAt < SPECIAL_RESERVE_TTL) return cached.value;
  let value: number | null = null;
  try {
    const resp = await fetch(`https://loteriascaixa-api.herokuapp.com/api/${lotteryId}/latest`, {
      headers: CAIXA_HEADERS,
      signal: AbortSignal.timeout(10000),
    });
    if (resp.ok) {
      const raw = await resp.json() as Record<string, unknown>;
      const n = Number(raw?.valorAcumuladoConcursoEspecial);
      value = Number.isFinite(n) && n > 0 ? n : null;
    }
  } catch { /* sem reserva — card mostra "a definir" */ }
  specialReserveCache[lotteryId] = { value, fetchedAt: Date.now() };
  return value;
}

// Compartilha a mesma busca quando várias rotas pedem o mesmo concurso ao mesmo tempo.
// A chave separa leitura normal de atualização forçada para preservar o bypass do cache.
const latestInFlight = new Map<string, Promise<LatestDraw | null>>();

export async function fetchLatestDraw(
  lotteryId: string,
  opts?: { bypassCache?: boolean },
): Promise<LatestDraw | null> {
  const cached = latestCache[lotteryId];
  if (!opts?.bypassCache && cached && Date.now() - cached.fetchedAt < LATEST_TTL) {
    return cached.data;
  }

  const flightKey = `${lotteryId}:${opts?.bypassCache ? "refresh" : "normal"}`;
  const pending = latestInFlight.get(flightKey);
  if (pending) return pending;

  const request = fetchLatestDrawInternal(lotteryId, opts);
  latestInFlight.set(flightKey, request);
  try {
    return await request;
  } finally {
    if (latestInFlight.get(flightKey) === request) latestInFlight.delete(flightKey);
  }
}

async function fetchLatestDrawInternal(
  lotteryId: string,
  opts?: { bypassCache?: boolean },
): Promise<LatestDraw | null> {
  // Devolve do cache se ainda válido (evita hammer na API da Caixa).
  // Durante a janela de sorteio o chamador pode pedir bypassCache para
  // buscar o resultado na hora em que a Caixa publicar (o cache de 2 min
  // atrasaria a detecção do concurso novo).
  const cached = latestCache[lotteryId];
  if (!opts?.bypassCache && cached && Date.now() - cached.fetchedAt < LATEST_TTL) {
    return cached.data;
  }

  // Tenta cada fallback em ordem de prioridade, adaptando o formato de cada mirror
  let data: Record<string, unknown> | null = null;
  let source = "";
  let staleCandidate: { data: Record<string, unknown>; source: string; drawDate: number } | null = null;
  const rule = LOTTERIES.find(l => l.id === lotteryId);
  for (const fb of CAIXA_FALLBACKS) {
    if (fb.onlyFor && !fb.onlyFor.includes(lotteryId)) continue;
    const sourceId = lotteryId === "maismilionaria" ? "maismilionaria" : lotteryId;
    const url = fb.exactUrl ? fb.baseUrl : fb.path ? `${fb.baseUrl}${fb.path(sourceId)}` : `${fb.baseUrl}/${sourceId}`;
    const raw = fb.format === 'acheconcursos' || fb.format === 'riodepremios'
      ? await tryFetchText(url, fb.timeout)
      : await tryFetchCaixa(url, fb.timeout);
    if (!raw) {
      console.warn(`[Caixa] ${fb.name} → falhou, tentando próximo...`);
      continue;
    }
    if (fb.format === 'acheconcursos') {
      data = adaptAcheConcursosQuina(raw as string);
    } else if (fb.format === 'riodepremios') {
      data = adaptRioDePremiosSuperSete(raw as string);
    } else if (fb.format === 'heroku') {
      data = adaptHerokuLatest(raw, rule);
    } else if (fb.format === 'superfacil') {
      data = adaptSuperfacil(raw as Record<string, unknown>, lotteryId);
    } else if (fb.format === 'array') {
      data = adaptArrayDraw(raw, rule);
    } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      // Caixa/mirrors no formato Caixa: normaliza os extras da etapa 2
      // (listaDezenasSegundoSorteio, nomeTimeCoracaoMesSorte) para os
      // campos únicos dezenasSegundoSorteio/timeDoCoracao/mesDaSorte.
      const rawObj = raw as Record<string, unknown>;
      data = { ...rawObj, ...drawExtras(lotteryId, rawObj) };
    } else {
      data = null;
    }
    if (data) {
      source = fb.name;
      const candidateDate = typeof data.dataApuracao === "string" ? parseDrawDate(data.dataApuracao) : null;
      const expectedDate = rule ? expectedLatestDrawDate(rule, new Date()) : null;
      const candidateIsStale = source !== "caixa-principal" && Boolean(
        rule && candidateDate && expectedDate && candidateDate.getTime() < expectedDate.getTime(),
      );
      if (candidateIsStale && candidateDate) {
        console.warn(`[Caixa] ${fb.name} → resultado atrasado para ${lotteryId} (${data.dataApuracao}); tentando próxima fonte...`);
        if (!staleCandidate || candidateDate.getTime() > staleCandidate.drawDate) {
          staleCandidate = { data, source, drawDate: candidateDate.getTime() };
        }
        data = null;
        source = "";
        continue;
      }
      console.info(`[Caixa] ${fb.name} → OK para ${lotteryId}`);
      break;
    }
    console.warn(`[Caixa] ${fb.name} → resposta inválida, tentando próximo...`);
  }

  // Último fallback para Quina: o UOL publica uma matéria identificável pelo
  // número esperado do concurso e pela data oficial do calendário.
  if (!data && staleCandidate && lotteryId === 'quina' && rule) {
    const expected = expectedLatestDrawDate(rule, new Date());
    const previousContest = Number(staleCandidate.data.numero ?? staleCandidate.data.contestNumber ?? 0);
    if (expected && previousContest > 0) {
      const targetContest = previousContest + 1;
      const url = buildUolQuinaUrl(targetContest, expected);
      const html = await tryFetchText(url, 2500);
      const parsed = html ? adaptUolQuina(html, expected, targetContest) : null;
      if (parsed) {
        data = parsed;
        source = 'uol-quina';
        console.info(`[Caixa] uol-quina → OK para quina (concurso ${targetContest})`);
      }
    }
  }

  // Se nenhuma fonte trouxe concurso atual, preserva a fonte com o dado
  // mais recente, mas mantém stale=true para o frontend nunca tratá-lo como atual.
  if (!data && staleCandidate) {
    data = staleCandidate.data;
    source = staleCandidate.source;
  }

  if (data) {
    // Merge com dados estáticos apenas para o prêmio estimado, quando o
    // mirror não informa. Concurso/data do próximo sorteio NUNCA vêm de
    // dado estático (junho/2026): o próximo concurso é sempre numero + 1 e
    // a data é calculada pelo calendário da modalidade (ou informada pela API).
    const staticFb = STATIC_DRAW_FALLBACKS[lotteryId];
    const numero = Number(data.numero ?? data.contestNumber ?? 0);
    if (!data.valorEstimadoProximoConcurso || Number(data.valorEstimadoProximoConcurso) === 0) {
      if (staticFb) data.valorEstimadoProximoConcurso = staticFb.valorEstimadoProximoConcurso;
    }
    if (!data.numeroConcursoProximo && numero > 0) {
      data.numeroConcursoProximo = numero + 1;
    }
    // Dado fresco da API (4.2): marca a origem para o frontend não confundir
    // com fallback.
    let stale = false;
    // Espelho desatualizado: a fonte oficial (caixa-principal) é autoridade
    // por definição; mirrors são conferidos contra o calendário — se o
    // último concurso deles é anterior ao sorteio mais recente esperado,
    // o dado é marcado como desatualizado (nunca apresentado como novo).
    if (source !== 'caixa-principal' && rule && typeof data.dataApuracao === 'string') {
      const drawDate = parseDrawDate(data.dataApuracao);
      const expected = expectedLatestDrawDate(rule, new Date());
      if (drawDate && expected && drawDate.getTime() < expected.getTime()) {
        stale = true;
        console.warn(`[Caixa] ${source} → desatualizado para ${lotteryId}: último concurso ${data.dataApuracao}, esperado ${expected.toISOString().slice(0, 10)}`);
      }
    }
    if (!Number(data.valorAcumuladoConcursoEspecial)) {
      const reserve = await fetchSpecialReserve(lotteryId);
      if (reserve) data.valorAcumuladoConcursoEspecial = reserve;
    }
    const fresh: LatestDraw = { ...data, stale, source };
    latestCache[lotteryId] = { data: fresh, fetchedAt: Date.now() };
    return fresh;
  }

  // Retorna cache expirado se disponível (fallback gracioso) — marcado como
  // desatualizado (4.2) para o frontend avisar o usuário.
  if (cached?.data) return { ...cached.data, stale: true, source: "cache-expirado" };

  // Último recurso: dados estáticos de junho/2026 — marcados como
  // desatualizados (4.2). Nunca apresentar como resultado atual.
  const staticFb = STATIC_DRAW_FALLBACKS[lotteryId];
  if (!staticFb) return null;
  return {
    ...staticFb,
    stale: true,
    source: "static-fallback",
    fallbackDate: staticFb.dataApuracao,
  };
}

async function fetchDraw(lotteryId: string, contestNumber: number): Promise<number[] | null> {
  const rule = LOTTERIES.find(l => l.id === lotteryId);
  for (const fb of CAIXA_FALLBACKS) {
    // superfacil só serve o último concurso (/{id}/ultimo/) — não há rota
    // por concurso (/{id}/{concurso} dá 301 → {"erro": "rota não encontrada"}).
    // Pular aqui evita a requisição inútil; o último concurso já vem de
    // fetchLatestDraw. Verificado ao vivo em 2026-12-08.
    if (fb.format === 'superfacil') continue;
    try {
      const sourceId = lotteryId === "maismilionaria" ? "maismilionaria" : lotteryId;
      const resp = await fetch(`${fb.baseUrl}/${sourceId}/${contestNumber}`, {
        headers: CAIXA_HEADERS,
        signal: AbortSignal.timeout(fb.timeout),
      });
      if (!resp.ok) continue;
      const data = await resp.json() as unknown;
      // Heroku devolve array no /{id} e objeto no /{id}/{concurso} — adapta
      // nos dois casos (o array é ordenado por concurso desc em adaptArrayDraw).
      let adapted: Record<string, unknown> | null = null;
      if (Array.isArray(data)) {
        adapted = adaptArrayDraw(data, rule);
      } else if (data && typeof data === 'object') {
        adapted = data as Record<string, unknown>;
      }
      if (!adapted) continue;
      // Guarda: o mirror pode devolver outro concurso — só aceita o pedido.
      const got = Number(adapted.numero ?? adapted.contestNumber ?? 0);
      if (got !== 0 && got !== contestNumber) continue;
      const nums = (adapted.dezenas as string[] | undefined)?.map(Number)
        || (adapted.listaDezenas as string[] | undefined)?.map(Number) || [];
      if (nums.length > 0) return nums;
    } catch { /* tenta próximo */ }
  }
  return null;
}

/**
 * Busca as dezenas de um concurso específico (catch-up do aprendizado
 * autônomo: concurso exato, nunca inferido pela posição no histórico).
 */
export async function fetchDrawByContest(
  lotteryId: string,
  contestNumber: number,
): Promise<number[] | null> {
  return fetchDraw(lotteryId, contestNumber);
}

export async function fetchHistoricalDraws(lotteryId: string, count: number = 30): Promise<number[][]> {
  const cached = cache[lotteryId];
  // Consulta primeiro o último concurso: se saiu resultado novo, invalida o
  // histórico antigo mesmo dentro do TTL. Isso mantém a análise sincronizada
  // com a publicação da fonte, sem esperar 30 minutos.
  const latest = await fetchLatestDraw(lotteryId);
  if (!latest) return cached?.draws.slice(0, count) || [];
  const latestContest = latest.numero || latest.contestNumber || 0;

  // Cache só é válido se contém o concurso mais recente confirmado pela fonte.
  if (
    cached &&
    cached.latestContest === latestContest &&
    Date.now() - cached.fetchedAt < CACHE_TTL &&
    cached.draws.length >= count
  ) {
    return cached.draws.slice(0, count);
  }
  const latestNums = latest.dezenas?.map(Number) || latest.listaDezenas?.map(Number) || [];
  const draws: number[][] = latestNums.length > 0 ? [latestNums] : [];

  // Busca os últimos `count - 1` sorteios anteriores em lotes de 5
  const targets: number[] = [];
  for (let i = 1; i < count && latestContest - i > 0; i++) {
    targets.push(latestContest - i);
  }

  for (let i = 0; i < targets.length; i += 5) {
    const batch = targets.slice(i, i + 5);
    const results = await Promise.allSettled(batch.map(n => fetchDraw(lotteryId, n)));
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value) draws.push(r.value);
    }
    if (draws.length >= count) break;
  }

  cache[lotteryId] = { draws, latestContest, fetchedAt: Date.now(), cachedCount: draws.length };
  return draws.slice(0, count);
}

/**
 * Histórico independente dos trevos da +Milionária. Não mistura trevos com
 * as 6 dezenas da matriz principal. Usa o espelho que entrega concursos em
 * array; quando a fonte não fornece o histórico, devolve apenas os registros
 * realmente disponíveis (sem preencher concursos ausentes).
 */
let trevoHistoryCache: { data: Array<{ contestNumber: number; trevos: number[] }>; fetchedAt: number } | null = null;

export async function fetchHistoricalTrevos(count = 30): Promise<Array<{ contestNumber: number; trevos: number[] }>> {
  if (trevoHistoryCache && Date.now() - trevoHistoryCache.fetchedAt < 5 * 60 * 1000) {
    return trevoHistoryCache.data.slice(0, Math.max(1, Math.min(100, Math.floor(count))));
  }
  const byContest = new Map<number, number[]>();
  const validTrevos = (values: unknown): number[] | null => {
    if (!Array.isArray(values)) return null;
    const nums = [...new Set(values.map(Number))].sort((a, b) => a - b);
    return nums.length === 2 && nums.every(n => Number.isInteger(n) && n >= 1 && n <= 6) ? nums : null;
  };

  const latest = await fetchLatestDraw("maismilionaria");
  if (latest) {
    const contest = Number(latest.numero ?? latest.contestNumber ?? 0);
    const trevos = validTrevos(latest.trevosSorteados);
    if (contest > 0 && trevos) byContest.set(contest, trevos);
  }

  const historySource = CAIXA_FALLBACKS.find(fb => fb.format === "array");
  if (historySource) {
    const raw = await tryFetchCaixa(`${historySource.baseUrl}/maismilionaria`, historySource.timeout);
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (!item || typeof item !== "object") continue;
        const record = item as Record<string, unknown>;
        const contest = Number(record.numero ?? record.concurso ?? record.contestNumber ?? 0);
        const normalized = drawExtras("maismilionaria", record).trevosSorteados;
        const trevos = validTrevos(normalized);
        if (contest > 0 && trevos) byContest.set(contest, trevos);
      }
    }
  }

  const result = [...byContest.entries()]
    .sort((a, b) => b[0] - a[0])
    .slice(0, 100)
    .map(([contestNumber, trevos]) => ({ contestNumber, trevos }));
  trevoHistoryCache = { data: result, fetchedAt: Date.now() };
  return result.slice(0, Math.max(1, Math.min(100, Math.floor(count))));
}

/**
 * Frequências por dezena — delega para o motor (@workspace/lottery-engine,
 * Fase 4) e mapeia para o formato legado que as rotas já devolvem.
 * Classificação quente/morna/fria e atraso são as mesmas de antes
 * (quente = top 33% por frequência recente ponderada; fria = top 33% por
 * atraso); o motor acrescenta desvio normalizado (z), usado pelo mapa de
 * calor — ver analyzeDraws() para a análise completa.
 */
export function computeFrequencies(totalNumbers: number, draws: number[][], startNumber = 1): NumberFrequency[] {
  const rule = LOTTERIES.find(l => l.totalNumbers === totalNumbers && l.startNumber === startNumber)
    ?? {
        id: "custom", displayName: "Custom", emoji: "", minNumbers: 6, maxNumbers: 6,
        totalNumbers, startNumber, drawCount: Math.max(1, Math.round(totalNumbers / 10)),
        drawDays: [], drawTime: "20:50", isActive: false, gridCols: 10, minHits: 1,
      };
  const analysis = analyzeDraws(rule, draws);
  const totalDraws = Math.max(analysis.drawsAnalyzed, 1);
  const recentTotal = Math.max(Math.min(10, analysis.drawsAnalyzed), 1);
  return analysis.frequencies
    .map(f => ({
      number: f.number,
      frequency: f.count,
      recentFrequency: f.recentCount,
      delay: f.delay,
      percentage: Math.round((f.count / totalDraws) * 100),
      recentPercentage: Math.round((f.recentCount / recentTotal) * 100),
      temperature: f.temperature,
      rank: f.rank,
      isHot: f.temperature === "hot",
      isCold: f.temperature === "cold",
    }))
    .sort((a, b) => b.frequency - a.frequency); // Retorna ordenado por frequência (maior → menor)
}

function pickRandom(arr: number[], n: number): number[] {
  return [...arr].sort(() => Math.random() - 0.5).slice(0, Math.min(n, arr.length));
}

// LEGADO: mantido para o chat e a rota de predição, que já o usam.
// Jogos novos do motor usam analyzeDraws().suggestedGames (Fase 4).
export function generateSmartNumbers(frequencies: NumberFrequency[], count: number, strategy: string, totalNumbers: number): number[] {
  const sorted = [...frequencies].sort((a, b) => b.frequency - a.frequency);
  const all = sorted.map(f => f.number);

  if (strategy === 'hot') {
    const hot = sorted.filter(f => f.temperature === 'hot').map(f => f.number);
    const pool = hot.length >= count ? hot : all;
    return pickRandom(pool, count).sort((a, b) => a - b);
  }

  if (strategy === 'cold') {
    const cold = sorted.filter(f => f.temperature === 'cold').map(f => f.number);
    const pool = cold.length >= count ? cold : [...all].reverse();
    return pickRandom(pool, count).sort((a, b) => a - b);
  }

  if (strategy === 'mixed') {
    const hot  = sorted.filter(f => f.temperature === 'hot').map(f => f.number);
    const warm = sorted.filter(f => f.temperature === 'warm').map(f => f.number);
    const cold = sorted.filter(f => f.temperature === 'cold').map(f => f.number);
    const hotN  = Math.round(count * 0.40);
    const warmN = Math.round(count * 0.30);
    const coldN = count - hotN - warmN;
    const selected = [
      ...pickRandom(hot,  hotN),
      ...pickRandom(warm, warmN),
      ...pickRandom(cold, coldN),
    ];
    const remaining = all.filter(n => !selected.includes(n));
    while (selected.length < count && remaining.length > 0) {
      selected.push(remaining.splice(Math.floor(Math.random() * remaining.length), 1)[0]);
    }
    return selected.sort((a, b) => a - b);
  }

  if (strategy === 'ai') {
    const targetSum  = Math.round((totalNumbers + 1) * count / 2);
    const tolerance  = Math.round(targetSum * 0.22);
    const rangeSize  = Math.ceil(totalNumbers / 4); // quadrantes para balancear distribuição
    let best: number[] = [];
    let bestScore = -Infinity;

    // Pré-computa mapa de frequência para acesso rápido
    const freqMap = new Map<number, number>(frequencies.map(f => [f.number, f.frequency]));
    const maxFreq = Math.max(...frequencies.map(f => f.frequency), 1);

    // Peso combinado: frequência + bônus por atraso (números ausentes há mais tempo)
    const weights = frequencies.map(f => {
      const freq  = f.frequency + 1;
      // atraso simulado: números frios têm leve bônus para diversificar
      const delay = f.temperature === 'cold' ? 1.3 : f.temperature === 'warm' ? 1.1 : 1.0;
      return freq * delay;
    });
    const totalW = weights.reduce((a, b) => a + b, 0);

    for (let attempt = 0; attempt < 500; attempt++) {
      const candidate: number[] = [];
      const used = new Set<number>();

      while (candidate.length < count) {
        let r = Math.random() * totalW;
        let picked = false;
        for (let i = 0; i < frequencies.length; i++) {
          r -= weights[i];
          if (r <= 0 && !used.has(frequencies[i].number)) {
            candidate.push(frequencies[i].number);
            used.add(frequencies[i].number);
            picked = true;
            break;
          }
        }
        if (!picked) {
          const rem = all.filter(n => !used.has(n));
          if (rem.length > 0) { const n = rem[Math.floor(Math.random() * rem.length)]; candidate.push(n); used.add(n); }
          else break;
        }
      }
      if (candidate.length < count) continue;

      const sorted2     = [...candidate].sort((a, b) => a - b);
      const sum         = sorted2.reduce((a, b) => a + b, 0);
      const evens       = sorted2.filter(n => n % 2 === 0).length;
      const odds        = count - evens;
      const consecutive = sorted2.reduce((c, n, i) => i > 0 && n === sorted2[i - 1] + 1 ? c + 1 : c, 0);

      // Balanceamento por quadrante (distribuição geográfica dos números)
      const quadrants = [0, 0, 0, 0];
      sorted2.forEach(n => { quadrants[Math.min(3, Math.floor((n - 1) / rangeSize))]++; });
      const quadBalance = 1 - (Math.max(...quadrants) - Math.min(...quadrants)) / Math.max(count, 1);

      // Score composto
      const sumScore  = 1 - Math.min(Math.abs(sum - targetSum) / (tolerance || 1), 1);
      const parScore  = 1 - Math.abs(evens - odds) / count;
      const consScore = consecutive === 0 ? 0.9 : consecutive <= 2 ? 1.0 : consecutive <= 3 ? 0.7 : 0.4;
      const freqScore = sorted2.reduce((a, n) => a + (freqMap.get(n) || 0), 0) / count / maxFreq;

      const score = sumScore * 0.30 + parScore * 0.20 + consScore * 0.15 + freqScore * 0.20 + quadBalance * 0.15;
      if (score > bestScore) { bestScore = score; best = [...sorted2]; }
    }

    return (best.length === count ? best : pickRandom(all, count)).sort((a, b) => a - b);
  }

  return pickRandom(all, count).sort((a, b) => a - b);
}
