import type { NextFunction, Request, Response } from "express";
import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { db } from "@workspace/db";
import { appSettingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

// ── Autenticação do painel admin (compartilhada) ─────────────────────────────
// Token HMAC de 8h emitido no setup/login do painel. Usado pelas rotas
// /api/admin/* e pelas mutações de providers de IA (/api/ai-providers/*),
// que antes eram públicas (auditoria 2026-12-12).

export const ADMIN_TOKEN_EXPIRY_MS = 8 * 60 * 60 * 1000; // 8h

export async function getAdminSetting(key: string): Promise<string | null> {
  try {
    const rows = await db
      .select()
      .from(appSettingsTable)
      .where(eq(appSettingsTable.key, key));
    return rows[0]?.value ?? null;
  } catch {
    return null;
  }
}

export async function setAdminSetting(key: string, value: string): Promise<void> {
  await db
    .insert(appSettingsTable)
    .values({ key, value })
    .onConflictDoUpdate({ target: appSettingsTable.key, set: { value, updatedAt: new Date() } });
}

export async function getAdminJwtSecret(): Promise<string> {
  let secret = await getAdminSetting("admin_jwt_secret");
  if (!secret) {
    secret = randomBytes(48).toString("hex");
    await setAdminSetting("admin_jwt_secret", secret);
  }
  return secret;
}

export function makeAdminToken(secret: string): string {
  const payload = Buffer.from(
    JSON.stringify({ iat: Date.now(), exp: Date.now() + ADMIN_TOKEN_EXPIRY_MS }),
  ).toString("base64url");
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyAdminToken(token: string, secret: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  try {
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return false;
    const { exp } = JSON.parse(Buffer.from(payload, "base64url").toString());
    return typeof exp === "number" && Date.now() < exp;
  } catch {
    return false;
  }
}

/** Middleware: exige o token do painel admin (Bearer). */
export async function requireAdminAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Token de autenticação necessário" });
    return;
  }
  const secret = await getAdminJwtSecret();
  if (!verifyAdminToken(auth.slice(7), secret)) {
    res.status(401).json({ error: "Token inválido ou expirado" });
    return;
  }
  next();
}
