import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "crypto";
import { db, userAiKeysTable } from "@workspace/db";
import { and, asc, eq } from "drizzle-orm";
import { getAuthSecret } from "./auth";
import { logger } from "./logger";

// ── Chaves de API do usuário (Provedores IA) ────────────────────────────────
// O usuário salva a própria chave de cada provedor; uma vez salva, ela NUNCA
// volta para o cliente — a API só devolve provider, keyHint (últimos 4
// caracteres) e model. Para trocar, o usuário substitui (PUT) ou exclui
// (DELETE).
//
// Criptografia: AES-256-GCM com chave de 32 bytes derivada via HKDF-SHA256
// do AUTH_JWT_SECRET (o mesmo segredo do login, já exigido com 32+
// caracteres). info = "loto-shark-ai-keys-v1" separa esta derivação de
// qualquer outro uso do segredo; o salt é uma constante fixa da aplicação
// ("loto-shark-ai-keys-salt-v1") — o salt do HKDF não é segredo, ele só
// precisa ser estável para a mesma chave ser derivada a cada boot.
// Consequência honesta: se o AUTH_JWT_SECRET for trocado, as chaves salvas
// deixam de descriptografar e o usuário precisa salvá-las de novo (o
// resolvedor cai para a chave de env nesse caso, sem quebrar a chamada).
//
// Formato gravado em encrypted_key: "iv:tag:ciphertext", cada parte em
// base64 (iv de 12 bytes aleatório por chave, tag GCM de 16 bytes).
//
// Sem AUTH_JWT_SECRET válido (ausente ou < 32 chars) NADA é gravado: as
// rotas respondem 503. Nunca existe caminho de gravar chave em texto puro,
// e a chave descriptografada só existe em memória no servidor, na hora da
// chamada ao provedor. Nunca logar a chave (nem parcial além do hint).

const HKDF_INFO = "loto-shark-ai-keys-v1";
const HKDF_SALT = "loto-shark-ai-keys-salt-v1";

// Cache da chave derivada (re-deriva se o segredo mudar em runtime).
let cachedSecret: string | null = null;
let cachedKey: Buffer | null = null;

function getEncryptionKey(): Buffer | null {
  const secret = getAuthSecret(); // null se ausente ou < 32 caracteres
  if (!secret) return null;
  if (cachedKey && cachedSecret === secret) return cachedKey;
  cachedKey = Buffer.from(
    hkdfSync("sha256", secret, HKDF_SALT, HKDF_INFO, 32),
  );
  cachedSecret = secret;
  return cachedKey;
}

/** true quando dá para criptografar/descriptografar (segredo válido). */
export function isUserAiKeysConfigured(): boolean {
  return getEncryptionKey() !== null;
}

/** Últimos 4 caracteres da chave — o máximo que a tela pode mostrar. */
export function keyHintFor(apiKey: string): string {
  return apiKey.slice(-4);
}

/** Criptografa para gravar. Devolve null sem segredo válido (nunca texto puro). */
export function encryptApiKey(apiKey: string): string | null {
  const key = getEncryptionKey();
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(apiKey, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    iv.toString("base64"),
    tag.toString("base64"),
    ciphertext.toString("base64"),
  ].join(":");
}

/** Descriptografa no servidor. Devolve null se o formato/tag não conferir. */
export function decryptApiKey(stored: string): string | null {
  const key = getEncryptionKey();
  if (!key) return null;
  const parts = stored.split(":");
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], "base64");
    const tag = Buffer.from(parts[1], "base64");
    const ciphertext = Buffer.from(parts[2], "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

// ── Persistência ─────────────────────────────────────────────────────────────

export interface UserAiKeyMeta {
  provider: string;
  keyHint: string;
  model: string | null;
  updatedAt: string;
}

/** Lista só os metadados das chaves do usuário — nunca a chave/ciphertext. */
export async function listUserAiKeys(userId: number): Promise<UserAiKeyMeta[]> {
  const rows = await db
    .select({
      provider: userAiKeysTable.provider,
      keyHint: userAiKeysTable.keyHint,
      model: userAiKeysTable.model,
      updatedAt: userAiKeysTable.updatedAt,
    })
    .from(userAiKeysTable)
    .where(eq(userAiKeysTable.userId, userId))
    .orderBy(asc(userAiKeysTable.provider));
  return rows.map((r) => ({
    provider: r.provider,
    keyHint: r.keyHint,
    model: r.model,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

/**
 * Salva ou substitui a chave do usuário para o provedor (upsert por
 * user_id+provider). Devolve os metadados, ou null se a criptografia não
 * estiver configurada (o chamador responde 503 — nada é gravado).
 */
export async function upsertUserAiKey(
  userId: number,
  provider: string,
  apiKey: string,
  model: string | null,
): Promise<{ provider: string; keyHint: string; model: string | null } | null> {
  const encryptedKey = encryptApiKey(apiKey);
  if (!encryptedKey) return null;
  const keyHint = keyHintFor(apiKey);
  await db
    .insert(userAiKeysTable)
    .values({ userId, provider, encryptedKey, keyHint, model })
    .onConflictDoUpdate({
      target: [userAiKeysTable.userId, userAiKeysTable.provider],
      set: { encryptedKey, keyHint, model, updatedAt: new Date() },
    });
  logger.info({ userId, provider, keyHint }, "Chave de IA do usuário salva (criptografada)");
  return { provider, keyHint, model };
}

/** Remove a chave do usuário. false = não existia chave para o provedor. */
export async function deleteUserAiKey(userId: number, provider: string): Promise<boolean> {
  const deleted = await db
    .delete(userAiKeysTable)
    .where(
      and(
        eq(userAiKeysTable.userId, userId),
        eq(userAiKeysTable.provider, provider),
      ),
    )
    .returning({ id: userAiKeysTable.id });
  if (deleted.length > 0) {
    logger.info({ userId, provider }, "Chave de IA do usuário excluída");
  }
  return deleted.length > 0;
}

export interface ResolvedUserKey {
  apiKey: string;
  model: string | null;
}

/**
 * Chave descriptografada do usuário para um provedor (uso interno, na hora
 * da chamada). Null se não houver chave salva ou se ela não descriptografar
 * (ex.: AUTH_JWT_SECRET trocado depois de salvar).
 */
export async function getUserAiKey(
  userId: number,
  provider: string,
): Promise<ResolvedUserKey | null> {
  const rows = await db
    .select({
      encryptedKey: userAiKeysTable.encryptedKey,
      model: userAiKeysTable.model,
    })
    .from(userAiKeysTable)
    .where(
      and(
        eq(userAiKeysTable.userId, userId),
        eq(userAiKeysTable.provider, provider),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const apiKey = decryptApiKey(row.encryptedKey);
  if (!apiKey) {
    logger.warn(
      { userId, provider },
      "Chave de IA do usuário não descriptografou (AUTH_JWT_SECRET trocado?) — usuário precisa salvar de novo",
    );
    return null;
  }
  return { apiKey, model: row.model };
}

/** Todas as chaves do usuário de uma vez (provider → chave+modelo). */
export async function getUserAiKeysMap(
  userId: number,
): Promise<Map<string, ResolvedUserKey>> {
  const rows = await db
    .select({
      provider: userAiKeysTable.provider,
      encryptedKey: userAiKeysTable.encryptedKey,
      model: userAiKeysTable.model,
    })
    .from(userAiKeysTable)
    .where(eq(userAiKeysTable.userId, userId));
  const map = new Map<string, ResolvedUserKey>();
  for (const row of rows) {
    const apiKey = decryptApiKey(row.encryptedKey);
    if (!apiKey) {
      logger.warn(
        { userId, provider: row.provider },
        "Chave de IA do usuário não descriptografou (AUTH_JWT_SECRET trocado?) — usuário precisa salvar de novo",
      );
      continue;
    }
    map.set(row.provider, { apiKey, model: row.model });
  }
  return map;
}
