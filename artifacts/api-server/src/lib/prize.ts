/**
 * Prêmio da conferência — lib/prize.ts.
 *
 * Fonte única para interpretar o rateio que já chega no sorteio
 * (`listaRateioPremio` da Caixa / `rateio` do mirror superfacil, exposto
 * como `listaRateioPremio` por adaptSuperfacil em lotteryData.ts) e para
 * calcular quanto um jogo ganhou. A rota GET /lotteries/:id/prizes e os
 * caminhos de conferência (POST /user/games/check e o aprendizado em
 * learningStore.ts) usam ESTE parsing — nada de duplicar a interpretação
 * do rateio em cada lugar.
 *
 * Regras:
 * - Acertos → faixa do rateio → valor real da faixa. Sem rateio na fonte
 *   (ex.: fallback Heroku, que não traz rateio), o prêmio fica 0 — valor
 *   NUNCA é inventado.
 * - Dezenas extras: um jogo com n dezenas e h acertos equivale a várias
 *   apostas padrão de k dezenas (k = minNumbers da modalidade). O prêmio é
 *   a soma, sobre cada faixa premiada t, de
 *   C(h, t) × C(n − h, k − t) × valorDaFaixa(t).
 *   Ex.: Lotofácil com 16 dezenas e 15 acertos = 1 aposta de 15 acertos +
 *   15 apostas de 14 acertos.
 * - Dupla Sena (etapa 2): o jogo concorre nos DOIS sorteios. Cada sorteio
 *   é calculado com as faixas dele (drawIndex 1 e 2) e a soma combinatória
 *   de dezenas extras vale em cada um; o prêmio total é a soma dos dois.
 *   Faixas sem drawIndex informado contam só no 1º sorteio (nunca dobradas
 *   por ambiguidade da fonte). Sem as dezenas do 2º sorteio na fonte, só o
 *   1º entra — nada é inventado. `hits` gravado é o MAIOR acerto entre os
 *   dois sorteios (hitsFirstDraw/hitsSecondDraw guardam cada um); o status
 *   won sai de hits >= mínimo OU prêmio > 0, como nas demais modalidades.
 * - Timemania/Dia de Sorte (etapa 2): a faixa especial (time do coração /
 *   mês da sorte, hits null no rateio) soma quando a escolha guardada no
 *   jogo (special_choice) bate com o sorteado — comparação robusta a
 *   caixa/acentos/UF. Jogo antigo sem escolha guardada NÃO ganha essa
 *   faixa (não se inventa a escolha). Com dezenas extras, a faixa especial
 *   é multiplicada pelo nº de apostas padrão contidas no jogo, C(n, k) —
 *   cada aposta padrão carrega a mesma escolha (na Timemania n = k = 10
 *   sempre, então o fator é 1).
 * - A faixa de 0 acertos da Lotomania entra naturalmente, porque o rateio
 *   a traz como "0 acertos".
 */
import {
  calculateAlternativePrize,
  getLotteryRule,
  type CheckMode,
} from "@workspace/lottery-engine";

export interface PrizeTier {
  /** Posição da faixa no rateio (1 = maior prêmio), quando informada. */
  tier: number;
  /** Descrição da faixa como veio da fonte (ex.: "15 acertos"). */
  name: string;
  /** Acertos da faixa; null para faixas especiais (time/mês). */
  hits: number | null;
  winners: number;
  /** Valor por ganhador na faixa (0 quando ninguém ganhou/acumulou). */
  prizeAmount: number;
  /** Sorteio da faixa (Dupla Sena: 1 ou 2); null quando não informado. */
  drawIndex: number | null;
  /** Faixa especial sem acertos: time do coração ou mês da sorte. */
  special: "team" | "month" | null;
  /** Quantidades de trevos aceitas pela faixa da +Milionária. */
  trevos?: number[] | null;
}

function parseNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value !== "string") return 0;
  const cleaned = value.replace(/[^\d.,-]/g, "").trim();
  if (!cleaned) return 0;
  // Formato brasileiro "1.234.567,89" vs. decimal simples "1234.56".
  const normalized = cleaned.includes(",")
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
}

/** Minúsculas, sem acentos, espaços colapsados — base das comparações. */
export function normalizeSpecialText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const MONTH_NAMES = [
  "janeiro", "fevereiro", "marco", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

/** Mês como nome normalizado; aceita "Novembro", "novembro" ou 1–12. */
export function normalizeMonth(value: string | number | null | undefined): string | null {
  if (value == null) return null;
  const text = normalizeSpecialText(String(value));
  if (!text) return null;
  const asNumber = Number(text);
  if (Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= 12) {
    return MONTH_NAMES[asNumber - 1];
  }
  return MONTH_NAMES.includes(text) ? text : null;
}

/**
 * Nome de time normalizado para comparação: sem acento/caixa, sem sufixos
 * societários ("SAF") e com apelidos conhecidos da fonte equalizados
 * (ex.: "Sport Recife" × "SPORT/PE", "Athletico" × "Atlético").
 * Devolve { base, uf } — uf pode ser null quando a fonte omite.
 */
export function normalizeTeam(
  value: string | null | undefined,
): { base: string; uf: string | null } | null {
  if (!value) return null;
  let text = normalizeSpecialText(value)
    .replace(/[()]/g, " ")
    .replace(/^\d+\s*-\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
  // UF no fim: "MANAUS/AM", "Manaus (AM)", "MANAUS - AM".
  let uf: string | null = null;
  const ufMatch = /[/\-]\s*([a-z]{2})$/.exec(text) ?? /\s([a-z]{2})$/.exec(text);
  if (ufMatch && text.length > ufMatch[0].length) {
    uf = ufMatch[1];
    text = text.slice(0, text.length - ufMatch[0].length).trim();
  }
  text = text.replace(/\s+/g, " ").replace(/\bsaf\b/g, "").trim();
  const aliases: Record<string, string> = {
    "sport recife": "sport",
    athletico: "atletico",
    "red bull bragantino": "bragantino",
    "vasco": "vasco da gama",
  };
  return { base: aliases[text] ?? text, uf };
}

/**
 * A escolha do usuário bate com o time sorteado? Com UF dos dois lados, a
 * UF precisa bater (América/MG ≠ América/RN); se um lado omite a UF, vale
 * o nome. Sem escolha ou sem sorteado: false (nunca inventa).
 */
export function teamMatches(
  chosen: string | null | undefined,
  drawn: string | null | undefined,
): boolean {
  const a = normalizeTeam(chosen);
  const b = normalizeTeam(drawn);
  if (!a || !b || !a.base || !b.base) return false;
  if (a.base !== b.base) return false;
  if (a.uf && b.uf) return a.uf === b.uf;
  return true;
}

export function monthMatches(
  chosen: string | null | undefined,
  drawn: string | null | undefined,
): boolean {
  const a = normalizeMonth(chosen);
  const b = normalizeMonth(drawn);
  return a != null && b != null && a === b;
}

function parseSpecialTier(description: string): "team" | "month" | null {
  const desc = normalizeSpecialText(description);
  if (desc.includes("time do coracao")) return "team";
  if (desc.includes("mes da sorte")) return "month";
  return null;
}

// Nomes de faixa sem número explícito (Caixa usa "Sena", "Quina", "Quadra"
// em algumas modalidades/fontes). O valor é o número de acertos da faixa.
const NAMED_TIER_HITS: Record<string, number> = {
  sena: 6,
  quina: 5,
  quadra: 4,
  terno: 3,
  duque: 2,
};

function parseTierHits(raw: Record<string, unknown>, description: string): number | null {
  const explicit = raw.acertos ?? raw.numeroAcertos ?? raw.hits;
  if (explicit != null && explicit !== "") {
    const n = Number(explicit);
    if (Number.isInteger(n) && n >= 0) return n;
  }
  const desc = description.toLowerCase();
  if (/nenhum\s+acerto/.test(desc)) return 0;
  const match = /(\d+)\s*acertos?\b/.exec(desc) ??
    /(\d+)\s+progn[oó]sticos?\s+certos?\b/.exec(desc) ??
    /(\d+)\s+dezenas?\b/.exec(desc);
  if (match) return Number(match[1]);
  for (const [name, hits] of Object.entries(NAMED_TIER_HITS)) {
    if (new RegExp(`\\b${name}\\b`).test(desc)) return hits;
  }
  return null;
}

function parseTrevoTier(description: string): number[] | null {
  const desc = normalizeSpecialText(description);
  if (!desc.includes("trevo")) return null;
  if (/1\s+ou\s+nenhum\s+trevo|1\s+trevo\s+ou\s+nenhum/.test(desc)) return [0, 1];
  const match = /(\d+)\s*trevos?\b/.exec(desc);
  return match ? [Number(match[1])] : null;
}

function parseDrawIndex(raw: Record<string, unknown>, description: string): number | null {
  const explicit = raw.sorteio ?? raw.numeroSorteio;
  if (explicit != null && explicit !== "") {
    const n = Number(explicit);
    if (Number.isInteger(n) && n > 0) return n;
  }
  const desc = description.toLowerCase();
  if (/(^|\b)(2º|2o|segundo)\s*sorteio/.test(desc)) return 2;
  if (/(^|\b)(1º|1o|primeiro)\s*sorteio/.test(desc)) return 1;
  return null;
}

/**
 * Interpreta o rateio de um sorteio (objeto bruto da Caixa/mirror ou o
 * array do rateio direto). Devolve TODAS as faixas, na ordem da fonte —
 * quem calcula prêmio filtra por sorteio/especial em calculatePrize.
 */
export function parsePrizeTiers(data: unknown): PrizeTier[] {
  let rawList: unknown = null;
  if (Array.isArray(data)) {
    rawList = data;
  } else if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    rawList = obj.listaRateioPremio ?? obj.rateio ?? obj.premiacao ?? obj.premiacoes ?? null;
  }
  if (!Array.isArray(rawList)) return [];

  return rawList
    .filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
    .map((p, i) => {
      const description = String(
        p.descricao ?? p.descricaoFaixa ?? p.faixaDescricao ?? p.nome ?? `${i + 1}ª Faixa`,
      );
      const tierRaw = Number(p.faixa ?? p.tier);
      return {
        tier: Number.isInteger(tierRaw) && tierRaw > 0 ? tierRaw : i + 1,
        name: description,
        hits: parseTierHits(p, description),
        winners: parseNumber(p.ganhadores ?? p.numeroDeGanhadores ?? p.numeroPessoas ?? p.vencedores),
        prizeAmount: parseNumber(p.valorPremio ?? p.premio ?? p.valor ?? p.valorLiquido),
        drawIndex: parseDrawIndex(p, description),
        special: parseSpecialTier(description),
        trevos: parseTrevoTier(description),
      };
    });
}

/** Coeficiente binomial exato para os tamanhos envolvidos (inteiro seguro). */
export function combination(n: number, k: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(k) || k < 0 || k > n) return 0;
  const kk = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= kk; i++) {
    result = (result * (n - kk + i)) / i;
  }
  return Math.round(result);
}

/** Extras do sorteio/jogo para as faixas da etapa 2 (todos opcionais). */
export interface PrizeExtras {
  /** Dezenas do 2º sorteio (Dupla Sena), quando a fonte as traz. */
  secondDrawNumbers?: number[] | null;
  /** Time do coração sorteado (Timemania), como veio da fonte. */
  drawnTeam?: string | null;
  /** Mês da sorte sorteado (Dia de Sorte), como veio da fonte. */
  drawnMonth?: string | null;
  /** Escolha guardada no jogo: time (Timemania), mês (Dia de Sorte) ou JSON de trevos. */
  specialChoice?: string | null;
  /** Trevos escolhidos no jogo +Milionária. */
  selectedTrevos?: number[] | null;
  /** Trevos extraídos no resultado +Milionária. */
  drawnTrevos?: number[] | null;
}

function toNumberArray(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const nums = value.map(Number).filter((n) => Number.isFinite(n));
  return nums.length > 0 ? nums : null;
}

function toTextOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Extrai os extras da etapa 2 de um sorteio já adaptado (LatestDraw de
 * lotteryData.ts) ou bruto de qualquer fonte conhecida:
 * - superfacil: segundo_sorteio.dezenas, time_do_coracao, mes_da_sorte;
 * - Caixa: listaDezenasSegundoSorteio e nomeTimeCoracaoMesSorte (o mesmo
 *   campo serve para time na Timemania e mês no Dia de Sorte — a
 *   modalidade desambigua);
 * - adaptado: dezenasSegundoSorteio, timeDoCoracao, mesDaSorte.
 * Campo ausente na fonte → null (nunca inventado).
 */
export function prizeExtrasFromDraw(
  lotteryId: string,
  data: unknown,
  specialChoice?: string | null,
): PrizeExtras {
  const extras: PrizeExtras = { specialChoice: specialChoice ?? null };
  if (lotteryId === "maismilionaria" && specialChoice) {
    try {
      const parsed = JSON.parse(specialChoice) as { trevos?: unknown };
      extras.selectedTrevos = toNumberArray(parsed.trevos);
    } catch {
      extras.selectedTrevos = null;
    }
  }
  if (!data || typeof data !== "object") return extras;
  const obj = data as Record<string, unknown>;
  const segundo = obj.segundo_sorteio as Record<string, unknown> | null | undefined;
  extras.secondDrawNumbers =
    toNumberArray(obj.dezenasSegundoSorteio) ??
    toNumberArray(obj.listaDezenasSegundoSorteio) ??
    toNumberArray(segundo?.dezenas);
  if (lotteryId === "maismilionaria") {
    extras.drawnTrevos =
      toNumberArray(obj.trevosSorteados) ??
      toNumberArray(obj.listaDezenasTrevos) ??
      toNumberArray(obj.listaTrevos) ??
      toNumberArray(obj.trevos) ??
      toNumberArray(obj.dezenasTrevos) ??
      toNumberArray(obj.dezenasSegundoSorteio) ??
      toNumberArray(obj.listaDezenasSegundoSorteio);
  }
  extras.drawnTeam =
    toTextOrNull(obj.timeDoCoracao) ??
    toTextOrNull(obj.time_do_coracao) ??
    (lotteryId === "timemania" ? toTextOrNull(obj.nomeTimeCoracaoMesSorte) : null);
  extras.drawnMonth =
    toTextOrNull(obj.mesDaSorte) ??
    toTextOrNull(obj.mes_da_sorte) ??
    (lotteryId === "diadesorte" ? toTextOrNull(obj.nomeTimeCoracaoMesSorte) : null);
  return extras;
}

export interface PrizeCalculation {
  /**
   * Acertos gravados no jogo: maior acerto entre os sorteios conferidos
   * (Dupla Sena: max(1º, 2º); demais: acertos do sorteio único).
   */
  hits: number;
  /** Acertos no 1º sorteio (base do aprendizado, comparável ao esperado). */
  hitsFirstDraw: number;
  /** Acertos no 2º sorteio; null quando a fonte não o trouxe. */
  hitsSecondDraw: number | null;
  /** true quando a escolha (time/mês) bateu com o sorteado. */
  specialMatched: boolean;
  /** Quantidade de trevos coincidentes na +Milionária, quando conferível. */
  hitsTrevos?: number | null;
  /** Prêmio total em reais (0 sem rateio ou sem faixa premiada). */
  amount: number;
  /** amount formatado para a coluna prize_won ("0" quando não premiou). */
  prizeWon: string;
}

/**
 * Calcula o prêmio de um jogo a partir das faixas do rateio.
 * Sem faixas utilizáveis (fonte sem rateio), amount é 0 — nunca inventado.
 */
export function calculatePrize(
  lotteryId: string,
  selectedNumbers: number[],
  drawNumbers: number[],
  tiers: PrizeTier[],
  extras: PrizeExtras = {},
): PrizeCalculation {
  const uniqueSelected = [...new Set(selectedNumbers.map(Number))];
  const countHits = (draw: number[]) => {
    const drawSet = new Set(draw.map(Number));
    return uniqueSelected.filter((n) => drawSet.has(n)).length;
  };
  const hitsFirstDraw = countHits(drawNumbers);
  const secondDraw = extras.secondDrawNumbers?.length ? extras.secondDrawNumbers : null;
  const hitsSecondDraw = secondDraw ? countHits(secondDraw) : null;
  const hits = Math.max(hitsFirstDraw, hitsSecondDraw ?? 0);
  const specialMatched =
    lotteryId === "timemania"
      ? teamMatches(extras.specialChoice, extras.drawnTeam)
      : lotteryId === "diadesorte"
        ? monthMatches(extras.specialChoice, extras.drawnMonth)
        : false;
  const empty: PrizeCalculation = {
    hits,
    hitsFirstDraw,
    hitsSecondDraw,
    specialMatched,
    amount: 0,
    prizeWon: "0",
  };

  const rule = getLotteryRule(lotteryId);
  if (!rule) return empty;

  if (lotteryId === "maismilionaria") {
    let selectedTrevos = [...new Set((extras.selectedTrevos ?? []).map(Number))];
    if (selectedTrevos.length !== 2 && extras.specialChoice) {
      try {
        const parsed = JSON.parse(extras.specialChoice) as { trevos?: unknown };
        selectedTrevos = Array.isArray(parsed.trevos) ? [...new Set(parsed.trevos.map(Number))] : [];
      } catch {
        selectedTrevos = [];
      }
    }
    const drawnTrevos = [...new Set((extras.drawnTrevos ?? []).map(Number))];
    if (selectedTrevos.length < 2 || selectedTrevos.length > 6 || drawnTrevos.length !== 2 ||
        selectedTrevos.some(n => !Number.isInteger(n) || n < 1 || n > 6) ||
        drawnTrevos.some(n => !Number.isInteger(n) || n < 1 || n > 6)) {
      return { ...empty, hitsTrevos: null };
    }
    const trevoHits = selectedTrevos.filter(n => drawnTrevos.includes(n)).length;
    const nNumbers = uniqueSelected.length;
    const baseSize = 6;
    if (nNumbers < baseSize || nNumbers > 12) return { ...empty, hitsTrevos: trevoHits };
    const numberHits = hitsFirstDraw;
    let amount = 0;
    const fixedAmounts: Record<string, number> = {
      "3:2": 50,
      "3:1": 24,
      "2:2": 12,
      "2:1": 6,
    };
    for (const tier of tiers) {
      if (tier.hits == null || !tier.trevos?.includes(trevoHits)) continue;
      const waysNumbers = combination(numberHits, tier.hits) * combination(nNumbers - numberHits, baseSize - tier.hits);
      // Faixas "1 ou nenhum" representam duas possibilidades; soma as
      // combinações simples de trevos sem duplicar nenhum bilhete.
      const waysTrevoExact = tier.trevos.reduce((sum, exact) =>
        sum + combination(trevoHits, exact) * combination(selectedTrevos.length - trevoHits, 2 - exact), 0);
      const fixedForTier = tier.hits === 3 && tier.trevos.includes(1)
        ? 24
        : tier.hits === 2 && tier.trevos.includes(1)
          ? 6
          : fixedAmounts[`${tier.hits}:${tier.trevos[0]}`] ?? 0;
      const amountPerBet = tier.prizeAmount > 0 ? tier.prizeAmount : fixedForTier;
      if (waysNumbers > 0 && waysTrevoExact > 0 && amountPerBet > 0) {
        amount += waysNumbers * waysTrevoExact * amountPerBet;
      }
    }
    // Se a fonte de rateio não trouxe as quatro faixas fixas, elas continuam
    // aplicáveis conforme o regulamento oficial (R$ 50, 24, 12 e 6).
    for (const [key, fixed] of Object.entries(fixedAmounts)) {
      const [hitText, trevoText] = key.split(":");
      const hitCount = Number(hitText), trevoCount = Number(trevoText);
      const alreadyProvided = tiers.some(t => t.hits === hitCount && t.trevos?.includes(trevoCount) && t.prizeAmount > 0);
      if (alreadyProvided) continue;
      const waysNumbers = combination(numberHits, hitCount) * combination(nNumbers - numberHits, baseSize - hitCount);
      const waysTrevos = combination(trevoHits, trevoCount) * combination(selectedTrevos.length - trevoHits, 2 - trevoCount);
      if (waysNumbers > 0 && waysTrevos > 0) amount += waysNumbers * waysTrevos * fixed;
    }
    amount = Math.round(amount * 100) / 100;
    return { ...empty, hitsTrevos: trevoHits, amount, prizeWon: amount > 0 ? amount.toFixed(2) : "0" };
  }
  if (tiers.length === 0) return empty;

  const n = uniqueSelected.length;
  const k = rule.minNumbers; // tamanho da aposta padrão da modalidade
  if (n < k) return empty;

  let amount = 0;

  // Faixas de acertos, por sorteio. Faixa sem drawIndex conta só no 1º
  // sorteio; o 2º só entra com as dezenas dele em mãos (Dupla Sena).
  const draws: Array<{ index: number; hits: number }> = [
    { index: 1, hits: hitsFirstDraw },
  ];
  if (hitsSecondDraw != null) draws.push({ index: 2, hits: hitsSecondDraw });

  for (const draw of draws) {
    // Uma faixa por número de acertos neste sorteio.
    const amountByHits = new Map<number, number>();
    for (const tier of tiers) {
      if (tier.hits == null || tier.special != null) continue;
      const tierDraw = tier.drawIndex ?? 1;
      if (tierDraw !== draw.index) continue;
      if (!(tier.prizeAmount > 0)) continue;
      const current = amountByHits.get(tier.hits);
      if (current == null || tier.prizeAmount > current) {
        amountByHits.set(tier.hits, tier.prizeAmount);
      }
    }
    for (const [t, tierAmount] of amountByHits) {
      // Nº de apostas padrão contidas no jogo com exatamente t acertos.
      const subBets = combination(draw.hits, t) * combination(n - draw.hits, k - t);
      if (subBets > 0) amount += subBets * tierAmount;
    }
  }

  // Faixa especial (time/mês): só com escolha guardada batendo com o
  // sorteado, multiplicada pelas apostas padrão contidas no jogo.
  if (specialMatched) {
    const kind = lotteryId === "timemania" ? "team" : "month";
    let specialAmount = 0;
    for (const tier of tiers) {
      if (tier.special !== kind) continue;
      if (tier.prizeAmount > specialAmount) specialAmount = tier.prizeAmount;
    }
    if (specialAmount > 0) amount += combination(n, k) * specialAmount;
  }

  amount = Math.round(amount * 100) / 100;
  return { ...empty, amount, prizeWon: amount > 0 ? amount.toFixed(2) : "0" };
}

/** true quando prize_won ainda não foi preenchido ("0", vazio, inválido). */
export function isPrizeWonMissing(prizeWon: string | null | undefined): boolean {
  if (prizeWon == null) return true;
  const n = Number(String(prizeWon).replace(",", "."));
  return !Number.isFinite(n) || n <= 0;
}

/** Valor numérico de prize_won (0 quando vazio/inválido). */
export function prizeWonValue(prizeWon: string | null | undefined): number {
  if (prizeWon == null) return 0;
  const n = Number(String(prizeWon).replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export interface GamePrizeCalculation extends PrizeCalculation {
  /** Modo usado na conferência ("official" = rateio Caixa). */
  mode: CheckMode;
  /** Faixa atingida na alternativa (acertos); null no oficial/sem prêmio. */
  alternativeTierHits: number | null;
  /** Explicação honesta para a tela (alternativa fora da tabela etc.). */
  explanation: string | null;
}

/**
 * Conferência respeitando o modo do jogo:
 * - "official" (padrão, jogos antigos sem modo): rateio da Caixa, como
 *   sempre — calculatePrize intacto.
 * - "alternative": tabela fixa da loteria alternativa
 *   (lib/lottery-engine/src/alternative.ts), prêmio proporcional ao
 *   valor do bilhete com teto da linha; faixa fora da tabela = R$ 0
 *   com explicação — ex.: 19 dezenas com 12 acertos não paga nada.
 */
export function calculateGamePrize(input: {
  lotteryId: string;
  selectedNumbers: number[];
  drawNumbers: number[];
  tiers: PrizeTier[];
  extras?: PrizeExtras;
  checkMode?: string | null;
  ticketValue?: number | string | null;
}): GamePrizeCalculation {
  if (input.checkMode === "alternative") {
    const ticket = Number(String(input.ticketValue ?? "1").replace(",", "."));
    const alt = calculateAlternativePrize(
      input.lotteryId,
      input.selectedNumbers,
      input.drawNumbers,
      Number.isFinite(ticket) && ticket > 0 ? ticket : 1,
    );
    return {
      hits: alt.hits,
      hitsFirstDraw: alt.hits,
      hitsSecondDraw: null,
      specialMatched: false,
      amount: alt.amount,
      prizeWon: alt.amount > 0 ? alt.amount.toFixed(2) : "0",
      mode: "alternative",
      alternativeTierHits: alt.tierHits,
      explanation: alt.explanation,
    };
  }
  const official = calculatePrize(
    input.lotteryId,
    input.selectedNumbers,
    input.drawNumbers,
    input.tiers,
    input.extras ?? {},
  );
  return { ...official, mode: "official", alternativeTierHits: null, explanation: null };
}
