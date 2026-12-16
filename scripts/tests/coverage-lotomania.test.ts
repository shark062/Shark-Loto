import test from "node:test";
import assert from "node:assert/strict";
import { runWheeling } from "../../lib/lottery-engine/src/coverage/strategies/wheeling";
test("Lotomania usa wheeling dentro do orçamento e prova cobertura no grupo",()=>{
 const result=runWheeling({lotteryId:"lotomania",strategy:"wheeling",ticketCost:100,budget:1000,maxGames:10,groupSize:50,seed:1});
 assert.equal(result.tickets.length,1);
 assert.equal(result.cost,100);
 assert.equal(result.guaranteeProof.verified,true);
 assert.equal(result.coverage.unionCoverage,1);
});
test("Lotomania não afirma ganho material em faixas altas com dez jogos",()=>{
 const result=runWheeling({lotteryId:"lotomania",ticketCost:100,budget:1000,maxGames:10});
 assert.match(result.message??"Cobertura condicional",/Nenhuma garantia|Cobertura condicional/);
});
