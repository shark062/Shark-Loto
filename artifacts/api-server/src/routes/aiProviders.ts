import { Router } from "express";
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
} from "../lib/aiProviders";
import { getOptionalUserId } from "../lib/auth";

const router = Router();

router.get("/", (_req, res) => {
  res.json(listProviders());
});

router.get("/evolution", (req, res) => {
  const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);
  res.json({ log: getEvolutionLog(limit) });
});

router.post("/", async (req, res) => {
  // (2.9) apiKey NÃO é mais aceito: chaves de IA só vivem em env vars.
  const body = parseBody(aiProviderCreateSchema, req, res);
  if (!body) return;
  try {
    const { provider } = await addProvider(body);
    res.status(201).json({ ...provider, apiKey: undefined });
  } catch (err) {
    logger.error({ err }, "aiProviders: falha ao criar provider");
    res.status(500).json({ message: "Erro interno ao criar provider" });
  }
});

router.put("/:id", async (req, res) => {
  const body = parseBody(aiProviderUpdateSchema, req, res);
  if (!body) return;
  try {
    const updated = await updateProvider(req.params.id, body);
    if (!updated) { res.status(404).json({ message: "Provider não encontrado" }); return; }
    res.json({ ...updated, apiKey: undefined });
  } catch (err) {
    logger.error({ err }, "aiProviders: falha ao atualizar provider");
    res.status(500).json({ message: "Erro interno ao atualizar provider" });
  }
});

router.patch("/:id", async (req, res) => {
  const body = parseBody(aiProviderUpdateSchema, req, res);
  if (!body) return;
  try {
    const updated = await updateProvider(req.params.id, body);
    if (!updated) { res.status(404).json({ message: "Provider não encontrado" }); return; }
    res.json({ ...updated, apiKey: undefined });
  } catch (err) {
    logger.error({ err }, "aiProviders: falha ao atualizar provider");
    res.status(500).json({ message: "Erro interno ao atualizar provider" });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const ok = await deleteProvider(req.params.id);
    if (!ok) { res.status(404).json({ message: "Provider não encontrado" }); return; }
    res.json({ success: true });
  } catch (err) {
    logger.error({ err }, "aiProviders: falha ao remover provider");
    res.status(500).json({ message: "Erro interno ao remover provider" });
  }
});

router.post("/:id/test", async (req, res) => {
  try {
    const result = await testProvider(req.params.id);
    res.json(result);
  } catch (err) {
    logger.error({ err }, "aiProviders: falha ao testar provider");
    res.status(500).json({ message: "Erro interno ao testar provider" });
  }
});

router.post("/sync-env", async (_req, res) => {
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
    logger.error({ err }, "aiProviders: falha ao sincronizar providers do env");
    res.status(500).json({ message: "Erro interno ao sincronizar providers" });
  }
});

router.post("/chat", async (req, res) => {
  const { prompt, systemPrompt } = req.body;
  if (!prompt) { res.status(400).json({ message: "prompt é obrigatório" }); return; }
  try {
    const text = await callBestProvider(prompt, systemPrompt, getOptionalUserId(req));
    res.json({ text });
  } catch (err) {
    logger.error({ err }, "aiProviders/chat: todos os providers falharam");
    res.status(503).json({ message: "Nenhum provider de IA disponível no momento" });
  }
});

export default router;
