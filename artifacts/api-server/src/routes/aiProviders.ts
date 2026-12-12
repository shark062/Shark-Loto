import { Router, type Response } from "express";
import { logger } from "../lib/logger";
import { parseBody, aiProviderCreateSchema, aiProviderUpdateSchema } from "../lib/validation";
import {
  listProviders,
  addProvider,
  updateProvider,
  deleteProvider,
  testProvider,
  callBestProvider,
  getEvolutionLog,
  initDefaultProviders,
  providers,
  ProviderValidationError,
} from "../lib/aiProviders";
import { requireAuth } from "../lib/auth";
import { requireAdminAuth } from "../lib/adminAuth";

const router = Router();

// Auditoria 2026-12-12: mutações de provider (criar/editar/excluir/testar/
// sync) exigem o token do painel admin e baseUrl só dentro da allowlist de
// hosts oficiais. A listagem pública não expõe baseUrl nem máscara de chave.

function providerError(res: Response, err: unknown, action: string): void {
  if (err instanceof ProviderValidationError) {
    res.status(400).json({ message: err.message });
    return;
  }
  logger.error({ err }, `aiProviders: falha ao ${action} provider`);
  res.status(500).json({ message: `Erro interno ao ${action} provider` });
}

router.get("/", (_req, res) => {
  res.json(listProviders());
});

router.get("/evolution", (req, res) => {
  const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);
  // Público sem os detalhes internos (mensagens de erro do provider).
  const log = getEvolutionLog(limit).map(({ details: _details, ...entry }) => entry);
  res.json({ log });
});

router.post("/", requireAdminAuth, async (req, res) => {
  // (2.9) apiKey NÃO é mais aceito: chaves de IA só vivem em env vars.
  const body = parseBody(aiProviderCreateSchema, req, res);
  if (!body) return;
  try {
    const { provider } = await addProvider(body);
    const { apiKey: _apiKey, baseUrl: _baseUrl, ...safe } = provider;
    res.status(201).json(safe);
  } catch (err) {
    providerError(res, err, "criar");
  }
});

router.put("/:id", requireAdminAuth, async (req, res) => {
  const body = parseBody(aiProviderUpdateSchema, req, res);
  if (!body) return;
  try {
    const updated = await updateProvider(req.params.id as string, body);
    if (!updated) { res.status(404).json({ message: "Provider não encontrado" }); return; }
    const { apiKey: _apiKey, baseUrl: _baseUrl, ...safe } = updated;
    res.json(safe);
  } catch (err) {
    providerError(res, err, "atualizar");
  }
});

router.patch("/:id", requireAdminAuth, async (req, res) => {
  const body = parseBody(aiProviderUpdateSchema, req, res);
  if (!body) return;
  try {
    const updated = await updateProvider(req.params.id as string, body);
    if (!updated) { res.status(404).json({ message: "Provider não encontrado" }); return; }
    const { apiKey: _apiKey, baseUrl: _baseUrl, ...safe } = updated;
    res.json(safe);
  } catch (err) {
    providerError(res, err, "atualizar");
  }
});

router.delete("/:id", requireAdminAuth, async (req, res) => {
  try {
    const ok = await deleteProvider(req.params.id as string);
    if (!ok) { res.status(404).json({ message: "Provider não encontrado" }); return; }
    res.json({ success: true });
  } catch (err) {
    providerError(res, err, "remover");
  }
});

router.post("/:id/test", requireAdminAuth, async (req, res) => {
  try {
    const result = await testProvider(req.params.id as string);
    res.json(result);
  } catch (err) {
    providerError(res, err, "testar");
  }
});

router.post("/sync-env", requireAdminAuth, async (_req, res) => {
  try {
    const before = [...providers.values()].filter(p => p.enabled).length;
    await initDefaultProviders();
    const after = [...providers.values()].filter(p => p.enabled).length;
    const { providers: list } = listProviders();
    res.json({
      success: true,
      message: "Providers sincronizados das variáveis de ambiente",
      before,
      after,
      providers: list.map(p => ({ name: p.name, type: p.type, enabled: p.enabled, hasEnvKey: p.hasEnvKey })),
    });
  } catch (err) {
    providerError(res, err, "sincronizar");
  }
});

// Chat direto com provider gasta chave (do usuário ou de env): exige login.
router.post("/chat", requireAuth, async (req, res) => {
  const { prompt, systemPrompt } = req.body ?? {};
  if (!prompt || typeof prompt !== "string") {
    res.status(400).json({ message: "prompt é obrigatório" });
    return;
  }
  try {
    const text = await callBestProvider(prompt, systemPrompt, req.user!.id);
    res.json({ text });
  } catch (err) {
    logger.error({ err }, "aiProviders/chat: todos os providers falharam");
    res.status(503).json({ message: "Nenhum provider de IA disponível no momento" });
  }
});

export default router;
