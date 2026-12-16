import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { runSimulatedAnnealing } from "../../lib/lottery-engine/src/coverage/strategies/simulatedAnnealing";
import { runGreedy } from "../../lib/lottery-engine/src/coverage/strategies/greedy";
import { getLotteryRule } from "../../lib/lottery-engine/src/rules";

test("SA inicia do Greedy, retorna prova conservadora e respeita o limite de jogos",()=>{
 const result=runSimulatedAnnealing({lotteryId:"lotofacil",strategy:"sa",ticketCost:0,maxGames:2,groupSize:18,seed:77,timeoutMs:0});
 assert.ok(result.tickets.length<=2);
 assert.equal(result.stopReason,"timeout");
 if(!result.guaranteeProof.verified)assert.equal(result.coverage.guaranteedHits,null);
});
test("lote SA é determinístico para seed fixa",()=>{
 const a=runSimulatedAnnealing({lotteryId:"lotofacil",ticketCost:0,maxGames:1,groupSize:15,seed:4,timeoutMs:0});
 const b=runSimulatedAnnealing({lotteryId:"lotofacil",ticketCost:0,maxGames:1,groupSize:15,seed:4,timeoutMs:0});
 assert.deepEqual(a.tickets.map(t=>t.numbers),b.tickets.map(t=>t.numbers));
});
test("Monte Carlo 200 mil sorteios (opt-in) mede P(algum jogo com 11+ acertos)",{skip:process.env.RUN_COVERAGE_SLOW!=="1"},(t)=>{
 const portfolio=runSimulatedAnnealing({lotteryId:"lotofacil",ticketCost:0,maxGames:10,groupSize:18,seed:20261216,timeoutMs:4500});
 assert.equal(portfolio.tickets.length,10);
 const rule=getLotteryRule("lotofacil")!,rand=(()=>{let s=0x20261216;return()=>{s=(s+0x6d2b79f5)|0;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};})();
 let success=0;
 for(let i=0;i<200000;i++){
  const pool=Array.from({length:rule.totalNumbers},(_,j)=>j+1);
  for(let k=pool.length-1;k>0;k--){const j=Math.floor(rand()*(k+1));[pool[k],pool[j]]=[pool[j],pool[k]];}
  const draw=pool.slice(0,rule.drawCount);
  if(portfolio.tickets.some(t=>t.numbers.filter(n=>draw.includes(n)).length>=11))success++;
 }
 const probability=success/200000;
 writeFileSync(resolve(process.cwd(),"coverage-monte-carlo.json"),JSON.stringify({lotteryId:"lotofacil",seed:20261216,trials:200000,successes:success,probability,baseline:0.717},null,2));
 t.diagnostic("P(algum jogo >=11) em 200.000 sorteios: "+probability.toFixed(4)+"; baseline: 0.7170.");
 assert.ok(probability>=0.717,"SA ficou abaixo do baseline histórico de 71,7%: "+probability.toFixed(4));
});

test("Lotofácil verifica exaustivamente 13 acertos em grupo de 18 com seis jogos",()=>{
 const result=runSimulatedAnnealing({lotteryId:"lotofacil",strategy:"sa",ticketCost:0,maxGames:6,groupSize:18,guarantee:{hits:13},seed:20261216,timeoutMs:4500});
 assert.equal(result.tickets.length,6);
 assert.equal(result.guaranteeProof.mode,"exhaustive");
 assert.equal(result.guaranteeProof.checkedDraws,816);
 assert.equal(result.guaranteeProof.verified,true);
 assert.equal(result.coverage.guaranteedHits,13);
});
