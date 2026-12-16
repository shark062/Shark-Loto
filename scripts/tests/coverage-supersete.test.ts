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

test("média exata do melhor acerto do design transversal é aproximadamente 2,22",()=>{
 const choose=(n:number,k:number)=>{let x=1;for(let i=1;i<=k;i++)x=x*(n-i+1)/i;return Math.round(x);};
 const ways=(maxOccupancy:number)=>{
  let dp=Array(8).fill(0);dp[0]=1;
  for(let bin=0;bin<10;bin++){
   const next=Array(8).fill(0);
   for(let used=0;used<=7;used++)if(dp[used])for(let take=0;take<=Math.min(maxOccupancy,7-used);take++)next[used+take]+=dp[used]*choose(7-used,take);
   dp=next;
  }
  return dp[7];
 };
 let expected=0;
 for(let cap=0;cap<7;cap++)expected+=1-ways(cap)/10_000_000;
 assert.ok(expected>=2.22&&expected<2.221);
});
