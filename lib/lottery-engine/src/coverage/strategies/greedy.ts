import { getLotteryRule } from "../../rules";
import { combinations, countHits, choose } from "../metrics";
import { verifyGuarantee } from "../guarantee/verifier";
import { MODALITY_DIRECTIVES } from "../directives";
import type { CoverageRequest, PortfolioResult, CoverageTicket } from "../types";
export function seededRandom(seed:number){let s=seed>>>0;return()=>{s=(s+0x6D2B79F5)|0;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}
function sample<T>(v:T[],n:number,r:()=>number){const a=[...v];for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a.slice(0,n);}
export function pickGroup(id:string,size:number,seed:number,provided?:number[]){const rule=getLotteryRule(id);if(!rule)throw new Error("MODALITY_UNSUPPORTED:"+id);const universe=Array.from({length:rule.totalNumbers},(_,i)=>rule.startNumber+i);if(provided){const g=[...new Set(provided)].sort((a,b)=>a-b);if(g.length!==provided.length||g.some(n=>!universe.includes(n)))throw new Error("Grupo inválido.");return g;}return sample(universe,Math.min(size,universe.length),seededRandom(seed)).sort((a,b)=>a-b);}
export function isSubset(a:number[],b:number[]){const s=new Set(b);return a.every(n=>s.has(n));}
export function runGreedy(req:CoverageRequest):PortfolioResult{
 const start=Date.now(),seed=req.seed??0x5a4b4c,rule=getLotteryRule(req.lotteryId),dir=MODALITY_DIRECTIVES[req.lotteryId];
 if(!rule||!dir)throw new Error("MODALITY_UNSUPPORTED:"+req.lotteryId);
 const group=pickGroup(req.lotteryId,Math.max(req.groupSize??dir.recommendedGroupSize??rule.minNumbers,req.ticketSize??rule.minNumbers),seed,req.group);
 if(dir.maxGroupSize!==undefined&&group.length>dir.maxGroupSize)throw new Error("groupSize excede o limite de "+dir.maxGroupSize+" para "+req.lotteryId+".");
 const ticketSize=req.ticketSize??rule.minNumbers;
 if(!Number.isInteger(ticketSize)||ticketSize<rule.minNumbers||ticketSize>rule.maxNumbers)throw new Error("ticketSize fora do intervalo da modalidade.");
 const maxGames=Math.max(1,Math.min(req.maxGames??10,500)),targetHits=req.guarantee?.hits??dir.minGuarantee?.hits??rule.drawCount;
 const budget=req.budget??Number.POSITIVE_INFINITY,cost=req.ticketCost;
 if(!Number.isFinite(cost)||cost<0)throw new Error("ticketCost inválido.");
 const targets=combinations(group,rule.drawCount,50000),random=seededRandom(seed^0x12345678);
 const candidateCount=choose(group.length,ticketSize);
 let candidates:number[][];
 if(candidateCount<=5000) candidates=combinations(group,ticketSize,5000);
 else {
  candidates=[];const seen=new Set<string>();let attempts=0;
  while(candidates.length<5000&&attempts<50000){attempts++;const candidate=sample(group,ticketSize,random).sort((a,b)=>a-b),key=candidate.join(",");
   if(!seen.has(key)){seen.add(key);candidates.push(candidate);}
  }
 }
 if(!candidates.length)throw new Error("Grupo insuficiente para formar jogo.");
 const uncovered=new Set(targets.map((_,i)=>i)),tickets:CoverageTicket[]=[];let iterations=0;
 const timeoutMs=Math.max(0,Math.min(req.timeoutMs??dir.timeoutMs,dir.timeoutMs));
 while(tickets.length<maxGames&&tickets.length*cost+cost<=budget&&Date.now()-start<timeoutMs){
  let best:number[]|null=null,gainBest=0;
  for(const candidate of candidates){if(Date.now()-start>=timeoutMs)break;let gain=0;for(const index of uncovered)if(countHits(candidate,targets[index])>=targetHits)gain++;iterations++;if(gain>gainBest){gainBest=gain;best=candidate;}if(iterations>=dir.maxIterations)break;}
  if(!best)break;tickets.push({numbers:best,strategy:"greedy",cost});
  for(const index of [...uncovered])if(countHits(best,targets[index])>=targetHits)uncovered.delete(index);
  if(iterations>=dir.maxIterations)break;
 }
 const proof=verifyGuarantee({lotteryId:req.lotteryId,tickets:tickets.map(t=>t.numbers),group,hits:targetHits},{exhaustive:true,seed});
 const ticketUnion=new Set(tickets.flatMap(ticket=>ticket.numbers));
 const unionCovered=targets.filter(draw=>draw.every(number=>ticketUnion.has(number))).length;
 const stopReason:PortfolioResult["stopReason"]=proof.verified?"guaranteeMet":Date.now()-start>=timeoutMs?"timeout":tickets.length>=maxGames?"maxGames":tickets.length*cost+cost>budget?"budget":iterations>=dir.maxIterations?"iterations":"maxGames";
 let overlap=0,pairs=0;for(let i=0;i<tickets.length;i++)for(let j=i+1;j<tickets.length;j++){overlap+=countHits(tickets[i].numbers,tickets[j].numbers);pairs++;}
 return {tickets,coverage:{unionCoverage:targets.length?unionCovered/targets.length:0,guaranteedHits:proof.verified?targetHits:null,coveredSubsets:unionCovered,totalSubsets:targets.length,meanPairOverlap:pairs?overlap/pairs:0},guaranteeProof:proof,cost:tickets.reduce((s,t)=>s+t.cost,0),stopReason,fallbackUsed:false,diagnostics:{elapsedMs:Date.now()-start,iterations,seed},message:proof.verified?undefined:stopReason==="budget"?"Orçamento insuficiente para atingir a garantia "+targetHits+". Nenhuma garantia de cobertura foi emitida.":"Nenhuma garantia de cobertura foi emitida."};
}
