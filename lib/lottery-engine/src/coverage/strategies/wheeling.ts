import { getLotteryRule } from "../../rules";
import { buildFullWheel } from "../../wheeling";
import { verifyGuarantee } from "../guarantee/verifier";
import { getTicketCost } from "../directives";
import { pickGroup } from "./greedy";
import type { CoverageRequest, PortfolioResult } from "../types";
export function runWheeling(req:CoverageRequest):PortfolioResult{
 const start=Date.now(),rule=getLotteryRule(req.lotteryId);if(!rule)throw new Error("MODALITY_UNSUPPORTED:"+req.lotteryId);
 if(req.lotteryId!=="lotomania")throw new Error("Wheeling desta fase é exclusivo da Lotomania.");
 const group=pickGroup(req.lotteryId,50,req.seed??0x5a4b4c,req.group);
 if(group.length!==50)throw new Error("Lotomania wheeling exige grupo de exatamente 50 dezenas.");
 const hits=req.guarantee?.hits??15;
 const ticketCost=getTicketCost(req.lotteryId,50,req.ticketCost);
 const wheel=buildFullWheel(rule,{poolNumbers:group,gameSize:50,coverageStrength:Math.min(hits,50),maxGames:req.maxGames??10,ticketCost,budget:req.budget??(ticketCost*(req.maxGames??10))});
 const tickets=wheel.games.map(numbers=>({numbers,strategy:"wheeling",cost:ticketCost}));
 const proof=verifyGuarantee({lotteryId:req.lotteryId,tickets:tickets.map(t=>t.numbers),group,hits},{exhaustive:true});
 return {tickets,coverage:{unionCoverage:wheel.coveragePercent/100,guaranteedHits:proof.verified?rule.drawCount:null,coveredSubsets:wheel.coveredSubsets,totalSubsets:wheel.totalSubsets,meanPairOverlap:0},guaranteeProof:proof,cost:wheel.projectedCost,stopReason:proof.verified?"guaranteeMet":wheel.reason?.includes("orçamento")?"budget":"unsupported",fallbackUsed:false,diagnostics:{elapsedMs:Date.now()-start,iterations:0,seed:req.seed??0},message:proof.verified?undefined:"Nenhuma garantia de cobertura foi emitida. "+(wheel.reason??"Fechamento não gerado.")};
}
