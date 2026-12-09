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
 * Regras (etapa 1):
 * - Acertos → faixa do rateio → valor real da faixa. Sem rateio na fonte
 *   (ex.: fallback Heroku, que não traz rateio), o prêmio fica 0 — valor
 *   NUNCA é inventado.
 * - Dezenas extras: um jogo com n dezenas e h acertos equivale a várias
 *   apostas padrão de k dezenas (k = minNumbers da modalidade). O prêmio é
 *   a soma, sobre cada faixa premiada t, de
 *   C(h, t) × C(n − h, k − t) × valorDaFaixa(t).
 *   Ex.: Lotofácil com 16 dezenas e 15 acertos = 1 aposta de 15 acertos +
 *   15 apostas de 14 acertos.
 * - Fora do escopo (etapa 2): segundo sorteio da Dupla Sena, time do
 *   coração da Timemania e mês da sorte do Dia de Sorte. Faixas sem número
 *   de acertos (time/mês) e faixas do 2º sorteio são ignoradas no cálculo,
 *   sem quebrar o restante. A faixa de 0 acertos da Lotomania entra
 *   naturalmente, porque o rateio a traz como "0 acertos".
 */
import { getLotteryRule } from "@workspace/lottery-engine";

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
  const match = /(\d+)\s*acertos?\b/.exec(desc);
  if (match) return Number(match[1]);
  for (const [name, hits] of Object.entries(NAMED_TIER_HITS)) {
    if (new RegExp(`\\b${name}\\b`).test(desc)) return hits;
  }
  return null;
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
 * quem calcula prêmio filtra as especiais/2º sorteio em calculatePrize.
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

export interface PrizeCalculation {
  /** Acertos do jogo contra o sorteio (dezenas únicas). */
  hits: number;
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
): PrizeCalculation {
  const uniqueSelected = [...new Set(selectedNumbers.map(Number))];
  const drawSet = new Set(drawNumbers.map(Number));
  const hits = uniqueSelected.filter((n) => drawSet.has(n)).length;
  const rule = getLotteryRule(lotteryId);
  if (!rule || tiers.length === 0) {
    return { hits, amount: 0, prizeWon: "0" };
  }

  const n = uniqueSelected.length;
  const k = rule.minNumbers; // tamanho da aposta padrão da modalidade
  if (n < k) return { hits, amount: 0, prizeWon: "0" };

  // Uma faixa por número de acertos (1º sorteio apenas; faixas especiais
  // sem acertos — time/mês — ficam para a etapa 2).
  const amountByHits = new Map<number, number>();
  for (const tier of tiers) {
    if (tier.hits == null) continue;
    if (tier.drawIndex != null && tier.drawIndex > 1) continue;
    if (!(tier.prizeAmount > 0)) continue;
    const current = amountByHits.get(tier.hits);
    if (current == null || tier.prizeAmount > current) {
      amountByHits.set(tier.hits, tier.prizeAmount);
    }
  }

  let amount = 0;
  for (const [t, tierAmount] of amountByHits) {
    // Nº de apostas padrão contidas no jogo com exatamente t acertos.
    const subBets = combination(hits, t) * combination(n - hits, k - t);
    if (subBets > 0) amount += subBets * tierAmount;
  }

  amount = Math.round(amount * 100) / 100;
  return { hits, amount, prizeWon: amount > 0 ? amount.toFixed(2) : "0" };
}

/** true quando prize_won ainda não foi preenchido ("0", vazio, inválido). */
export function isPrizeWonMissing(prizeWon: string | null | undefined): boolean {
  if (prizeWon == null) return true;
  const n = Number(String(prizeWon).replace(",", "."));
  return !Number.isFinite(n) || n <= 0;
}
