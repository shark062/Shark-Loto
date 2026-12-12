import { createHash, timingSafeEqual } from "crypto";

// ── Helpers puros de segurança (sem banco — testáveis isolados) ─────────────
// Auditoria 2026-12-12: setup do admin sem segredo, providers de IA sem
// auth com baseUrl arbitrário (SSRF + exfiltração de chave) e CORS amplo.

// ── Segredo de instalação do painel admin ────────────────────────────────────
// POST /api/admin/setup só funciona com ADMIN_SETUP_SECRET configurado no
// servidor E apresentado por quem configura. Sem a env, o setup fica
// fechado — ninguém vira admin "chegando primeiro".
const MIN_SETUP_SECRET_LENGTH = 16;

export function getAdminSetupSecret(): string | null {
  const secret = process.env.ADMIN_SETUP_SECRET;
  if (!secret || secret.trim().length < MIN_SETUP_SECRET_LENGTH) return null;
  return secret.trim();
}

export function isAdminSetupConfigured(): boolean {
  return getAdminSetupSecret() !== null;
}

/** Comparação em tempo constante (hash dos dois lados: sem vazar tamanho). */
export function verifyAdminSetupSecret(provided: unknown): boolean {
  const expected = getAdminSetupSecret();
  if (!expected || typeof provided !== "string" || provided.length === 0) {
    return false;
  }
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

// ── Allowlist de baseUrl por tipo de provider de IA ──────────────────────────
// A chave (env ou do usuário) só pode ser enviada para o host oficial do
// provider. Qualquer outro host é recusado na escrita E na chamada.
export const PROVIDER_BASE_URL_HOSTS: Record<string, string[]> = {
  openai: ["api.openai.com"],
  anthropic: ["api.anthropic.com"],
  gemini: ["generativelanguage.googleapis.com"],
  deepseek: ["api.deepseek.com"],
  groq: ["api.groq.com"],
  mistral: ["api.mistral.ai"],
  cohere: ["api.cohere.com"],
  openrouter: ["openrouter.ai"],
  together: ["api.together.xyz"],
  qwen: ["dashscope-intl.aliyuncs.com", "dashscope.aliyuncs.com"],
};

export function isAllowedProviderBaseUrl(type: string, baseUrl: unknown): boolean {
  const hosts = PROVIDER_BASE_URL_HOSTS[type];
  if (!hosts || typeof baseUrl !== "string") return false;
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  return hosts.includes(url.hostname.toLowerCase());
}

// ── CORS: origens exatas do app ──────────────────────────────────────────────
export const APP_CORS_ORIGINS: string[] = [
  "https://loto-shark-frontend.onrender.com",
];

const LOCALHOST_ORIGIN = /^https?:\/\/localhost(:\d+)?$/;

export function isAllowedCorsOrigin(
  origin: string | undefined,
  extraOrigins: string[] = [],
): boolean {
  if (!origin) return true; // sem Origin (curl/health): não é navegador
  if (LOCALHOST_ORIGIN.test(origin)) return true;
  return APP_CORS_ORIGINS.includes(origin) || extraOrigins.includes(origin);
}
