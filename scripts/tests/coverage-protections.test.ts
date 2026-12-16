import test from "node:test";
import assert from "node:assert/strict";
import { runCoverage } from "../../lib/lottery-engine/src/coverage/registry";
import { generateWithFacade } from "../../lib/lottery-engine/src/coverage/facade";
import { runSimulatedAnnealing } from "../../lib/lottery-engine/src/coverage/strategies/simulatedAnnealing";
import { verifyGuarantee } from "../../lib/lottery-engine/src/coverage/guarantee/verifier";
import { runCoverage } from "../../lib/lottery-engine/src/coverage/registry";

test("SA respeita timeout forçado sem loop infinito",()=>{
 const result=runSimulatedAnnealing({lotteryId:"lotofacil",strategy:"sa",ticketCost:0,maxGames:1,groupSize:18,seed:2,timeoutMs:0});
 assert.equal(result.stopReason,"timeout");
});
test("estratégia não permitida falha com mensagem explícita",()=>{
 assert.throws(()=>runCoverage({lotteryId:"supersete",strategy:"sa",ticketCost:0}),/STRATEGY_NOT_ALLOWED/);
});
test("modalidade sem diretriz cai para gerador legado via façade",async()=>{
 let called=false;
 const out=await generateWithFacade({lotteryId:"loteca",ticketCost:0},()=>{called=true;return "legacy";},undefined,{ENABLE_COVERAGE_ENGINE:"true",COVERAGE_ENGINE_MODALITIES:"loteca",COVERAGE_ENGINE_FALLBACK:"true"});
 assert.equal(called,true);assert.equal(out.fallbackUsed,true);assert.equal(out.engine,"legacy");
});
test("feature flag OFF preserva chamada legada",async()=>{
 const out=await generateWithFacade({lotteryId:"lotofacil",ticketCost:0},()=>"legacy",undefined,{ENABLE_COVERAGE_ENGINE:"false"});
 assert.equal(out.result,"legacy");assert.equal(out.fallbackUsed,true);
});

test("verifier rejects out-of-universe groups instead of emitting a false proof",()=>{
 const group=Array.from({length:18},(_,i)=>i+1);
 group[17]=99;
 const proof=verifyGuarantee({lotteryId:"lotofacil",tickets:[group],group,hits:13},{exhaustive:true});
 assert.equal(proof.verified,false);
 assert.equal(proof.checkedDraws,0);
});

test("SA respeita orçamento e não completa jogos além do valor disponível",()=>{
 const result=runSimulatedAnnealing({lotteryId:"lotofacil",ticketCost:100,budget:0,maxGames:10,groupSize:18,seed:7,timeoutMs:100});
 assert.equal(result.tickets.length,0);
 assert.equal(result.stopReason,"budget");
 assert.equal(result.cost,0);
 assert.equal(result.guaranteeProof.verified,false);
 assert.match(result.message??"",/Orçamento insuficiente/);
});

test("estratégia random respeita orçamento e não emite garantia sem bilhetes",()=>{
 const result=runCoverage({lotteryId:"megasena",strategy:"random",ticketCost:100,budget:0,maxGames:10,seed:5});
 assert.equal(result.tickets.length,0);
 assert.equal(result.stopReason,"budget");
 assert.equal(result.cost,0);
 assert.equal(result.guaranteeProof.verified,false);
});
