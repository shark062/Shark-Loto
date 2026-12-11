/**
 * Fechamento (wheeling) — cobertura matemática de um grupo de dezenas.
 *
 * O usuário escolhe um GRUPO (pool) de v dezenas e uma garantia:
 * "se pelo menos m das sorteadas caírem no meu grupo, pelo menos um
 * jogo acerta t ou mais". Os jogos têm o tamanho padrão da modalidade
 * (k dezenas, todas dentro do grupo).
 *
 * Como funciona: o universo a cobrir é todo subconjunto S do grupo com
 * |S| = m (as formas de m sorteadas caírem no grupo). Um jogo G cobre S
 * quando |G ∩ S| >= t. Cobertura gulosa (set cover) escolhe, a cada
 * rodada, o jogo que cobre mais subconjuntos ainda descobertos, até
 * cobrir tudo ou atingir o limite de jogos. A garantia é VERIFICADA por
 * exaustão sobre o universo — se o limite de jogos não bastar, o
 * resultado diz honestamente qual garantia o conjunto realmente entrega
 * (pior caso do melhor jogo), sem prometer o que não cobre.
 *
 * HONESTIDADE: fechamento organiza cobertura — NÃO aumenta a chance de
 * as sorteadas caírem no grupo nem a probabilidade de qualquer
 * combinação. A probabilidade da condição (m sorteadas no grupo) é
 * combinatória exata e vai junto no resultado.
 */
import { getLotteryRule, type LotteryRule } from "./rules";
import { probabilityExactlyHits } from "./strategy";

export interface WheelInput {
  /** Grupo de dezenas escolhido (pool). */
  pool: number[];
  /** Dezenas por jogo (padrão: tamanho padrão da modalidade). */
  gameSize: number;
  /** Garantia desejada: pelo menos um jogo com >= guaranteeHits acertos. */
  guaranteeHits: number;
  /** Condição: pelo menos conditionHits sorteadas dentro do grupo. */
  conditionHits: number;
  /** Limite de jogos do conjunto. */
  maxGames: number;
}

export interface WheelResult {
  games: number[][];
  pool: number[];
  gameSize: number;
  /** Garantia pedida. */
  guaranteeHits: number;
  conditionHits: number;
  /** true quando a garantia pedida foi verificada por exaustão. */
  guaranteed: boolean;
  /**
   * Garantia realmente entregue (pior caso verificado): se conditionHits
   * sorteadas caírem no grupo, algum jogo acerta pelo menos isto.
   * Igual a guaranteeHits quando guaranteed.
   */
  deliveredGuarantee: number;
  /** Subconjuntos da condição cobertos / total (verificação exaustiva). */
  coveredSubsets: number;
  totalSubsets: number;
}

const MAX_UNIVERSE = 120_000;
const MAX_CANDIDATES = 20_000;

function binomial(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  const kk = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= kk; i++) result = (result * (n - kk + i)) / i;
  return Math.round(result);
}

function combinationsOfSize(items: number[], size: number): number[][] {
  const out: number[][] = [];
  const idx = Array.from({ length: size }, (_, i) => i);
  if (size < 0 || size > items.length) return out;
  if (size === 0) return [[]];
  for (;;) {
    out.push(idx.map((i) => items[i]));
    let i = size - 1;
    while (i >= 0 && idx[i] === items.length - size + i) i--;
    if (i < 0) break;
    idx[i]++;
    for (let j = i + 1; j < size; j++) idx[j] = idx[j - 1] + 1;
  }
  return out;
}

function popcount32(x: number): number {
  x = x - ((x >> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >> 2) & 0x33333333);
  return (((x + (x >> 4)) & 0x0f0f0f0f) * 0x01010101) >> 24;
}

/**
 * Monta o fechamento. Devolve { error } com mensagem honesta quando os
 * parâmetros não permitem cobertura verificável (grupo grande demais
 * para exaustão, garantia impossível etc.).
 */
export function buildWheel(
  input: WheelInput,
): WheelResult | { error: string } {
  const pool = [...new Set(input.pool.map(Number))].sort((a, b) => a - b);
  const v = pool.length;
  const k = Math.floor(input.gameSize);
  const t = Math.floor(input.guaranteeHits);
  const m = Math.floor(input.conditionHits);
  const maxGames = Math.max(1, Math.floor(input.maxGames));

  if (v <= k) return { error: "O grupo precisa ter mais dezenas que o tamanho do jogo." };
  if (k < 1) return { error: "Tamanho de jogo inválido." };
  if (t < 1 || t > k) return { error: "A garantia não pode passar do tamanho do jogo." };
  if (m < t || m > v) {
    return { error: "A condição (sorteadas no grupo) precisa ser pelo menos a garantia e no máximo o tamanho do grupo." };
  }
  if (v > 30) return { error: "Grupo grande demais para verificar a garantia (máximo 30 dezenas)." };

  const universe = combinationsOfSize(
    Array.from({ length: v }, (_, i) => i),
    m,
  );
  if (universe.length > MAX_UNIVERSE) {
    return {
      error:
        `Combinações demais para verificar a garantia (${universe.length.toLocaleString("pt-BR")}). ` +
        "Reduza o grupo ou aumente a condição.",
    };
  }
  const candidates = combinationsOfSize(
    Array.from({ length: v }, (_, i) => i),
    k,
  );
  if (candidates.length > MAX_CANDIDATES) {
    return {
      error:
        `Jogos candidatos demais (${candidates.length.toLocaleString("pt-BR")}). ` +
        "Reduza o grupo para montar o fechamento.",
    };
  }

  const maskOf = (indices: number[]) =>
    indices.reduce((mask, i) => mask | (1 << i), 0);
  const universeMasks = universe.map(maskOf);
  const candidateMasks = candidates.map(maskOf);
  const words = Math.ceil(universeMasks.length / 32);

  // Cobertura de cada candidato como bitset (palavras de 32 bits) sobre
  // o universo. Quando m - t é pequeno, enumera os S cobertos pelo
  // complemento: |G ∩ S| >= t  <=>  |excluídos ∩ S| <= m - t — muito
  // mais barato que testar candidato × universo inteiro.
  const universeIndex = new Map<number, number>();
  universeMasks.forEach((mask, i) => universeIndex.set(mask, i));
  const slack = m - t;
  const coverage: Uint32Array[] = candidates.map((gameIdx, c) => {
    const bits = new Uint32Array(words);
    const gameSet = new Set(gameIdx);
    const excluded = Array.from({ length: v }, (_, i) => i).filter(
      (i) => !gameSet.has(i),
    );
    let enumCount = 0;
    for (let i = 0; i <= Math.min(slack, excluded.length); i++) {
      enumCount += binomial(excluded.length, i) * binomial(k, m - i);
    }
    if (enumCount < universeMasks.length / 2) {
      for (let i = 0; i <= Math.min(slack, excluded.length); i++) {
        for (const fromExcluded of combinationsOfSize(excluded, i)) {
          for (const fromGame of combinationsOfSize(gameIdx, m - i)) {
            const idx = universeIndex.get(maskOf([...fromExcluded, ...fromGame]));
            if (idx != null) bits[idx >> 5] |= 1 << (idx & 31);
          }
        }
      }
    } else {
      const g = candidateMasks[c];
      for (let sIdx = 0; sIdx < universeMasks.length; sIdx++) {
        if (popcount32(g & universeMasks[sIdx]) >= t) {
          bits[sIdx >> 5] |= 1 << (sIdx & 31);
        }
      }
    }
    return bits;
  });

  const coveredWords = new Uint32Array(words);
  const chosen: number[] = [];
  const used = new Set<number>();
  let coveredCount = 0;

  while (coveredCount < universeMasks.length && chosen.length < maxGames) {
    // Só palavras ainda com subconjuntos descobertos entram na conta.
    const openWords: number[] = [];
    for (let w = 0; w < words; w++) {
      const full =
        w === words - 1 && universeMasks.length % 32 !== 0
          ? (1 << (universeMasks.length % 32)) - 1
          : 0xffffffff;
      if ((coveredWords[w] & full) !== full) openWords.push(w);
    }
    let bestIdx = -1;
    let bestGain = 0;
    for (let c = 0; c < candidates.length; c++) {
      if (used.has(c)) continue;
      const bits = coverage[c];
      let gain = 0;
      for (const w of openWords) {
        gain += popcount32(bits[w] & ~coveredWords[w]);
      }
      if (gain > bestGain) {
        bestGain = gain;
        bestIdx = c;
      }
    }
    if (bestIdx < 0 || bestGain === 0) break;
    used.add(bestIdx);
    chosen.push(bestIdx);
    const bits = coverage[bestIdx];
    for (let w = 0; w < words; w++) coveredWords[w] |= bits[w];
    coveredCount += bestGain;
  }

  const guaranteed = coveredCount >= universeMasks.length;

  const games = chosen.map((c) => candidates[c].map((i) => pool[i]));
  const coveredSubsets = coveredCount;

  // Garantia realmente entregue: pior caso, sobre todo S com |S| = m,
  // do melhor acerto entre os jogos escolhidos. Verificação exaustiva.
  let delivered = t;
  if (!guaranteed) {
    delivered = 0;
    let worst = Infinity;
    for (const sMask of universeMasks) {
      let best = 0;
      for (const c of chosen) {
        const hits = popcount32(candidateMasks[c] & sMask);
        if (hits > best) best = hits;
      }
      if (best < worst) worst = best;
    }
    delivered = chosen.length > 0 ? worst : 0;
  }

  return {
    games,
    pool,
    gameSize: k,
    guaranteeHits: t,
    conditionHits: m,
    guaranteed,
    deliveredGuarantee: delivered,
    coveredSubsets,
    totalSubsets: universeMasks.length,
  };
}

/**
 * Probabilidade EXATA da condição do fechamento: pelo menos
 * conditionHits das sorteadas caírem dentro do grupo de poolSize
 * dezenas. null quando não calculável (Super Sete).
 */
export function wheelConditionProbability(
  rule: LotteryRule,
  poolSize: number,
  conditionHits: number,
): number | null {
  if (rule.id === "supersete") return null;
  let p = 0;
  const maxHits = Math.min(rule.drawCount, poolSize);
  for (let h = conditionHits; h <= maxHits; h++) {
    p += probabilityExactlyHits(rule, poolSize, h) ?? 0;
  }
  return Math.min(p, 1);
}

/** Texto da garantia em linguagem simples, para a tela. */
export function wheelGuaranteeText(
  lotteryId: string,
  result: WheelResult,
): string {
  const rule = getLotteryRule(lotteryId);
  const name = rule?.displayName ?? lotteryId;
  const base =
    `Se ${result.conditionHits} das sorteadas da ${name} estiverem no seu ` +
    `grupo de ${result.pool.length} dezenas, pelo menos 1 dos ` +
    `${result.games.length} jogos acerta ${result.deliveredGuarantee} ou mais.`;
  return result.guaranteed
    ? `${base} Garantia verificada em todas as ${result.totalSubsets.toLocaleString("pt-BR")} combinações da condição.`
    : `${base} Atenção: com o limite de jogos não deu para garantir ` +
        `${result.guaranteeHits} acertos — a garantia real do conjunto é ` +
        `${result.deliveredGuarantee} (cobertura de ${result.coveredSubsets.toLocaleString("pt-BR")} ` +
        `de ${result.totalSubsets.toLocaleString("pt-BR")} combinações).`;
}
