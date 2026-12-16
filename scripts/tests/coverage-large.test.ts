import test from "node:test";
import assert from "node:assert/strict";
import { runGreedy } from "../../lib/lottery-engine/src/coverage/strategies/greedy";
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
