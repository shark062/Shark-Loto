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
  /** Horário de Brasília aplicável aos sorteios de domingo, quando diferente. */
  sundayDrawTime?: string;
  isActive: boolean;
  gridCols: number;
  minHits: number;
}

// Horários regulares em Brasília: 21h nos dias úteis e 11h aos domingos
// para as modalidades que possuem sessão dominical. Datas especiais devem
// respeitar o cronograma mensal publicado pela CAIXA.
export const LOTTERIES: LotteryRule[] = [
  { id: "megasena", displayName: "Mega-Sena", emoji: "💎", minNumbers: 6, maxNumbers: 15, totalNumbers: 60, startNumber: 1, drawCount: 6, drawDays: ["Ter", "Qui", "Dom"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 10, minHits: 4 },
  { id: "lotofacil", displayName: "Lotofácil", emoji: "⭐", minNumbers: 15, maxNumbers: 20, totalNumbers: 25, startNumber: 1, drawCount: 15, drawDays: ["Seg", "Ter", "Qua", "Qui", "Sex", "Dom"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 5, minHits: 11 },
  { id: "quina", displayName: "Quina", emoji: "🪙", minNumbers: 5, maxNumbers: 15, totalNumbers: 80, startNumber: 1, drawCount: 5, drawDays: ["Seg", "Ter", "Qua", "Qui", "Sex", "Dom"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 10, minHits: 2 },
  { id: "lotomania", displayName: "Lotomania", emoji: "♾️", minNumbers: 50, maxNumbers: 50, totalNumbers: 100, startNumber: 0, drawCount: 20, drawDays: ["Seg", "Qua", "Sex"], drawTime: "21:00", isActive: true, gridCols: 10, minHits: 15 },
  { id: "duplasena", displayName: "Dupla Sena", emoji: "👑", minNumbers: 6, maxNumbers: 15, totalNumbers: 50, startNumber: 1, drawCount: 6, drawDays: ["Seg", "Qua", "Sex"], drawTime: "21:00", isActive: true, gridCols: 10, minHits: 3 },
  { id: "timemania", displayName: "Timemania", emoji: "⚽", minNumbers: 10, maxNumbers: 10, totalNumbers: 80, startNumber: 1, drawCount: 7, drawDays: ["Ter", "Qui", "Dom"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 10, minHits: 3 },
  { id: "diadesorte", displayName: "Dia de Sorte", emoji: "🍀", minNumbers: 7, maxNumbers: 15, totalNumbers: 31, startNumber: 1, drawCount: 7, drawDays: ["Seg", "Ter", "Qua", "Qui", "Sex", "Dom"], drawTime: "21:00", sundayDrawTime: "11:00", isActive: true, gridCols: 5, minHits: 4 },
  { id: "supersete", displayName: "Super Sete", emoji: "7️⃣", minNumbers: 7, maxNumbers: 7, totalNumbers: 10, startNumber: 0, drawCount: 7, drawDays: ["Seg", "Qua", "Sex"], drawTime: "21:00", isActive: true, gridCols: 5, minHits: 3 },
];

export const LOTTERY_IDS = LOTTERIES.map((l) => l.id);

/** Horário correto para um dia da semana (0=domingo), sempre em Brasília. */
export function getDrawTimeForWeekday(rule: LotteryRule, weekday: number): string {
  return weekday === 0 && rule.sundayDrawTime ? rule.sundayDrawTime : rule.drawTime;
}

export function getLotteryRule(lotteryId: string): LotteryRule | undefined {
  return LOTTERIES.find((l) => l.id === lotteryId);
}

export function getLotteryRules(): Record<string, LotteryRule> {
  const rules: Record<string, LotteryRule> = {};
  for (const l of LOTTERIES) rules[l.id] = l;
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
