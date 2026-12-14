/**
 * Regras das modalidades — FONTE ÚNICA de verdade (Fase 4).
 *
 * Antes as regras viviam duplicadas em `artifacts/api-server/src/lib/lotteryData.ts`
 * (LOTTERIES) e em vários cantos do frontend. Agora moram aqui, no pacote
 * compartilhado `@workspace/lottery-engine`, e todo o resto importa daqui:
 * o servidor (`lotteryData.ts` reexporta) e o navegador (grade do volante,
 * faixa de números, tamanho do jogo).
 *
 * Campos:
 * - minNumbers/maxNumbers: tamanho do jogo (aposta) — ex.: Lotomania = 50.
 * - drawCount: dezenas sorteadas por concurso — ex.: Lotomania = 20
 *   (não confundir com minNumbers: o sorteio tem 20 dezenas, o jogo tem 50).
 * - totalNumbers/startNumber: universo (ex.: Lotomania 0–99, Mega-Sena 1–60).
 * - gridCols: colunas do volante oficial da Caixa (Lotofácil 5×5, Lotomania 10×10).
 * - minHits: acertos mínimos para ganhar algum prêmio (usado pelo aprendizado).
 */
export interface LotteryRule {
  id: string;
  displayName: string;
  emoji: string;
  minNumbers: number;
  maxNumbers: number;
  totalNumbers: number;
  startNumber: number;
  drawCount: number;
  drawDays: string[];
  drawTime: string;
  /** Horário de Brasília para sessões dominicais. */
  sundayDrawTime?: string;
  isActive: boolean;
  gridCols: number;
  minHits: number;
  /** Segunda matriz independente, como os trevos da +Milionária. */
  secondaryMatrix?: {
    minNumbers: number;
    maxNumbers: number;
    totalNumbers: number;
    startNumber: number;
    drawCount: number;
  };
}

// Horários regulares em Brasília: 21h nas sessões noturnas e 11h aos domingos.
// O calendário mensal da CAIXA prevalece em feriados e datas especiais.
export const LOTTERIES: LotteryRule[] = [
  { id: "megasena", displayName: "Mega-Sena", emoji: "💎", minNumbers: 6, maxNumbers: 15, totalNumbers: 60, startNumber: 1, drawCount: 6, drawDays: ["Ter", "Qui", "Dom"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 10, minHits: 4 },
  { id: "lotofacil", displayName: "Lotofácil", emoji: "⭐", minNumbers: 15, maxNumbers: 20, totalNumbers: 25, startNumber: 1, drawCount: 15, drawDays: ["Seg", "Ter", "Qua", "Qui", "Sex", "Dom"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 5, minHits: 11 },
  { id: "quina", displayName: "Quina", emoji: "🪙", minNumbers: 5, maxNumbers: 15, totalNumbers: 80, startNumber: 1, drawCount: 5, drawDays: ["Seg", "Ter", "Qua", "Qui", "Sex", "Dom"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 10, minHits: 2 },
  { id: "lotomania", displayName: "Lotomania", emoji: "♾️", minNumbers: 50, maxNumbers: 50, totalNumbers: 100, startNumber: 0, drawCount: 20, drawDays: ["Seg", "Qua", "Sex"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 10, minHits: 15 },
  { id: "duplasena", displayName: "Dupla Sena", emoji: "👑", minNumbers: 6, maxNumbers: 15, totalNumbers: 50, startNumber: 1, drawCount: 6, drawDays: ["Seg", "Qua", "Sex"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 10, minHits: 3 },
  { id: "timemania", displayName: "Timemania", emoji: "⚽", minNumbers: 10, maxNumbers: 10, totalNumbers: 80, startNumber: 1, drawCount: 7, drawDays: ["Ter", "Qui", "Dom"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 10, minHits: 3 },
  { id: "diadesorte", displayName: "Dia de Sorte", emoji: "🍀", minNumbers: 7, maxNumbers: 15, totalNumbers: 31, startNumber: 1, drawCount: 7, drawDays: ["Seg", "Ter", "Qua", "Qui", "Sex", "Dom"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 5, minHits: 4 },
  { id: "supersete", displayName: "Super Sete", emoji: "7️⃣", minNumbers: 7, maxNumbers: 7, totalNumbers: 10, startNumber: 0, drawCount: 7, drawDays: ["Seg", "Qua", "Sex"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 5, minHits: 3 },
  { id: "maismilionaria", displayName: "+Milionária", emoji: "💰", minNumbers: 6, maxNumbers: 12, totalNumbers: 50, startNumber: 1, drawCount: 6, drawDays: ["Qua", "Dom"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 10, minHits: 2, secondaryMatrix: { minNumbers: 2, maxNumbers: 6, totalNumbers: 6, startNumber: 1, drawCount: 2 } },
];

export const ALTERNATIVE_LOTTERIES: LotteryRule[] = [
  { id: "super6", displayName: "Super 6", emoji: "🩵", minNumbers: 14, maxNumbers: 50, totalNumbers: 60, startNumber: 1, drawCount: 6, drawDays: ["Ter", "Qui", "Dom"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 10, minHits: 6 },
  { id: "super5", displayName: "Super 5", emoji: "🟠", minNumbers: 13, maxNumbers: 60, totalNumbers: 80, startNumber: 1, drawCount: 5, drawDays: ["Seg", "Ter", "Qua", "Qui", "Sex", "Dom"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 10, minHits: 5 },
  { id: "lotinha", displayName: "Lotinha", emoji: "🟢", minNumbers: 15, maxNumbers: 24, totalNumbers: 25, startNumber: 1, drawCount: 15, drawDays: ["Seg", "Ter", "Qua", "Qui", "Sex", "Dom"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 5, minHits: 15 },
  { id: "chispaloto", displayName: "Chispaloto", emoji: "🟣", minNumbers: 6, maxNumbers: 19, totalNumbers: 28, startNumber: 1, drawCount: 5, drawDays: ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"], drawTime: "18:00", isActive: true, gridCols: 7, minHits: 5 },
];

export const ALL_LOTTERY_RULES: LotteryRule[] = [...LOTTERIES, ...ALTERNATIVE_LOTTERIES];
export const ALL_LOTTERY_IDS = ALL_LOTTERY_RULES.map((l) => l.id);

export const LOTTERY_IDS = LOTTERIES.map((l) => l.id);

export function getLotteryRule(lotteryId: string): LotteryRule | undefined {
  return ALL_LOTTERY_RULES.find((l) => l.id === lotteryId);
}

export function getLotteryRules(): Record<string, LotteryRule> {
  const rules: Record<string, LotteryRule> = {};
  for (const l of ALL_LOTTERY_RULES) rules[l.id] = l;
  return rules;
}

/** Quantidade de números do volante por linha (grade). Ex.: Lotofácil 5, Lotomania 10. */
export function getGridRows(rule: LotteryRule): number {
  return Math.ceil(rule.totalNumbers / rule.gridCols);
}

/**
 * Alvo dos "pares que somam N": o par complementar dentro do universo.
 * Generalizado pela regra da modalidade: menor + maior número do universo.
 * Ex.: Lotofácil 1+25 = 26; Lotomania 0+99 = 99; Mega-Sena 1+60 = 61.
 */
export function getSumPairTarget(rule: LotteryRule): number {
  return 2 * rule.startNumber + rule.totalNumbers - 1;
}

/** Menor/maior número do universo. */
export function getUniverse(rule: LotteryRule): { min: number; max: number } {
  return { min: rule.startNumber, max: rule.startNumber + rule.totalNumbers - 1 };
}

/** Todos os números do universo, em ordem. */
export function getUniverseNumbers(rule: LotteryRule): number[] {
  const { min, max } = getUniverse(rule);
  const out: number[] = [];
  for (let n = min; n <= max; n++) out.push(n);
  return out;
}
