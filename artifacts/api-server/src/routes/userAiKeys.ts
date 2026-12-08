import { Router, type Request, type Response } from "express";
import { requireAuth } from "../lib/auth";
import { parseBody, userAiKeySchema } from "../lib/validation";
import { PROVIDER_TYPES, testUserProviderKey } from "../lib/aiProviders";
import {
  deleteUserAiKey,
  getUserAiKey,
  isUserAiKeysConfigured,
  listUserAiKeys,
  upsertUserAiKey,
} from "../lib/userAiKeys";
import { logger } from "../lib/logger";

// ── Chaves de API do usuário (Provedores IA) ────────────────────────────────
// Montado em /api/user/ai-keys (app.ts). Tudo exige JWT; o user_id vem
// sempre do token, nunca do corpo.
//
// Segurança: a chave salva NUNCA é devolvida — nem em texto puro, nem
// criptografada. GET/PUT devolvem só { provider, keyHint, model } (hint =
// últimos 4 caracteres). Para trocar: PUT de novo (substitui) ou DELETE.
// Sem AUTH_JWT_SECRET válido, tudo responde 503 e nada é gravado.

const router = Router();

function unavailable(res: Response): boolean {
  if (isUserAiKeysConfigured()) return false;
  res.status(503).json({
    message:
      "Chaves de API indisponíveis: o servidor não tem AUTH_JWT_SECRET válido configurado.",
  });
  return true;
}

/** Provedor da URL validado contra a allowlist (tipos de aiProviders). */
function parseProvider(req: Request, res: Response): string | null {
  const provider = String(req.params.provider ?? "").trim().toLowerCase();
  if (!PROVIDER_TYPES.includes(provider)) {
    res.status(400).json({
      message: `Provedor inválido. Provedores aceitos: ${PROVIDER_TYPES.join(", ")}.`,
    });
    return null;
  }
  return provider;
}

// GET /api/user/ai-keys — metadados das chaves salvas do usuário logado.
router.get("/", requireAuth, async (req: Request, res: Response) => {
  if (unavailable(res)) return;
  try {
    res.json(await listUserAiKeys(req.user!.id));
  } catch (err) {
    logger.error({ err }, "user/ai-keys: falha ao listar chaves");
    res.status(500).json({ message: "Erro ao listar suas chaves de API" });
  }
});

// PUT /api/user/ai-keys/:provider — salva ou substitui a chave (criptografada).
router.put("/:provider", requireAuth, async (req: Request, res: Response) => {
  if (unavailable(res)) return;
  const provider = parseProvider(req, res);
  if (!provider) return;
  const body = parseBody(userAiKeySchema, req, res);
  if (!body) return;
  try {
    const model = body.model?.trim() ? body.model.trim() : null;
    const saved = await upsertUserAiKey(req.user!.id, provider, body.apiKey, model);
    if (!saved) {
      // Sem segredo válido nada é gravado (nunca texto puro).
      unavailable(res);
      return;
    }
    res.json(saved);
  } catch (err) {
    logger.error({ err, provider }, "user/ai-keys: falha ao salvar chave");
    res.status(500).json({ message: "Erro ao salvar a chave de API" });
  }
});

// DELETE /api/user/ai-keys/:provider — exclui a chave salva.
router.delete("/:provider", requireAuth, async (req: Request, res: Response) => {
  if (unavailable(res)) return;
  const provider = parseProvider(req, res);
  if (!provider) return;
  try {
    const deleted = await deleteUserAiKey(req.user!.id, provider);
    if (!deleted) {
      res.status(404).json({ message: "Nenhuma chave salva para este provedor." });
      return;
    }
    res.json({ success: true, provider });
  } catch (err) {
    logger.error({ err, provider }, "user/ai-keys: falha ao excluir chave");
    res.status(500).json({ message: "Erro ao excluir a chave de API" });
  }
});

// POST /api/user/ai-keys/:provider/test — chamada real mínima ao provedor
// com a chave salva. Responde sempre { ok } / { ok: false, error } (200):
// o resultado do teste é dado, não erro HTTP. A chave nunca aparece na
// resposta nem no log.
router.post("/:provider/test", requireAuth, async (req: Request, res: Response) => {
  if (unavailable(res)) return;
  const provider = parseProvider(req, res);
  if (!provider) return;
  try {
    const saved = await getUserAiKey(req.user!.id, provider);
    if (!saved) {
      res.json({
        ok: false,
        error: "Nenhuma chave utilizável salva para este provedor. Salve uma chave antes de testar.",
      });
      return;
    }
    res.json(await testUserProviderKey(provider, saved.apiKey, saved.model));
  } catch (err) {
    logger.error({ err, provider }, "user/ai-keys: falha ao testar chave");
    res.json({
      ok: false,
      error: "Não foi possível testar a chave agora. Tente novamente em instantes.",
    });
  }
});

export default router;
