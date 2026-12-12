/**
 * Verificação das correções de segurança (auditoria 2026-12-12).
 * Rodar: artifacts/api-server/node_modules/.bin/esbuild scripts/verify-seguranca.ts
 *        --bundle --platform=node --format=esm --outfile=/tmp/verify-seguranca.mjs
 *        && node /tmp/verify-seguranca.mjs   (a partir da raiz do repo)
 */
import { readFileSync } from "node:fs";
import {
  isAdminSetupConfigured,
  verifyAdminSetupSecret,
  isAllowedProviderBaseUrl,
  isAllowedCorsOrigin,
} from "../artifacts/api-server/src/lib/security";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log(`PASS ${name}`);
  } else {
    failed++;
    console.log(`FAIL ${name} ${detail}`);
  }
}
const read = (p: string) => readFileSync(p, "utf8");

// ── 1. Setup do admin exige ADMIN_SETUP_SECRET ───────────────────────────────
delete process.env.ADMIN_SETUP_SECRET;
check("sem env: setup não configurado (fechado)", !isAdminSetupConfigured());
check("sem env: qualquer segredo é recusado", !verifyAdminSetupSecret("qualquer-coisa-123456"));

process.env.ADMIN_SETUP_SECRET = "curto";
check("env curta (<16): setup fechado", !isAdminSetupConfigured());

process.env.ADMIN_SETUP_SECRET = "segredo-de-instalacao-123";
check("env válida: setup configurado", isAdminSetupConfigured());
check("segredo correto aceito", verifyAdminSetupSecret("segredo-de-instalacao-123"));
check("segredo errado recusado", !verifyAdminSetupSecret("segredo-de-instalacao-124"));
check("segredo vazio recusado", !verifyAdminSetupSecret(""));
check("segredo ausente recusado", !verifyAdminSetupSecret(undefined));
delete process.env.ADMIN_SETUP_SECRET;

const adminRoute = read("artifacts/api-server/src/routes/admin.ts");
check("rota setup verifica o segredo", adminRoute.includes("verifyAdminSetupSecret"));
check("rota setup fecha sem env (503)", adminRoute.includes("Setup fechado"));

// ── 2. Allowlist de baseUrl por provider ─────────────────────────────────────
check("openai oficial aceito", isAllowedProviderBaseUrl("openai", "https://api.openai.com/v1"));
check("anthropic oficial aceito", isAllowedProviderBaseUrl("anthropic", "https://api.anthropic.com/v1"));
check("qwen dashscope-intl aceito", isAllowedProviderBaseUrl("qwen", "https://dashscope-intl.aliyuncs.com/compatible-mode/v1"));
check("host do atacante recusado", !isAllowedProviderBaseUrl("openai", "https://evil.example.com/v1"));
check("subdomínio disfarçado recusado", !isAllowedProviderBaseUrl("openai", "https://api.openai.com.evil.com/v1"));
check("host de outro provider recusado", !isAllowedProviderBaseUrl("openai", "https://api.anthropic.com/v1"));
check("http recusado", !isAllowedProviderBaseUrl("openai", "http://api.openai.com/v1"));
check("credencial na URL recusada", !isAllowedProviderBaseUrl("openai", "https://user:pass@api.openai.com/v1"));
check("tipo desconhecido recusado", !isAllowedProviderBaseUrl("desconhecido", "https://api.openai.com/v1"));
check("URL inválida recusada", !isAllowedProviderBaseUrl("openai", "não é url"));

const providersLib = read("artifacts/api-server/src/lib/aiProviders.ts");
check("add/update validam allowlist", providersLib.includes("assertAllowedProviderTarget"));
check("guarda final antes de enviar a chave", providersLib.includes("chamada bloqueada antes de enviar a chave"));
check("listagem sem máscara de chave", !providersLib.includes("maskApiKey"));
check("listagem sem baseUrl", providersLib.includes('const { baseUrl: _baseUrl, ...safe } = p'));

// ── 3. Rotas de providers exigem admin; chat exige login ─────────────────────
const providersRoute = read("artifacts/api-server/src/routes/aiProviders.ts");
for (const route of [
  'router.post("/", requireAdminAuth',
  'router.put("/:id", requireAdminAuth',
  'router.patch("/:id", requireAdminAuth',
  'router.delete("/:id", requireAdminAuth',
  'router.post("/:id/test", requireAdminAuth',
  'router.post("/sync-env", requireAdminAuth',
]) {
  check(`mutação só admin: ${route}`, providersRoute.includes(route));
}
check("chat de provider exige login", providersRoute.includes('router.post("/chat", requireAuth'));
check("evolution pública sem detalhes internos", providersRoute.includes("details: _details"));

// ── 4. Médios: trust proxy, CORS exato, registro, chat visitante ─────────────
const app = read("artifacts/api-server/src/app.ts");
check("trust proxy = 1", app.includes('app.set("trust proxy", 1)'));
check("CORS sem curinga onrender", !app.includes("onrender\\.com$"));
check("rate limit próprio do registro", app.includes('app.use("/api/auth/register", registerLimiter)'));
check("ai-providers no limiter de IA", app.includes('app.use("/api/ai-providers", aiLimiter)'));

check("CORS: frontend oficial aceito", isAllowedCorsOrigin("https://loto-shark-frontend.onrender.com"));
check("CORS: outro app no Render recusado", !isAllowedCorsOrigin("https://app-de-terceiro.onrender.com"));
check("CORS: localhost dev aceito", isAllowedCorsOrigin("http://localhost:5173"));
check("CORS: origem extra da env aceita", isAllowedCorsOrigin("https://meu-dominio.com", ["https://meu-dominio.com"]));
check("CORS: sem Origin passa (health/curl)", isAllowedCorsOrigin(undefined));

const indexRoute = read("artifacts/api-server/src/routes/index.ts");
check("registro sem enumeração de e-mail", !indexRoute.includes("Já existe uma conta com este e-mail"));

const chatRoute = read("artifacts/api-server/src/routes/chat.ts");
// Visitante/sem chave usa a IA local estatística (sem custo de provider);
// IA externa continua exigindo login + chave (2026-12-12, IA local).
check("chat visitante sem gasto de IA", chatRoute.includes('provider: "ia-local"') && chatRoute.includes("countActiveProvidersForUser"));

const adminFront = read("artifacts/loto-shark/src/pages/Admin.tsx");
check("tela de setup pede o segredo de instalação", adminFront.includes("setupSecret"));

console.log(`\n${passed}/${passed + failed} PASS`);
if (failed > 0) process.exit(1);
