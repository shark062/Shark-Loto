/**
 * Verificação IA local + status honesto dos provedores (2026-12-12).
 * Rodar: artifacts/api-server/node_modules/.bin/esbuild scripts/verify-ia-local.ts
 *        --bundle --platform=node --format=esm --outfile=/tmp/verify-ia-local.mjs
 *        && node /tmp/verify-ia-local.mjs   (a partir da raiz do repo)
 */
import { readFileSync } from "node:fs";
import { localStatisticalReply } from "../artifacts/api-server/src/lib/localAi";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`PASS ${name}`); }
  else { failed++; console.log(`FAIL ${name} ${detail}`); }
}

const providersSrc = readFileSync("artifacts/api-server/src/lib/aiProviders.ts", "utf8");
const chatSrc = readFileSync("artifacts/api-server/src/routes/chat.ts", "utf8");
const pageSrc = readFileSync("artifacts/loto-shark/src/pages/AIProviders.tsx", "utf8");

// Status honesto no servidor
check("sem chave = NOT_CONFIGURED", providersSrc.includes('healthStatus: !effectiveKey ? "NOT_CONFIGURED"'));
check("successRate zerada sem chamadas", providersSrc.includes("successRate: p.totalCalls > 0 ? p.successCalls / p.totalCalls : 0"));
check("avgSuccessRate só de testados", providersSrc.includes("const tested = list.filter(p => p.totalCalls > 0)"));

// Tela honesta
check("tela exige chave para Funcionando", pageSrc.includes("p.hasEnvKey === true") && pageSrc.includes("isOperational"));
check("tela mostra Sem chave", pageSrc.includes("Sem chave"));
check("tela anuncia IA local ativa", pageSrc.includes("IA local estatística — ativa"));

// Chat nunca responde "nenhuma IA disponível"
check("chat sem essa mensagem", !chatSrc.includes("Nenhuma IA disponível"));
check("chat usa IA local sem provider", chatSrc.includes('provider: "ia-local"'));

// IA local responde de verdade (sem chave)
const generic = await localStatisticalReply("oi, o que voce faz?");
check("IA local genérica responde", generic.includes("IA local") && generic.includes("sem precisar de API"), generic.slice(0, 80));

const prob = await localStatisticalReply("qual a probabilidade de ganhar na mega-sena?");
check("IA local honesta sobre probabilidade", prob.includes("mesma probabilidade") && prob.includes("independentes"));

const analysis = await localStatisticalReply("quais as dezenas quentes da lotofacil?");
check("IA local analisa com dados", analysis.includes("Lotofácil") && analysis.includes("Mais frequentes"), analysis.slice(0, 120));
check("IA local não promete previsão", analysis.includes("não prevê o próximo sorteio"));

console.log(`\n${passed} PASS, ${failed} FAIL`);
process.exit(failed > 0 ? 1 : 0);
