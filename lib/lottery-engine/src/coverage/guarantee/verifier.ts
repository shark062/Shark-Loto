import { getLotteryRule } from "../../rules";
import { combinations, countHits, choose } from "../metrics";

export function verifyGuarantee(
  input: { lotteryId: string; tickets: number[][]; group: number[]; hits: number },
  options: { exhaustive?: boolean; sampleSize?: number; seed?: number } = {},
) {
  const rule = getLotteryRule(input.lotteryId);
  const failed = (mode: "exhaustive" | "sampled" = "exhaustive") => ({
    verified: false, mode, checkedDraws: 0, violated: [] as number[][],
  });
  if (!rule || !Array.isArray(input.group) || !Array.isArray(input.tickets) || input.tickets.length === 0) return failed();
  if (!Number.isInteger(input.hits) || input.hits < 1 || input.hits > rule.drawCount) return failed();

  const universeMax = rule.startNumber + rule.totalNumbers - 1;
  const group = [...input.group];
  if (new Set(group).size !== group.length ||
      group.some((number) => !Number.isInteger(number) || number < rule.startNumber || number > universeMax) ||
      group.length < rule.drawCount) return failed();

  for (const ticket of input.tickets) {
    if (!Array.isArray(ticket) || ticket.length < rule.minNumbers || ticket.length > rule.maxNumbers ||
        ticket.some((number) => !Number.isInteger(number) || number < rule.startNumber || number > universeMax) ||
        (input.lotteryId !== "supersete" && new Set(ticket).size !== ticket.length)) return failed();
  }

  const total = choose(group.length, rule.drawCount);
  // Uma aposta que contém todo o grupo prova a garantia para qualquer sorteio contido no grupo.
  if (input.tickets.some((ticket) => group.every((number) => ticket.includes(number)))) {
    return { verified: true, mode: "exhaustive" as const, checkedDraws: total, violated: [] as number[][] };
  }

  const exhaustive = options.exhaustive !== false && total <= 100_000;
  const targets: number[][] = [];
  if (exhaustive) {
    targets.push(...combinations(group, rule.drawCount, 100_000));
  } else {
    const size = Math.min(options.sampleSize ?? 20_000, total);
    const random = seededRandom(options.seed ?? 0x5a4b4c);
    const seen = new Set<string>();
    let attempts = 0;
    while (targets.length < size && attempts < size * 30) {
      attempts++;
      const draw = [...group];
      for (let i = draw.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [draw[i], draw[j]] = [draw[j], draw[i]];
      }
      const selected = draw.slice(0, rule.drawCount).sort((a, b) => a - b);
      const key = selected.join(",");
      if (!seen.has(key)) { seen.add(key); targets.push(selected); }
    }
  }

  const violated = targets.filter((draw) =>
    input.tickets.reduce((best, ticket) => Math.max(best, countHits(ticket, draw)), 0) < input.hits
  ).slice(0, 100);
  return {
    verified: exhaustive && targets.length === total && violated.length === 0,
    mode: exhaustive ? "exhaustive" as const : "sampled" as const,
    checkedDraws: targets.length,
    ...(exhaustive ? {} : { epsilon: 0.02, confidence: 0.95 }),
    violated,
  };
}

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
