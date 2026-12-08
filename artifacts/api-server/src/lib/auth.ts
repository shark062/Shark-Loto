import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import type { NextFunction, Request, Response } from "express";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";

// ── Autenticação real de usuários (2.1) ──────────────────────────────────────
// Sessão via JWT HS256 assinado com AUTH_JWT_SECRET (variável de ambiente).
// NÃO há fallback: sem o segredo configurado, as rotas de auth respondem 503
// e o servidor registra o problema no boot (ver app.ts). O token NUNCA é
// inventado no cliente e o usuário NUNCA é fixo ("guest-user" removido).
// Senhas usam scrypt com os mesmos parâmetros do painel admin.

export interface AuthUser {
  id: number;
  email: string;
  name: string | null;
  isPremium: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const TOKEN_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias
const MIN_SECRET_LENGTH = 32;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, dkLen: 64 };

// ── Segredo JWT ─────────────────────────────────────────────────────────────

export function getAuthSecret(): string | null {
  const secret = process.env.AUTH_JWT_SECRET;
  if (!secret || secret.length < MIN_SECRET_LENGTH) return null;
  return secret;
}

export function isAuthConfigured(): boolean {
  return getAuthSecret() !== null;
}

export function logAuthConfigStatus(): void {
  if (isAuthConfigured()) {
    logger.info("Auth JWT configurada (AUTH_JWT_SECRET presente)");
  } else {
    logger.error(
      "AUTH_JWT_SECRET ausente ou com menos de 32 caracteres — " +
        "as rotas de autenticação (/api/auth/*) responderão 503 até o segredo ser configurado. " +
        "Gere um com: openssl rand -hex 32",
    );
  }
}

// ── JWT (HS256, RFC 7519) — sem dependência externa ─────────────────────────

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

export function signToken(user: AuthUser): string {
  const secret = getAuthSecret();
  if (!secret) throw new Error("AUTH_JWT_SECRET não configurado");
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64url(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor((Date.now() + TOKEN_EXPIRY_MS) / 1000),
    }),
  );
  const signature = createHmac("sha256", secret)
    .update(`${header}.${payload}`)
    .digest("base64url");
  return `${header}.${payload}.${signature}`;
}

export function verifyToken(token: string): { sub: number; email: string } | null {
  const secret = getAuthSecret();
  if (!secret) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  let decodedHeader: { alg?: string };
  try {
    decodedHeader = JSON.parse(Buffer.from(header, "base64url").toString());
  } catch {
    return null;
  }
  if (decodedHeader.alg !== "HS256") return null;
  const expected = createHmac("sha256", secret)
    .update(`${header}.${payload}`)
    .digest("base64url");
  let sigBuf: Buffer;
  let expBuf: Buffer;
  try {
    sigBuf = Buffer.from(signature, "base64url");
    expBuf = Buffer.from(expected, "base64url");
  } catch {
    return null;
  }
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as {
      sub?: number;
      email?: string;
      exp?: number;
    };
    if (typeof data.sub !== "number" || typeof data.email !== "string") return null;
    if (typeof data.exp !== "number" || Date.now() / 1000 >= data.exp) return null;
    return { sub: data.sub, email: data.email };
  } catch {
    return null;
  }
}

// ── Senhas (scrypt — mesmo padrão do painel admin) ───────────────────────────

export function hashPassword(password: string): string {
  const salt = randomBytes(32).toString("hex");
  const derived = scryptSync(password, salt, SCRYPT_PARAMS.dkLen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
  });
  return `${salt}:${derived.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, storedHash] = stored.split(":");
  if (!salt || !storedHash) return false;
  let inputHash: Buffer;
  let expectedHash: Buffer;
  try {
    inputHash = scryptSync(password, salt, SCRYPT_PARAMS.dkLen, {
      N: SCRYPT_PARAMS.N,
      r: SCRYPT_PARAMS.r,
      p: SCRYPT_PARAMS.p,
    });
    expectedHash = Buffer.from(storedHash, "hex");
  } catch {
    return false;
  }
  if (inputHash.length !== expectedHash.length) return false;
  return timingSafeEqual(inputHash, expectedHash);
}

// ── Serialização pública do usuário ──────────────────────────────────────────

export function publicUser(user: AuthUser): AuthUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    isPremium: user.isPremium,
  };
}

// ── Middleware: exige JWT válido e carrega o usuário do banco ───────────────

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!isAuthConfigured()) {
    res.status(503).json({
      message: "Autenticação indisponível: AUTH_JWT_SECRET não configurado no servidor.",
    });
    return;
  }
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) {
    res.status(401).json({ message: "Autenticação necessária. Faça login." });
    return;
  }
  const claims = verifyToken(auth.slice(7));
  if (!claims) {
    res.status(401).json({ message: "Sessão inválida ou expirada. Faça login novamente." });
    return;
  }
  try {
    const rows = await db.select().from(usersTable).where(eq(usersTable.id, claims.sub)).limit(1);
    const row = rows[0];
    if (!row) {
      res.status(401).json({ message: "Sessão inválida. Faça login novamente." });
      return;
    }
    req.user = { id: row.id, email: row.email, name: row.name, isPremium: row.isPremium };
    next();
  } catch {
    res.status(500).json({ message: "Erro interno ao validar a sessão." });
  }
}

// ── Usuário opcional (rotas públicas que aceitam token) ─────────────────────
// Rotas públicas (chat, analysis explain=online, meta-reasoning) continuam
// abertas sem login, mas se vier um Bearer válido o userId é usado — ex.:
// para preferir a chave de IA salva pelo usuário. Token ausente/inválido
// devolve null e a rota segue no comportamento público (chave de env).
// Não consulta o banco: o `sub` assinado basta para buscar as chaves do
// usuário (usuário apagado simplesmente não tem chaves salvas).
export function getOptionalUserId(req: Request): number | null {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) return null;
  const claims = verifyToken(auth.slice(7));
  return claims ? claims.sub : null;
}

// ── Resposta 503 padronizada quando o segredo não está configurado ───────────

export function authUnavailable(res: Response): void {
  res.status(503).json({
    message: "Autenticação indisponível: AUTH_JWT_SECRET não configurado no servidor.",
  });
}
