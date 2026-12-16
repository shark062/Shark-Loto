import test from "node:test";
import assert from "node:assert/strict";
import { runGreedy } from "../../lib/lottery-engine/src/coverage/strategies/greedy";
import { verifyGuarantee } from "../../lib/lottery-engine/src/coverage/guarantee/verifier";
test("Mega-Sena mede cobertura condicional em grupo de 12 dezenas",()=>{
 const result=runGreedy({lotteryId:"megasena",ticketCost:0,maxGames:10,groupSize:12,seed:42});
 assert.ok(result.tickets.length<=10);
 assert.equal(result.coverage.totalSubsets,924);
 assert.ok(result.coverage.unionCoverage>=0.697, "cobertura do grupo deve atingir o baseline de 69,7%");
});
test("Quina, Dupla Sena, Timemania e Dia de Sorte executam sem garantia amostral falsa",()=>{
 const cases=[
  {lotteryId:"quina",groupSize:7,ticketSize:5},
  {lotteryId:"duplasena",groupSize:8,ticketSize:6},
  {lotteryId:"timemania",groupSize:10,ticketSize:10},
  {lotteryId:"diadesorte",groupSize:8,ticketSize:7},
 ];
 for(const item of cases){
  const result=runGreedy({...item,ticketCost:0,maxGames:2,seed:7});
  assert.ok(result.tickets.length<=2);
  if(result.guaranteeProof.mode==="sampled")assert.equal(result.guaranteeProof.verified,false);
 }
});

test("partição de 12 dezenas em dois jogos cobre ao menos um número em qualquer sorteio do grupo",()=>{
 const group=Array.from({length:12},(_,i)=>i+1);
 const tickets=[
  {numbers:[1,2,3,4,5,6]},
  {numbers:[7,8,9,10,11,12]},
  ...Array.from({length:8},(_,i)=>({numbers:[1,2,3,4,5,6].map(n=>((n+i*2+5)%12)+1).sort((a,b)=>a-b)})),
 ];
 const proof=verifyGuarantee({lotteryId:"megasena",tickets:tickets.map(t=>t.numbers),group,hits:1},{exhaustive:true,seed:12});
 assert.equal(proof.mode,"exhaustive");
 assert.equal(proof.checkedDraws,924);
 assert.equal(proof.verified,true);
});
