import { Router, Request, Response } from "express";
import { randomBytes, scryptSync, timingSafeEqual } from "crypto";
import {
  providers,
  getProviderApiKey,
  getEffectiveApiKey,
  listProviders,
  updateProvider,
  testProvider,
} from "../lib/aiProviders";
import { logger } from "../lib/logger";
import { parseBody, adminSetupSchema, adminLoginSchema, adminPasswordSchema } from "../lib/validation";
import {
  getAdminSetting as getSetting,
  setAdminSetting as setSetting,
  getAdminJwtSecret as getJwtSecret,
  makeAdminToken as makeToken,
  requireAdminAuth as requireAuth,
} from "../lib/adminAuth";
import { isAdminSetupConfigured, verifyAdminSetupSecret } from "../lib/security";

const router = Router();

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, dkLen: 64 };

function hashPassword(password: string, salt: string): string {
  const derived = scryptSync(password, salt, SCRYPT_PARAMS.dkLen, {
    N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p,
  });
  return derived.toString("hex");
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// ── GET /api/admin/status — verifica se o painel já foi configurado ───────────

router.get("/status", async (_req: Request, res: Response) => {
  const hash = await getSetting("admin_password_hash");
  res.json({
    setup_needed: !hash,
    // Setup só abre com ADMIN_SETUP_SECRET no servidor (auditoria 2026-12-12).
    setup_available: !hash && isAdminSetupConfigured(),
    version: "1.0.0",
  });
});

// ── POST /api/admin/setup — configura senha inicial ───────────────────────────

router.post("/setup", async (req: Request, res: Response) => {
  const body = parseBody(adminSetupSchema, req, res);
  if (!body) return;
  const { password, setupSecret } = body;
  const existing = await getSetting("admin_password_hash");
  if (existing) {
    res.status(409).json({ error: "Painel já configurado. Use /api/admin/login." });
    return;
  }
  // Sem ADMIN_SETUP_SECRET no servidor o setup fica fechado: ninguém vira
  // admin só por chegar primeiro (auditoria 2026-12-12).
  if (!isAdminSetupConfigured()) {
    res.status(503).json({
      error: "Setup fechado: configure ADMIN_SETUP_SECRET (mín. 16 caracteres) no servidor e reinicie a API.",
    });
    return;
  }
  const providedSecret = setupSecret ?? req.headers["x-admin-setup-secret"];
  if (!verifyAdminSetupSecret(providedSecret)) {
    logger.warn("Tentativa de setup do admin com segredo de instalação inválido");
    res.status(403).json({ error: "Segredo de instalação inválido." });
    return;
  }
  const salt = randomBytes(32).toString("hex");
  const hash = hashPassword(password, salt);
  await setSetting("admin_password_hash", `${salt}:${hash}`);

  const secret = await getJwtSecret();
  const token = makeToken(secret);
  logger.info("Admin panel configurado com sucesso");
  res.status(201).json({ token, expires_in_hours: 8 });
});

// ── POST /api/admin/login ─────────────────────────────────────────────────────

router.post("/login", async (req: Request, res: Response) => {
  const body = parseBody(adminLoginSchema, req, res);
  if (!body) return;
  const { password } = body;
  const stored = await getSetting("admin_password_hash");
  if (!stored) {
    res.status(404).json({ error: "Painel não configurado ainda. Use /api/admin/setup." });
    return;
  }
  const [salt, storedHash] = stored.split(":");
  const inputHash = hashPassword(password, salt);
  const match = timingSafeEqual(Buffer.from(inputHash, "hex"), Buffer.from(storedHash, "hex"));
  if (!match) {
    res.status(401).json({ error: "Senha incorreta" });
    return;
  }
  const secret = await getJwtSecret();
  const token = makeToken(secret);
  res.json({ token, expires_in_hours: 8 });
});

// ── GET /api/admin/providers — lista providers com status (auth) ───────────────

router.get("/providers", requireAuth, (_req: Request, res: Response) => {
  const { providers: list, stats } = listProviders();
  const enriched = list.map((p) => {
    const envKey = getEffectiveApiKey(p.type);
    const hasEnvKey = !!envKey;
    return {
      ...p,
      hasDbKey: false,          // chaves são env-only; DB não é mais fonte de API keys
      hasEnvKey,
      keySource: hasEnvKey ? "env" : "nenhuma",
    };
  });
  res.json({ providers: enriched, stats });
});

// ── PUT/DELETE /api/admin/providers/:id/key — REMOVIDOS (2.9) ───────────────
// Decisão: ENV é a única fonte de chaves de IA. Gravar chaves no banco
// (ai_providers.api_key) foi removido — sem cifragem em repouso, sem
// persistência. Quem ainda chamar essas rotas recebe 410 Gone com a
// orientação de configurar a chave por variável de ambiente no servidor.
router.put("/providers/:id/key", requireAuth, (_req: Request, res: Response) => {
  res.status(410).json({ error: "Armazenamento de chaves no banco foi removido. Configure a chave por variável de ambiente no servidor (ex.: OPENAI_API_KEY)." });
});
router.delete("/providers/:id/key", requireAuth, (_req: Request, res: Response) => {
  res.status(410).json({ error: "Armazenamento de chaves no banco foi removido. Configure a chave por variável de ambiente no servidor (ex.: OPENAI_API_KEY)." });
});

// ── PATCH /api/admin/providers/:id/toggle — habilita/desabilita ───────────────

router.patch("/providers/:id/toggle", requireAuth, async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const provider = [...providers.values()].find((p) => p.id === id);
  if (!provider) {
    res.status(404).json({ error: "Provider não encontrado" });
    return;
  }
  const updated = await updateProvider(id, { enabled: !provider.enabled });
  res.json({ success: true, enabled: updated?.enabled });
});

// ── POST /api/admin/providers/:id/test — testa provider (auth) ────────────────

router.post("/providers/:id/test", requireAuth, async (req: Request, res: Response) => {
  try {
    const result = await testProvider(req.params.id as string);
    res.json(result);
  } catch (err) {
    logger.error({ err }, "admin: falha ao testar provider");
    res.status(500).json({ success: false, message: "Erro interno ao testar o provider" });
  }
});

// ── PUT /api/admin/password — muda senha (auth) ───────────────────────────────

router.put("/password", requireAuth, async (req: Request, res: Response) => {
  const body = parseBody(adminPasswordSchema, req, res);
  if (!body) return;
  const { current, newPassword } = body;
  const stored = await getSetting("admin_password_hash");
  if (!stored) {
    res.status(404).json({ error: "Painel não configurado" });
    return;
  }
  const [salt, storedHash] = stored.split(":");
  const inputHash = hashPassword(current, salt);
  const match = timingSafeEqual(Buffer.from(inputHash, "hex"), Buffer.from(storedHash, "hex"));
  if (!match) {
    res.status(401).json({ error: "Senha atual incorreta" });
    return;
  }
  const newSalt = randomBytes(32).toString("hex");
  const newHash = hashPassword(newPassword, newSalt);
  await setSetting("admin_password_hash", `${newSalt}:${newHash}`);
  // Rotaciona o JWT secret (invalida todos os tokens existentes)
  await setSetting("admin_jwt_secret", randomBytes(48).toString("hex"));
  const secret = await getJwtSecret();
  const token = makeToken(secret);
  res.json({ success: true, token, expires_in_hours: 8 });
});

// ── GET /api/admin/health — saúde geral do sistema (auth) ─────────────────────

router.get("/health", requireAuth, (_req: Request, res: Response) => {
  const all = [...providers.values()];
  const withKey = all.filter((p) => !!getProviderApiKey(p));
  const active = all.filter((p) => p.enabled && !!getProviderApiKey(p));
  res.json({
    total_providers: all.length,
    providers_with_key: withKey.length,
    active_providers: active.length,
    providers: all.map((p) => ({
      id: p.id,
      type: p.type,
      name: p.name,
      enabled: p.enabled,
      hasKey: !!getProviderApiKey(p),
      successRate: (p.successRate * 100).toFixed(1) + "%",
      totalCalls: p.totalCalls,
      lastError: p.lastError,
    })),
  });
});

export default router;
