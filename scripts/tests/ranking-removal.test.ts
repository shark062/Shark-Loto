import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

test("API candidate ranking no longer recalibrates historical hot/cold signals",()=>{
 const source=readFileSync(resolve("artifacts/api-server/src/routes/index.ts"),"utf8");
 const start=source.indexOf("function rankCandidates<");
 const end=source.indexOf('router.post("/lottery/generate"',start);
 assert.ok(start>=0&&end>start);
 const body=source.slice(start,end);
 assert.match(body,/return candidatos/);
 assert.doesNotMatch(body,/calibrateSignalProfile|rankGamesByConstruction|analyzeDraws/);
});
test("Generator UI labels frequency and delay as descriptive only",()=>{
 const source=readFileSync(resolve("artifacts/loto-shark/src/pages/Generator.tsx"),"utf8");
 assert.match(source,/indicadores descritivos do histórico; não têm efeito preditivo/);
});
