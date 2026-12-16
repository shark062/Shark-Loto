import { getLotteryRule } from "../rules";
import { MODALITY_DIRECTIVES } from "./directives";
import { runGreedy, pickGroup, seededRandom } from "./strategies/greedy";
import { runSimulatedAnnealing } from "./strategies/simulatedAnnealing";
import { runWheeling } from "./strategies/wheeling";
import { runCartesianProduct } from "./strategies/cartesianProduct";
import { verifyGuarantee } from "./guarantee/verifier";
import type { CoverageRequest, CoverageStrategy, PortfolioResult } from "./types";

export const COVERAGE_STRATEGIES: Record<string, (request: CoverageRequest) => PortfolioResult> = {
  greedy: runGreedy,
  sa: runSimulatedAnnealing,
  wheeling: runWheeling,
  cartesian: runCartesianProduct,
  random: (req) => {
    const rule=getLotteryRule(req.lotteryId),dir=MODALITY_DIRECTIVES[req.lotteryId];
    if(!rule||!dir)throw new Error("MODALITY_UNSUPPORTED:"+req.lotteryId);
    const seed=req.seed??0x5a4b4c,rand=seededRandom(seed),group=pickGroup(req.lotteryId,req.groupSize??dir.recommendedGroupSize??rule.minNumbers,seed,req.group);
    const tickets=Array.from({length:Math.max(1,Math.min(req.maxGames??10,500))},()=>({numbers:[...group].sort(()=>rand()-.5).slice(0,rule.minNumbers).sort((a,b)=>a-b),strategy:"random",cost:req.ticketCost}));
    const hits=req.guarantee?.hits??dir.minGuarantee?.hits??rule.drawCount;
    const proof=verifyGuarantee({lotteryId:req.lotteryId,tickets:tickets.map(t=>t.numbers),group,hits},{exhaustive:true,seed});
    return {tickets,coverage:{unionCoverage:0,guaranteedHits:proof.verified?hits:null,coveredSubsets:0,totalSubsets:0,meanPairOverlap:0},guaranteeProof:proof,cost:tickets.reduce((s,t)=>s+t.cost,0),stopReason:"maxGames",fallbackUsed:false,diagnostics:{elapsedMs:0,iterations:tickets.length,seed},message:"Nenhuma garantia de cobertura foi emitida."};
  },
};

export function runCoverage(req: CoverageRequest): PortfolioResult {
  const rule=getLotteryRule(req.lotteryId),directive=MODALITY_DIRECTIVES[req.lotteryId];
  if(!rule||!directive)throw new Error("MODALITY_UNSUPPORTED:"+req.lotteryId);
  let strategy: CoverageStrategy=req.strategy??"auto";
  if(strategy==="auto")strategy=directive.defaultStrategy;
  if(strategy==="legacy")throw new Error("LEGACY_REQUESTED");
  if(!directive.allowedStrategies.includes(strategy as Exclude<CoverageStrategy,"auto">)) {
    if(req.strategy==="auto" && strategy==="sa" && COVERAGE_STRATEGIES.greedy) strategy="greedy";
    else throw new Error("STRATEGY_NOT_ALLOWED:"+strategy+" for "+req.lotteryId);
  }
  const run=COVERAGE_STRATEGIES[strategy];
  if(!run)throw new Error("STRATEGY_UNAVAILABLE:"+strategy);
  return run({...req,strategy});
}
