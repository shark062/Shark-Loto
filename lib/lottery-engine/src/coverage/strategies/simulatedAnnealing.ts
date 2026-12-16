import { getLotteryRule } from "../../rules";
import { countHits, combinations } from "../metrics";
import { verifyGuarantee } from "../guarantee/verifier";
import { MODALITY_DIRECTIVES } from "../directives";
import { pickGroup, runGreedy, seededRandom } from "./greedy";
import type { CoverageRequest, PortfolioResult, CoverageTicket } from "../types";
export function runSimulatedAnnealing(req:CoverageRequest):PortfolioResult{
 const start=Date.now(),seed=req.seed??0x5a4b4c,rand=seededRandom(seed^0x7f4a7c15),rule=getLotteryRule(req.lotteryId),dir=MODALITY_DIRECTIVES[req.lotteryId];
 if(!rule||!dir)throw new Error("MODALITY_UNSUPPORTED:"+req.lotteryId);
 if(req.lotteryId!=="lotofacil"&&req.lotteryId!=="lotinha")throw new Error("SA só é permitida para Lotofácil e Lotinha.");
 const ticketSize=req.ticketSize??rule.minNumbers;
 const group=pickGroup(req.lotteryId,Math.max(req.groupSize??18,ticketSize),seed,req.group),maxGames=Math.max(1,Math.min(req.maxGames??10,500)),initial=runGreedy({...req,strategy:"greedy",ticketSize,maxGames,group});
 let current=initial.tickets.map(t=>({...t,numbers:[...t.numbers]}));
 const seen=new Set(current.map(t=>t.numbers.join(",")));
 let fillAttempts=0;
 while(current.length<maxGames&&fillAttempts<maxGames*100){
  fillAttempts++;
  const numbers=[...group].sort(()=>rand()-.5).slice(0,ticketSize).sort((a,b)=>a-b),key=numbers.join(",");
  if(!seen.has(key)){seen.add(key);current.push({numbers,strategy:"sa",cost:req.ticketCost});}
 }
 let best=current.map(t=>({...t,numbers:[...t.numbers]}));
 const targets=combinations(group,rule.drawCount,50000),threshold=req.guarantee?.hits??11,score=(p:CoverageTicket[])=>targets.reduce((s,d)=>s+Number(p.some(t=>countHits(t.numbers,d)>=threshold)),0);
 let currentScore=score(current),bestScore=currentScore,temp=1,iterations=0;
 const timeoutMs=Math.max(0,Math.min(req.timeoutMs??dir.timeoutMs,dir.timeoutMs));
 while(iterations<dir.maxIterations&&temp>0.01&&Date.now()-start<timeoutMs&&bestScore<targets.length){
  iterations++;if(!current.length)break;const slot=Math.floor(rand()*current.length),proposal=current.map(t=>({...t,numbers:[...t.numbers]}));
  proposal[slot]={...proposal[slot],numbers:[...group].sort(()=>rand()-.5).slice(0,ticketSize).sort((a,b)=>a-b),strategy:"sa"};
  const next=score(proposal),delta=next-currentScore;if(delta>=0||rand()<Math.exp(delta/Math.max(temp,1e-9))){current=proposal;currentScore=next;}if(next>bestScore){best=proposal;bestScore=next;}temp*=.9995;
 }
 const hits=req.guarantee?.hits??13,proof=verifyGuarantee({lotteryId:req.lotteryId,tickets:best.map(t=>t.numbers),group,hits},{exhaustive:true,seed});
 const elapsed=Date.now()-start,stopReason:PortfolioResult["stopReason"]=elapsed>=timeoutMs?"timeout":iterations>=dir.maxIterations?"iterations":proof.verified?"guaranteeMet":"maxGames";
 const ticketUnion=new Set(best.flatMap(ticket=>ticket.numbers));
 const unionCovered=targets.filter(draw=>draw.every(number=>ticketUnion.has(number))).length;
 let overlap=0,pairs=0;for(let i=0;i<best.length;i++)for(let j=i+1;j<best.length;j++){overlap+=countHits(best[i].numbers,best[j].numbers);pairs++;}
 return {tickets:best,coverage:{unionCoverage:targets.length?unionCovered/targets.length:0,guaranteedHits:proof.verified?hits:null,coveredSubsets:unionCovered,totalSubsets:targets.length,meanPairOverlap:pairs?overlap/pairs:0},guaranteeProof:proof,cost:best.reduce((s,t)=>s+t.cost,0),stopReason,fallbackUsed:false,diagnostics:{elapsedMs:elapsed,iterations,seed},message:proof.verified?undefined:"Nenhuma garantia de cobertura foi emitida."};
}
