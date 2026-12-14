/**
 * Estratégia de jogo: objetivo (faixas × cravar), probabilidades EXATAS e
 * diversificação entre jogos.
 *
 * HONESTIDADE: toda probabilidade aqui é combinatória exata (hipergeométrica)
 * do formato da modalidade — não depende de histórico, frequência ou
 * qualquer "padrão". Nenhuma escolha de dezenas muda a probabilidade de um
 * jogo com a mesma quantidade de dezenas; o que muda a probabilidade é só a
 * QUANTIDADE de dezenas (e a quantidade de jogos). O objetivo (faixas/cravar)
 * orienta a CONSTRUÇÃO dos jogos (pesos, lógicas, sobreposição), nunca a
 * probabilidade — ver engine.ts.
 *
 * Formatos que não são hipergeométricos degradam com honestidade:
 * - Super Sete: 7 colunas independentes (dígitos podem repetir) — as
 *   funções de probabilidade retornam null em vez de um número inventado.
 * - Lotomania: a faixa de 0 acertos também premia, então ela entra na
 *   probabilidade de "alguma faixa".
 * - Dupla Sena: probabilidade por sorteio (são dois sorteios por concurso).
 * - Timemania/Dia de Sorte: sem contar time do coração / mês da sorte.
 */
import type { LotteryRule } from "./rules";

/**
 * Objetivo do jogo:
 * - "faixas": mirar as faixas de premiação (ex.: Lotofácil 15 dezenas,
 *   faixas de 11 a 15 acertos).
 * - "cravar": cobrir TODAS as dezenas sorteadas dentro do jogo (ex.:
 *   Lotofácil 19 dezenas — só paga o prêmio máximo se as 15 sorteadas
 *   estiverem dentro das 19).
 */
export type GameObjective = "faixas" | "cravar";

// ── Combinatória sem overflow ────────────────────────────────────────────────
// C(100, 50) ≈ 1e29 estoura o inteiro exato do float (2^53 ≈ 9e15) e
// fatoriais estouram de vez. Por isso tudo aqui é produto/soma de razões
// e logaritmos — nunca fatorial direto.

/** log de C(n, k), somando logaritmos termo a termo. -Infinity se inválido. */
function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  const kk = Math.min(k, n - k);
  let acc = 0;
  for (let i = 1; i <= kk; i++) {
    acc += Math.log(n - kk + i) - Math.log(i);
  }
  return acc;
}

/**
 * P(exatamente `hits` acertos) escolhendo `chosen` dezenas num universo de
 * `totalNumbers` com `drawCount` sorteadas — PMF hipergeométrica exata:
 * C(drawCount, hits) · C(totalNumbers − drawCount, chosen − hits) /
 * C(totalNumbers, chosen).
 * Super Sete retorna null (colunas independentes, formato não hipergeométrico).
 */
export function probabilityExactlyHits(
  rule: LotteryRule,
  chosen: number,
  hits: number,
): number | null {
  if (rule.id === "supersete") return null;
  const n = rule.totalNumbers;
  const k = rule.drawCount;
  const c = Math.max(0, Math.min(Math.floor(chosen), n));
  const logP = logChoose(k, hits) + logChoose(n - k, c - hits) - logChoose(n, c);
  if (!Number.isFinite(logP)) return 0;
  return Math.exp(logP);
}

/**
 * P(acertos >= minHits) — probabilidade de cair em alguma faixa de
 * premiação (padrão: a menor faixa da modalidade, rule.minHits).
 * Lotomania: soma também P(0 acertos), que é faixa premiada.
 * Super Sete: null.
 */
export function probabilityAtLeastHits(
  rule: LotteryRule,
  chosen: number,
  minHits: number = rule.minHits,
  secondaryChosen = 2,
): number | null {
  if (rule.id === "supersete") return null;
  if (rule.id === "maismilionaria" && rule.secondaryMatrix) {
    const secondary = rule.secondaryMatrix;
    if (!Number.isInteger(secondaryChosen) || secondaryChosen < secondary.minNumbers || secondaryChosen > secondary.maxNumbers) return null;
    const denominator = logChoose(secondary.totalNumbers, secondaryChosen);
    const pTrevos = (hits: number) => {
      const logP = logChoose(secondary.drawCount, hits) +
        logChoose(secondary.totalNumbers - secondary.drawCount, secondaryChosen - hits) - denominator;
      return Number.isFinite(logP) ? Math.exp(logP) : 0;
    };
    const maxHits = Math.min(rule.drawCount, Math.floor(chosen));
    let joint = 0;
    for (let numberHits = 0; numberHits <= maxHits; numberHits++) {
      const pNumbers = probabilityExactlyHits(rule, chosen, numberHits) ?? 0;
      for (let trevoHits = 0; trevoHits <= secondary.drawCount; trevoHits++) {
        const wins = numberHits >= 6 ||
          (numberHits >= 2 && trevoHits >= 1);
        if (wins) joint += pNumbers * pTrevos(trevoHits);
      }
    }
    return Math.min(joint, 1);
  }
  const c = Math.max(0, Math.min(Math.floor(chosen), rule.totalNumbers));
  const maxHits = Math.min(rule.drawCount, c);
  let p = 0;
  for (let h = Math.max(0, minHits); h <= maxHits; h++) {
    p += probabilityExactlyHits(rule, c, h) ?? 0;
  }
  // Lotomania premia também quem acerta ZERO dezenas (faixa real da Caixa).
  if (rule.id === "lotomania" && minHits > 0) {
    p += probabilityExactlyHits(rule, c, 0) ?? 0;
  }
  return Math.min(p, 1);
}

/**
 * P(todas as dezenas sorteadas estarem dentro do jogo) =
 * C(chosen, drawCount) / C(totalNumbers, drawCount), calculado como produto
 * iterativo de razões ∏ (chosen − i)/(totalNumbers − i) — sem overflow.
 * chosen < drawCount → 0 (impossível cobrir). Super Sete → null.
 */
export function probabilityCoverAllDrawn(
  rule: LotteryRule,
  chosen: number,
  secondaryChosen = 2,
): number | null {
  if (rule.id === "supersete") return null;
  if (rule.id === "maismilionaria" && rule.secondaryMatrix) {
    const secondary = rule.secondaryMatrix;
    if (!Number.isInteger(secondaryChosen) || secondaryChosen < secondary.minNumbers || secondaryChosen > secondary.maxNumbers) return null;
    const main = probabilityCoverAllDrawn({ ...rule, id: "maismilionaria-main", secondaryMatrix: undefined }, chosen);
    const trevos = (secondaryChosen * (secondaryChosen - 1)) /
      (secondary.totalNumbers * (secondary.totalNumbers - 1));
    return main === null ? null : main * trevos;
  }
  const c = Math.floor(chosen);
  if (c < rule.drawCount) return 0;
  if (c >= rule.totalNumbers) return 1;
  let p = 1;
  for (let i = 0; i < rule.drawCount; i++) {
    p *= (c - i) / (rule.totalNumbers - i);
  }
  return p;
}

/**
 * Probabilidade do objetivo para um jogo com `chosen` dezenas, com o
 * "1 em N" correspondente e uma nota honesta quando o formato exige
 * ressalva. probability/oneIn são null quando não calculável (Super Sete)
 * ou impossível (cravar com menos dezenas que as sorteadas).
 */
export function objectiveProbability(
  rule: LotteryRule,
  objective: GameObjective,
  chosen: number,
  secondaryChosen = 2,
): { probability: number | null; oneIn: number | null; note: string | null } {
  const notes: string[] = [];
  if (rule.id === "supersete") {
    notes.push(
      "Probabilidade não calculável neste formato: no Super Sete cada coluna é sorteada de forma independente.",
    );
  } else if (rule.id === "maismilionaria") {
    notes.push("Probabilidade conjunta das duas matrizes: 6 dezenas de 50 e 2 trevos sorteados entre os trevos escolhidos.");
    if (secondaryChosen < 2 || secondaryChosen > 6) notes.push("Selecione de 2 a 6 trevos para calcular a probabilidade.");
  } else if (rule.id === "duplasena") {
    notes.push("Probabilidade por sorteio — a Dupla Sena tem dois sorteios por concurso.");
  } else if (rule.id === "timemania") {
    notes.push("Sem contar o time do coração.");
  } else if (rule.id === "diadesorte") {
    notes.push("Sem contar o mês da sorte.");
  } else if (rule.id === "lotomania" && objective === "faixas") {
    notes.push("Inclui a faixa de 0 acertos, que também premia na Lotomania.");
  }

  const probability =
    objective === "faixas"
      ? probabilityAtLeastHits(rule, chosen, rule.minHits, secondaryChosen)
      : probabilityCoverAllDrawn(rule, chosen, secondaryChosen);

  if (objective === "cravar" && probability === 0) {
    notes.push(
      `Com menos de ${rule.drawCount} dezenas é impossível cobrir todas as sorteadas.`,
    );
  }

  return {
    probability,
    oneIn: probability !== null && probability > 0 ? 1 / probability : null,
    note: notes.length > 0 ? notes.join(" ") : null,
  };
}

/**
 * Formata a probabilidade como "1 em N" em pt-BR:
 * "1 em 843", "1 em 3.268.760". Probabilidade alta vira decimal legível:
 * "1 em 4,2". Probabilidade 0/inválida → "—" (nunca um número inventado).
 */
export function formatOneIn(probability: number): string {
  if (!Number.isFinite(probability) || probability <= 0) return "—";
  const oneIn = 1 / probability;
  if (oneIn < 10) {
    const rounded = Math.round(oneIn * 10) / 10;
    const text = Number.isInteger(rounded)
      ? String(rounded)
      : rounded.toFixed(1).replace(".", ",");
    return `1 em ${text}`;
  }
  return `1 em ${Math.round(oneIn).toLocaleString("pt-BR")}`;
}

/**
 * Faixa de dezenas recomendada para o objetivo (orientação de construção,
 * não promessa): faixas usa o tamanho padrão da modalidade; cravar pede
 * pelo menos uma dezena a mais que o padrão, até o máximo da modalidade
 * (Lotofácil: 16–20; modalidades de tamanho fixo usam o universo inteiro
 * como teto teórico).
 */
export function recommendedRange(
  rule: LotteryRule,
  objective: GameObjective,
): { min: number; max: number } {
  if (objective === "faixas") {
    return { min: rule.minNumbers, max: rule.minNumbers };
  }
  return {
    min: Math.min(rule.minNumbers + 1, rule.totalNumbers),
    max: rule.maxNumbers > rule.minNumbers ? rule.maxNumbers : rule.totalNumbers,
  };
}

/**
 * Teto de interseção par a par entre dois jogos do mesmo tamanho:
 * ceil(gameSize² / totalNumbers), limitado ao tamanho do jogo e nunca
 * abaixo da interseção mínima geometricamente possível
 * (max(0, 2·gameSize − totalNumbers)).
 *
 * É a interseção esperada entre dois jogos aleatórios
 * (gameSize²/universo) arredondada para cima, SEM folga extra: a versão
 * anterior somava +1 e o teto virava enfeite — numa leva de 10 jogos de
 * 15 dezenas da Lotofácil a sobreposição média medida era 9,3 (quase o
 * acaso puro, 9,0) com o mesmo núcleo repetido em quase todos os jogos.
 * Diversificar de verdade é ficar ABAIXO do acaso, equilibrando o uso
 * de cada dezena ao longo da leva (ver selectDiversified e o motor).
 * Quando o teto é inviável para a leva pedida (muitos jogos grandes),
 * quem seleciona relaxa de 1 em 1 — nunca trava.
 * Ex.: Lotofácil 15/25 → 9; 19/25 → 15; Mega-Sena 6/60 → 1.
 */
export function overlapCap(totalNumbers: number, gameSize: number): number {
  if (totalNumbers <= 0 || gameSize <= 0) return Math.max(0, gameSize);
  const expected = Math.ceil((gameSize * gameSize) / totalNumbers);
  const minPossible = Math.max(0, 2 * gameSize - totalNumbers);
  return Math.min(gameSize, Math.max(minPossible, expected));
}

/** Interseção entre dois jogos (dezenas distintas em comum). */
export function gameOverlap(a: number[], b: number[]): number {
  const setA = new Set(a);
  let count = 0;
  for (const n of new Set(b)) if (setA.has(n)) count++;
  return count;
}

/**
 * Seleção diversificada com EQUILÍBRIO DE COBERTURA da leva.
 *
 * A versão anterior percorria os candidatos na ordem do ranking e aceitava
 * quem respeitasse o teto — e o ranking por fitness concentra: os jogos
 * "mais bem construídos" compartilham o mesmo núcleo de dezenas fortes,
 * então a leva saía com as mesmas dezenas repetidas (medido: 16 e 23 em
 * 9 de 10 jogos, dezena 09 em 1 só). Agora, a cada vaga da leva, vence o
 * candidato com melhor equilíbrio entre:
 * - posição no ranking recebido (construção continua contando);
 * - ganho de cobertura: dezenas ainda pouco usadas na leva valem mais
 *   (utilidade marginal 1/(1+uso) — dezena abandonada puxa o jogo);
 * - sobreposição média contra os já escolhidos (penalizada).
 * O teto de sobreposição par a par continua valendo; se nenhum candidato
 * restante respeitar o teto, ele relaxa de 1 em 1 — nunca trava e nunca
 * devolve duplicata exata havendo alternativa.
 *
 * Diversificar NÃO muda a probabilidade de cada jogo; só organiza a
 * cobertura do conjunto para não apostar várias vezes no mesmo núcleo.
 */
export function selectDiversified<T>(
  items: T[],
  count: number,
  getNumbers: (item: T) => number[],
  cap: number,
): T[] {
  if (count <= 0 || items.length === 0) return [];
  const candidates = items.map((item, index) => {
    const numbers = [...new Set(getNumbers(item))];
    return {
      item,
      index,
      numbers,
      key: [...numbers].sort((a, b) => a - b).join(","),
    };
  });
  const selected: T[] = [];
  const selectedNumbers: number[][] = [];
  const usedKeys = new Set<string>();
  const usage = new Map<number, number>();
  const universeSize = new Set(candidates.flatMap((c) => c.numbers)).size;
  const avgGameSize =
    candidates.reduce((s, c) => s + c.numbers.length, 0) /
    Math.max(candidates.length, 1);
  const avgFinalUsage = (count * avgGameSize) / Math.max(universeSize, 1);
  const maxOverlap = Math.max(...candidates.map((c) => c.numbers.length), 0);

  while (selected.length < count) {
    let best: (typeof candidates)[number] | null = null;
    let bestScore = -Infinity;
    // Teto vigente; relaxa de 1 em 1 só quando ninguém mais cabe nele.
    for (let effectiveCap = cap; effectiveCap <= maxOverlap && !best; effectiveCap++) {
      for (const cand of candidates) {
        if (usedKeys.has(cand.key)) continue;
        const overlaps = selectedNumbers.map((sel) => gameOverlap(sel, cand.numbers));
        if (overlaps.some((ov) => ov > effectiveCap)) continue;
        const rankScore = 1 - cand.index / Math.max(candidates.length, 1);
        const coverageGain =
          cand.numbers.length === 0
            ? 0
            : -cand.numbers.reduce((s, n) => s + (usage.get(n) ?? 0), 0) /
              cand.numbers.length /
              Math.max(avgFinalUsage, 1);
        const meanOverlapRatio =
          overlaps.length === 0 || cand.numbers.length === 0
            ? 0
            : overlaps.reduce((a, b) => a + b, 0) /
              overlaps.length /
              cand.numbers.length;
        const score =
          0.2 * rankScore + 1.2 * coverageGain - 0.5 * meanOverlapRatio -
          0.6 * (overlaps.length ? Math.max(...overlaps) / Math.max(cand.numbers.length, 1) : 0);
        if (score > bestScore) {
          bestScore = score;
          best = cand;
        }
      }
    }
    if (!best) break;
    selected.push(best.item);
    selectedNumbers.push(best.numbers);
    usedKeys.add(best.key);
    for (const n of best.numbers) usage.set(n, (usage.get(n) ?? 0) + 1);
  }

  // Último recurso: só duplicatas exatas restaram e ainda falta jogo.
  // (Não acontece com candidatos deduplicados dos motores; existe para
  // nunca devolver menos jogos do que o pedido por falta de alternativa.)
  if (selected.length < count) {
    for (const item of items) {
      if (selected.length >= count) break;
      if (!selected.includes(item)) selected.push(item);
    }
  }
  return selected;
}
