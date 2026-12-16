import test from "node:test";
import assert from "node:assert/strict";
import { runGreedy } from "../../lib/lottery-engine/src/coverage/strategies/greedy";
import { runCoverage } from "../../lib/lottery-engine/src/coverage/registry";
import { verifyGuarantee } from "../../lib/lottery-engine/src/coverage/guarantee/verifier";
import { computeMetrics } from "../../lib/lottery-engine/src/coverage/metrics";
import { getLotteryRule } from "../../lib/lottery-engine/src/rules";

test("Greedy constrói carteira Lotofácil dentro do limite de jogos e do tempo",()=>{
 const result=runGreedy({lotteryId:"lotofacil",strategy:"greedy",ticketCost:0,maxGames:10,groupSize:18,seed:123});
 assert.ok(result.tickets.length<=10);
 assert.ok(result.diagnostics.elapsedMs<5000);
 assert.ok(result.tickets.every(t=>t.numbers.length===15));
 if(!result.guaranteeProof.verified) assert.equal(result.coverage.guaranteedHits,null);
});
test("garantia amostrada nunca é anunciada como verificada",()=>{
 const proof=verifyGuarantee({lotteryId:"lotomania",tickets:[Array.from({length:50},(_,i)=>i)],group:Array.from({length:50},(_,i)=>i+50),hits:15},{exhaustive:false,sampleSize:100,seed:1});
 assert.equal(proof.mode,"sampled"); assert.equal(proof.verified,false);
});
test("Greedy com orçamento zero retorna stopReason budget e não emite garantia",()=>{
 const result=runGreedy({lotteryId:"megasena",strategy:"greedy",ticketCost:100,budget:0,maxGames:10,groupSize:12,seed:1});
 assert.equal(result.stopReason,"budget"); assert.equal(result.guaranteeProof.verified,false);
 assert.match(result.message??"",/Nenhuma garantia/);
});
test("Super Sete rejeita estratégia Greedy",()=>{
 assert.throws(()=>runCoverage({lotteryId:"supersete",strategy:"greedy",ticketCost:0}),/STRATEGY_NOT_ALLOWED/);
});

test("unionCoverage mede sorteios contidos na união dos bilhetes, separadamente de acertos por bilhete",()=>{
 const rule=getLotteryRule("megasena")!;
 const metrics=computeMetrics(rule,[{numbers:[1,2,3,4,5,6],strategy:"test",cost:0}],[1,2,3,4,5,6,7]);
 assert.equal(metrics.totalSubsets,7);
 assert.equal(metrics.coveredSubsets,1);
 assert.equal(metrics.unionCoverage,1/7);
 assert.equal(metrics.guaranteedHits,5);
});
