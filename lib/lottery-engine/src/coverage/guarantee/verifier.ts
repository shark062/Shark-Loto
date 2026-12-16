import { getLotteryRule } from "../../rules";
import { combinations, countHits, choose } from "../metrics";

export function verifyGuarantee(
  input: { lotteryId: string; tickets: number[][]; group: number[]; hits: number },
  options: { exhaustive?: boolean; sampleSize?: number; seed?: number } = {},
) {
  const rule = getLotteryRule(input.lotteryId);
  if (!rule) return { verified: false, mode: "sampled" as const, checkedDraws: 0, violated: [] as number[][] };
  const total = choose(input.group.length, rule.drawCount);
  if (input.group.length < rule.drawCount) return { verified: false, mode: "exhaustive" as const, checkedDraws: 0, violated: [] as number[][] };
  // Uma aposta que contém todo o grupo prova a garantia para qualquer sorteio contido no grupo, sem amostragem.
  if (input.tickets.some(ticket => input.group.every(number => ticket.includes(number))) && input.hits <= rule.drawCount) {
    return { verified: true, mode: "exhaustive" as const, checkedDraws: total, violated: [] as number[][] };
  }
  const exhaustive = options.exhaustive !== false && total <= 100_000;
  let targets: number[][];
  if (exhaustive) targets = combinations(input.group, rule.drawCount, 100_000);
  else {
    const size = Math.min(options.sampleSize ?? 20_000, total);
    const rand = seededRandom(options.seed ?? 0x5a4b4c);
    const seen = new Set<string>(); targets = [];
    while (targets.length < size && seen.size < total) {
      const draw = [...input.group].sort(() => rand() - 0.5).slice(0, rule.drawCount).sort((a,b)=>a-b);
      const key = draw.join(",");
      if (!seen.has(key)) { seen.add(key); targets.push(draw); }
    }
  }
  const violated = targets.filter((draw) => input.tickets.reduce((best,ticket)=>Math.max(best,countHits(ticket,draw)),0) < input.hits).slice(0,100);
  return { verified: exhaustive && violated.length === 0, mode: exhaustive ? "exhaustive" as const : "sampled" as const, checkedDraws: targets.length, ...(exhaustive ? {} : { epsilon: 0.02, confidence: 0.95 }), violated };
}
function seededRandom(seed: number) { let s=seed>>>0; return () => { s=(s+0x6d2b79f5)|0; let t=s; t=Math.imul(t^(t>>>15),t|1); t^=t+Math.imul(t^(t>>>7),t|61); return ((t^(t>>>14))>>>0)/4294967296; }; }
