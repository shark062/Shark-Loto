const CAIXA_API = 'https://servicebus2.caixa.gov.br/portaldeloterias/api';

// Lista de fallbacks em ordem de prioridade
// 1 - API principal da Caixa
// 2 - Mirror loteriasapi (Vercel)
// 3 - API alternativa loteria.go.dev
export const CAIXA_FALLBACKS: Array<{ name: string; baseUrl: string; timeout: number }> = [
  { name: 'caixa-principal',  baseUrl: 'https://servicebus2.caixa.gov.br/portaldeloterias/api', timeout: 10000 },
  { name: 'loteriasapi',      baseUrl: 'https://loteriasapi.vercel.app/api',                    timeout: 8000  },
  { name: 'loteria-alt',      baseUrl: 'https://loterias-api.vercel.app/api',                   timeout: 8000  },
];

const CAIXA_HEADERS = {
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  'Referer': 'https://loterias.caixa.gov.br/',
  'Origin': 'https://loterias.caixa.gov.br',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Cache-Control': 'no-cache',
};

export const LOTTERIES = [
  { id: 'megasena',   displayName: 'Mega-Sena',    emoji: '💎', minNumbers: 6,  maxNumbers: 15, totalNumbers: 60,  startNumber: 1, drawDays: ['Terça','Quinta','Sábado'],              drawTime: '20:00', isActive: true },
  { id: 'lotofacil',  displayName: 'Lotofácil',    emoji: '⭐', minNumbers: 15, maxNumbers: 20, totalNumbers: 25,  startNumber: 1, drawDays: ['Seg','Ter','Qua','Qui','Sex','Sáb'],    drawTime: '20:00', isActive: true },
  { id: 'quina',      displayName: 'Quina',        emoji: '🪙', minNumbers: 5,  maxNumbers: 15, totalNumbers: 80,  startNumber: 1, drawDays: ['Seg','Ter','Qua','Qui','Sex','Sáb'],    drawTime: '20:00', isActive: true },
  { id: 'lotomania',  displayName: 'Lotomania',    emoji: '♾️', minNumbers: 50, maxNumbers: 50, totalNumbers: 100, startNumber: 0, drawDays: ['Seg','Qua','Sex'],                      drawTime: '20:00', isActive: true },
  { id: 'duplasena',  displayName: 'Dupla Sena',   emoji: '👑', minNumbers: 6,  maxNumbers: 15, totalNumbers: 50,  startNumber: 1, drawDays: ['Ter','Qui','Sáb'],                      drawTime: '20:00', isActive: true },
  { id: 'timemania',  displayName: 'Timemania',    emoji: '⚽', minNumbers: 10, maxNumbers: 10, totalNumbers: 80,  startNumber: 1, drawDays: ['Ter','Qui','Sáb'],                      drawTime: '20:00', isActive: true },
  { id: 'diadesorte', displayName: 'Dia de Sorte', emoji: '🍀', minNumbers: 7,  maxNumbers: 15, totalNumbers: 31,  startNumber: 1, drawDays: ['Ter','Qui','Sáb'],                      drawTime: '20:00', isActive: true },
  { id: 'supersete',  displayName: 'Super Sete',   emoji: '7️⃣', minNumbers: 7,  maxNumbers: 7,  totalNumbers: 10,  startNumber: 0, drawDays: ['Ter','Qui','Sáb'],                      drawTime: '20:00', isActive: true },
];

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
// Fonte única de verdade: o MCP gateway (e qualquer outro consumidor) deve
// usar getLotteryRule(s) em vez de manter uma cópia das regras.
export interface LotteryRule {
  min: number;
  max: number;
  count: number;
  totalNumbers: number;
  startNumber: number;
}

export function getLotteryRule(lotteryId: string): LotteryRule | undefined {
  const l = LOTTERIES.find(x => x.id === lotteryId);
  if (!l) return undefined;
  return {
    min: l.startNumber,
    max: l.startNumber + l.totalNumbers - 1,
    count: l.minNumbers,
    totalNumbers: l.totalNumbers,
    startNumber: l.startNumber,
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

async function tryFetchCaixa(url: string, timeout = 10000): Promise<Record<string, unknown> | null> {
  try {
    const resp = await fetch(url, {
      headers: CAIXA_HEADERS,
      signal: AbortSignal.timeout(timeout),
    });
    if (resp.ok) return (await resp.json()) as Record<string, unknown>;
    console.error(`[Caixa] ${url} → HTTP ${resp.status}`);
  } catch (err) {
    console.error(`[Caixa] ${url} → ERRO: ${err instanceof Error ? err.message : String(err)}`);
  }
  return null;
}

export async function fetchLatestDraw(lotteryId: string): Promise<LatestDraw | null> {
  // Devolve do cache se ainda válido (evita hammer na API da Caixa)
  const cached = latestCache[lotteryId];
  if (cached && Date.now() - cached.fetchedAt < LATEST_TTL) {
    return cached.data;
  }

  // Tenta cada fallback em ordem de prioridade
  let data: Record<string, unknown> | null = null;
  let source = "";
  for (const fb of CAIXA_FALLBACKS) {
    data = await tryFetchCaixa(`${fb.baseUrl}/${lotteryId}`, fb.timeout);
    if (data) {
      source = fb.name;
      console.info(`[Caixa] ${fb.name} → OK para ${lotteryId}`);
      break;
    }
    console.warn(`[Caixa] ${fb.name} → falhou, tentando próximo...`);
  }

  if (data) {
    // Merge com dados estáticos quando a API retorna resposta incompleta
    // (ex: mirrors da Vercel retornam dataProximoConcurso mas não valorEstimadoProximoConcurso)
    const staticFb = STATIC_DRAW_FALLBACKS[lotteryId];
    if (staticFb) {
      if (!data.valorEstimadoProximoConcurso || Number(data.valorEstimadoProximoConcurso) === 0) {
        data.valorEstimadoProximoConcurso = staticFb.valorEstimadoProximoConcurso;
      }
      if (!data.numeroConcursoProximo) {
        data.numeroConcursoProximo = staticFb.numeroConcursoProximo;
      }
      if (!data.dataProximoConcurso) {
        data.dataProximoConcurso = staticFb.dataProximoConcurso;
      }
    }
    // Dado fresco da API (4.2): marca a origem para o frontend não confundir
    // com fallback.
    const fresh: LatestDraw = { ...data, stale: false, source };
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
  for (const fb of CAIXA_FALLBACKS) {
    try {
      const resp = await fetch(`${fb.baseUrl}/${lotteryId}/${contestNumber}`, {
        headers: CAIXA_HEADERS,
        signal: AbortSignal.timeout(fb.timeout),
      });
      if (!resp.ok) continue;
      const data = (await resp.json()) as { dezenas?: string[]; listaDezenas?: string[] };
      const nums = data.dezenas?.map(Number) || data.listaDezenas?.map(Number) || [];
      if (nums.length > 0) return nums;
    } catch { /* tenta próximo */ }
  }
  return null;
}

export async function fetchHistoricalDraws(lotteryId: string, count: number = 30): Promise<number[][]> {
  const cached = cache[lotteryId];

  // Cache válido apenas se tem sorteios suficientes E não expirou
  if (
    cached &&
    Date.now() - cached.fetchedAt < CACHE_TTL &&
    cached.draws.length >= count
  ) {
    return cached.draws.slice(0, count);
  }

  const latest = await fetchLatestDraw(lotteryId);
  if (!latest) return cached?.draws.slice(0, count) || [];

  const latestContest = latest.numero || latest.contestNumber || 0;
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

export function computeFrequencies(totalNumbers: number, draws: number[][], startNumber = 1): NumberFrequency[] {
  const freq:       Record<number, number> = {};
  const recentFreq: Record<number, number> = {};
  const delayMap:   Record<number, number> = {};

  for (let i = startNumber; i < startNumber + totalNumbers; i++) {
    freq[i] = 0;
    recentFreq[i] = 0;
  }

  // Frequência global (todos os sorteios)
  draws.forEach(draw => draw.forEach(n => { if (freq[n] !== undefined) freq[n]++; }));

  // Frequência recente (últimos 10 sorteios)
  const recentDraws = draws.slice(0, Math.min(10, draws.length));
  recentDraws.forEach(draw => draw.forEach(n => { if (recentFreq[n] !== undefined) recentFreq[n]++; }));

  // Atraso (quantos sorteios consecutivos o número ficou ausente)
  for (let n = startNumber; n < startNumber + totalNumbers; n++) {
    const idx = draws.findIndex(d => d.includes(n));
    delayMap[n] = idx === -1 ? draws.length : idx;
  }

  // Classificação baseada em frequência recente:
  // Quentes: top 33% por freq recente → maior relevância estatística atual
  // Frias:   top 33% por atraso → maior tempo sem aparecer
  // Mornas:  os 34% restantes
  const numeros = Array.from({ length: totalNumbers }, (_, i) => i + startNumber);

  const sortedByRecent = [...numeros].sort((a, b) => (recentFreq[b] || 0) - (recentFreq[a] || 0));
  const sortedByDelay  = [...numeros].sort((a, b) => (delayMap[b] || 0) - (delayMap[a] || 0));

  const hotCut  = Math.floor(totalNumbers * 0.33);
  const coldCut = Math.floor(totalNumbers * 0.33);

  const hotSet  = new Set(sortedByRecent.slice(0, hotCut));
  const coldSet = new Set(sortedByDelay.slice(0, coldCut));

  const totalDraws  = Math.max(draws.length, 1);
  const recentTotal = Math.max(recentDraws.length, 1);

  // Ordena por frequência global desc para atribuir rank
  const sorted = [...numeros].sort((a, b) => freq[b] - freq[a]);
  const rankMap: Record<number, number> = {};
  sorted.forEach((n, i) => { rankMap[n] = i + 1; });

  return numeros.map(n => {
    const isHotCandidate  = hotSet.has(n);
    const isColdCandidate = coldSet.has(n);
    let temperature: 'hot' | 'warm' | 'cold';
    if (isHotCandidate && !isColdCandidate) {
      temperature = 'hot';
    } else if (isColdCandidate && !isHotCandidate) {
      temperature = 'cold';
    } else if (isHotCandidate && isColdCandidate) {
      temperature = (recentFreq[n] || 0) >= 2 ? 'hot' : 'cold';
    } else {
      temperature = 'warm';
    }

    return {
      number: n,
      frequency: freq[n],
      recentFrequency: recentFreq[n],
      delay: delayMap[n],
      percentage: Math.round((freq[n] / totalDraws) * 100),
      recentPercentage: Math.round((recentFreq[n] / recentTotal) * 100),
      temperature,
      rank: rankMap[n],
      isHot: temperature === 'hot',
      isCold: temperature === 'cold',
    };
  }).sort((a, b) => b.frequency - a.frequency); // Retorna ordenado por frequência (maior → menor)
}

function pickRandom(arr: number[], n: number): number[] {
  return [...arr].sort(() => Math.random() - 0.5).slice(0, Math.min(n, arr.length));
}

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
