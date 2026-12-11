/**
 * Loteria ALTERNATIVA — tabela fixa de premiação (não é o rateio da Caixa).
 *
 * Fonte: prints da "Calculadora de Premiações" enviados pelo Alex em
 * 2026-12-11 (salvos em ~/workspace/loto-shark/regras-alternativa-lotofacil.md).
 * Ele confirmou: "a cotação da lotofacil e so essa mesmo" — NENHUM valor
 * fora desta tabela é inventado. Combinação fora da tabela = prêmio zero
 * na alternativa, com explicação honesta na tela.
 *
 * Regra (confirmada pelo Alex em 2026-12-09, após fazer 12 acertos num
 * jogo de 19 dezenas e receber R$ 0): acima do padrão, a alternativa só
 * paga as faixas da tabela — 15 acertos significa TODAS as sorteadas
 * dentro do jogo; 14/13 só onde a tabela prevê. Poucas dezenas (6–9)
 * pagam só com 0 acertos.
 *
 * SUPOSIÇÕES a confirmar com o Alex:
 * - O prêmio escala proporcional ao valor do bilhete (bilhete de R$ 2 =
 *   dobro da tabela de R$ 1), limitado à premiação máxima da linha.
 * - O card cortado de "0 acertos: R$ 560" foi inferido como 6 dezenas
 *   pela sequência dos prints (7 = R$ 1.801, 8 = R$ 5.100, 9 = R$ 11.000)
 *   — marcado com `inferred: true`.
 * - A linha de 17 dezenas também estava com o título cortado, inferida
 *   pela sequência (16 → 18); os valores estavam visíveis.
 *
 * Estrutura por modalidade para outras entrarem depois com os prints
 * delas; hoje só a Lotofácil está preenchida.
 */
import { getLotteryRule } from "./rules";
import { probabilityExactlyHits } from "./strategy";

/** Modo de conferência do jogo: rateio oficial da Caixa ou tabela fixa. */
export type CheckMode = "official" | "alternative";

export interface AlternativeRow {
  /** Quantidade de dezenas do jogo nesta linha da tabela. */
  numbers: number;
  /** Aposta máxima aceita nesta linha (R$). */
  maxBet: number;
  /** Premiação máxima desta linha (R$) — teto do prêmio escalado. */
  maxPrize: number;
  /** Faixas pagas: acertos → prêmio com bilhete de R$ 1,00. */
  tiers: Record<number, number>;
  /** true quando a linha foi inferida de print cortado (confirmar). */
  inferred?: boolean;
}

export interface AlternativeTable {
  lotteryId: string;
  /** Valor do bilhete ao qual os prêmios da tabela se referem (R$). */
  baseTicket: number;
  rows: AlternativeRow[];
}

export const ALTERNATIVE_TABLES: Record<string, AlternativeTable> = {
  lotofacil: {
    lotteryId: "lotofacil",
    baseTicket: 1,
    rows: [
      // "Para zerar": paga só com 0 acertos.
      // 6 dezenas: título cortado no print — inferido pela sequência.
      { numbers: 6, maxBet: 30, maxPrize: 75000, tiers: { 0: 560 }, inferred: true },
      { numbers: 7, maxBet: 30, maxPrize: 75000, tiers: { 0: 1801 } },
      { numbers: 8, maxBet: 30, maxPrize: 75000, tiers: { 0: 5100 } },
      { numbers: 9, maxBet: 30, maxPrize: 75000, tiers: { 0: 11000 } },
      // "Para acertar": 15 acertos = todas as sorteadas dentro do jogo.
      {
        numbers: 15, maxBet: 100, maxPrize: 120000,
        tiers: { 15: 120000, 14: 1750, 13: 31, 12: 2 },
      },
      {
        numbers: 16, maxBet: 100, maxPrize: 75000,
        tiers: { 15: 50000, 14: 500, 13: 10 },
      },
      // 17 dezenas: título cortado no print — inferido pela sequência.
      {
        numbers: 17, maxBet: 100, maxPrize: 75000,
        tiers: { 15: 8500, 14: 20 }, inferred: true,
      },
      {
        numbers: 18, maxBet: 100, maxPrize: 75000,
        tiers: { 15: 1850, 14: 16 },
      },
      { numbers: 19, maxBet: 100, maxPrize: 75000, tiers: { 15: 555 } },
      { numbers: 20, maxBet: 30, maxPrize: 75000, tiers: { 15: 161 } },
      { numbers: 21, maxBet: 30, maxPrize: 75000, tiers: { 15: 51 } },
      { numbers: 22, maxBet: 30, maxPrize: 75000, tiers: { 15: 15 } },
      { numbers: 23, maxBet: 100, maxPrize: 75000, tiers: { 15: 5 } },
    ],
  },
};

export function getAlternativeTable(lotteryId: string): AlternativeTable | undefined {
  return ALTERNATIVE_TABLES[lotteryId];
}

export function getAlternativeRow(
  lotteryId: string,
  numbersCount: number,
): AlternativeRow | undefined {
  return getAlternativeTable(lotteryId)?.rows.find((r) => r.numbers === numbersCount);
}

/** Faixa principal da linha (maior prêmio): 15 acertos ou 0 acertos. */
export function alternativeMainTier(row: AlternativeRow): { hits: number; amount: number } {
  let best = { hits: 0, amount: 0 };
  for (const [hits, amount] of Object.entries(row.tiers)) {
    if (amount > best.amount) best = { hits: Number(hits), amount };
  }
  return best;
}

/**
 * Probabilidade EXATA de cair na faixa principal da linha (hipergeométrica,
 * mesma base honesta do strategy.ts). null quando não calculável.
 */
export function alternativeMainTierProbability(
  lotteryId: string,
  numbersCount: number,
): number | null {
  const rule = getLotteryRule(lotteryId);
  const row = getAlternativeRow(lotteryId, numbersCount);
  if (!rule || !row) return null;
  return probabilityExactlyHits(rule, numbersCount, alternativeMainTier(row).hits);
}

export interface AlternativePrizeResult {
  hits: number;
  /** Prêmio em R$ (0 fora da tabela). */
  amount: number;
  /** Faixa atingida (acertos), null quando não premiou. */
  tierHits: number | null;
  /** true quando existe linha na tabela para essa quantidade de dezenas. */
  inTable: boolean;
  /** true quando o teto de premiação máxima limitou o valor escalado. */
  capped: boolean;
  /** Explicação honesta para a tela (premiado, fora da tabela, etc.). */
  explanation: string;
}

/**
 * Explicação do resultado alternativo a partir de (dezenas, acertos,
 * bilhete) — usada na tela do jogo já conferido, sem precisar do sorteio.
 */
export function explainAlternativeResult(
  lotteryId: string,
  numbersCount: number,
  hits: number,
  ticketValue: number = 1,
): { amount: number; tierHits: number | null; inTable: boolean; capped: boolean; explanation: string } {
  const ticket = Number.isFinite(ticketValue) && ticketValue > 0 ? ticketValue : 1;
  const row = getAlternativeRow(lotteryId, numbersCount);

  if (!row) {
    return {
      amount: 0,
      tierHits: null,
      inTable: false,
      capped: false,
      explanation:
        `Na alternativa não há cotação para jogo de ${numbersCount} dezenas ` +
        `nesta modalidade — prêmio zero.`,
    };
  }

  const base = row.tiers[hits];
  if (base == null) {
    const paid = Object.keys(row.tiers)
      .map(Number)
      .sort((a, b) => b - a)
      .join(", ");
    return {
      amount: 0,
      tierHits: null,
      inTable: true,
      capped: false,
      explanation:
        `Na alternativa, jogo de ${row.numbers} dezenas só paga com ${paid} ` +
        `acertos — com ${hits} acertos essa faixa não paga.`,
    };
  }

  const scaled = Math.round(base * ticket * 100) / 100;
  const amount = Math.min(scaled, row.maxPrize);
  return {
    amount,
    tierHits: hits,
    inTable: true,
    capped: scaled > row.maxPrize,
    explanation:
      `Faixa de ${hits} acertos na alternativa: R$ ${base.toLocaleString("pt-BR", { minimumFractionDigits: 2 })} ` +
      `no bilhete de R$ 1,00` +
      (ticket !== 1 ? ` × bilhete de R$ ${ticket.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : "") +
      (scaled > row.maxPrize ? `, limitado à premiação máxima de R$ ${row.maxPrize.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : "") +
      ".",
  };
}

/**
 * Prêmio na loteria alternativa: tabela fixa × valor do bilhete
 * (proporcional — suposição a confirmar), limitado à premiação máxima
 * da linha. Fora da tabela ou faixa não prevista = R$ 0, sem inventar.
 */
export function calculateAlternativePrize(
  lotteryId: string,
  selectedNumbers: number[],
  drawNumbers: number[],
  ticketValue: number = 1,
): AlternativePrizeResult {
  const unique = [...new Set(selectedNumbers.map(Number))];
  const drawSet = new Set(drawNumbers.map(Number));
  const hits = unique.filter((n) => drawSet.has(n)).length;
  return { hits, ...explainAlternativeResult(lotteryId, unique.length, hits, ticketValue) };
}
