import test from "node:test";
import assert from "node:assert/strict";
import { runCartesianProduct } from "../../lib/lottery-engine/src/coverage/strategies/cartesianProduct";
test("produto cartesiano cobre ao menos uma coluna para sorteios arbitrários",()=>{
 const result=runCartesianProduct({lotteryId:"supersete",ticketCost:0,seed:1});
 assert.equal(result.tickets.length,10);assert.equal(result.guaranteeProof.verified,true);
 for(let sample=0;sample<10000;sample++){
  const draw=Array.from({length:7},()=>Math.floor(Math.random()*10));
  const best=Math.max(...result.tickets.map(t=>t.numbers.reduce((n,d,i)=>n+Number(d===draw[i]),0)));
  assert.ok(best>=1);
 }
});
