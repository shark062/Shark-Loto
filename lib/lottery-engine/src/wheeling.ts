import type { LotteryRule } from "./rules";

export interface FullWheelOptions {
  poolNumbers: number[];
  gameSize: number;
  coverageStrength: number;
  maxGames: number;
  ticketCost: number;
  budget: number;
}

export interface FullWheelResult {
  generated: boolean;
  reason: string | null;
  games: number[][];
  poolNumbers: number[];
  gameSize: number;
  coverageStrength: number;
  requiredGames: number;
  generatedGames: number;
  ticketCost: number;
  projectedCost: number;
  budget: number;
  coveredSubsets: number;
  totalSubsets: number;
  coveragePercent: number;
  coverageMultiplicity: number;
  guarantee: string;
}

function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  const size = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= size; i++) {
    result = (result * (n - size + i)) / i;
    if (!Number.isSafeInteger(Math.round(result)) || result > Number.MAX_SAFE_INTEGER) {
      return Number.POSITIVE_INFINITY;
    }
  }
  return Math.round(result);
}

function combinations(values: number[], size: number): number[][] {
  const result: number[][] = [];
  const current: number[] = [];
  const visit = (start: number) => {
    if (current.length === size) {
      result.push([...current]);
      return;
    }
    const remaining = size - current.length;
    for (let index = start; index <= values.length - remaining; index++) {
      current.push(values[index]);
      visit(index + 1);
      current.pop();
    }
  };
  visit(0);
  return result;
}

/**
 * Gera um fechamento completo (full wheel): cada subconjunto de tamanho t
 * do pool aparece em pelo menos um jogo. Se custo/limite não comportar o
 * fechamento integral, não devolve uma carteira parcial como se fosse
 * cobertura garantida.
 */
export function buildFullWheel(rule: LotteryRule, options: FullWheelOptions): FullWheelResult {
  const pool = [...new Set(options.poolNumbers)]
    .filter((number) => Number.isInteger(number) &&
      number >= rule.startNumber &&
      number < rule.startNumber + rule.totalNumbers)
    .sort((a, b) => a - b);
  const gameSize = Math.floor(options.gameSize);
  const strength = Math.floor(options.coverageStrength);
  const maxGames = Math.floor(options.maxGames);
  const ticketCost = options.ticketCost;
  const budget = options.budget;

  const invalid = (reason: string): FullWheelResult => ({
    generated: false, reason, games: [], poolNumbers: pool, gameSize, coverageStrength: strength,
    requiredGames: 0, generatedGames: 0, ticketCost, projectedCost: 0, budget,
    coveredSubsets: 0, totalSubsets: 0, coveragePercent: 0, coverageMultiplicity: 0,
    guarantee: "Nenhuma garantia de cobertura foi emitida.",
  });

  if (rule.id === "supersete") {
    return invalid("Fechamento combinatório não se aplica ao Super Sete: as sete colunas são independentes e permitem repetição.");
  }
  if (pool.length !== options.poolNumbers.length) {
    return invalid("O pool contém dezenas duplicadas ou fora do universo da modalidade.");
  }
  if (pool.length < 2 || gameSize < rule.minNumbers || gameSize > rule.maxNumbers || gameSize > pool.length) {
    return invalid(`O tamanho do jogo deve respeitar o intervalo permitido pela modalidade (${rule.minNumbers} a ${rule.maxNumbers}) e não pode superar o pool.`);
  }
  if (strength < 1 || strength > gameSize) {
    return invalid("A força de cobertura deve ficar entre 1 e o tamanho do jogo.");
  }
  if (maxGames < 1 || maxGames > 5000) {
    return invalid("O limite deve ficar entre 1 e 5.000 jogos.");
  }
  if (!Number.isFinite(ticketCost) || ticketCost <= 0 || !Number.isFinite(budget) || budget < 0) {
    return invalid("Informe custo unitário positivo e orçamento não negativo.");
  }

  const requiredGames = choose(pool.length, gameSize);
  const totalSubsets = choose(pool.length, strength);
  const coverageMultiplicity = choose(pool.length - strength, gameSize - strength);
  const projectedCost = requiredGames * ticketCost;
  if (!Number.isFinite(requiredGames) || requiredGames > maxGames) {
    return {
      ...invalid("O fechamento completo ultrapassa o limite de jogos; nenhuma carteira parcial foi gerada."),
      requiredGames, projectedCost, totalSubsets, coverageMultiplicity,
    };
  }
  if (projectedCost > budget) {
    return {
      ...invalid("O fechamento completo ultrapassa o orçamento informado; nenhuma carteira parcial foi gerada."),
      requiredGames, projectedCost, totalSubsets, coverageMultiplicity,
    };
  }

  const games = combinations(pool, gameSize);
  return {
    generated: true,
    reason: null,
    games,
    poolNumbers: pool,
    gameSize,
    coverageStrength: strength,
    requiredGames,
    generatedGames: games.length,
    ticketCost,
    projectedCost,
    budget,
    coveredSubsets: totalSubsets,
    totalSubsets,
    coveragePercent: 100,
    coverageMultiplicity,
    guarantee: `Cobertura completa: cada subconjunto de ${strength} dezenas do pool aparece em exatamente ${coverageMultiplicity} jogo(s) da carteira.`,
  };
}
