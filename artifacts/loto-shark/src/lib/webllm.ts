/**
 * IA local on-device via WebLLM + Qwen pequeno (Fase 4).
 *
 * - Carregamento PREGUIÇOSO: o pacote @mlc-ai/web-llm só é importado quando
 *   o usuário ativa a IA local no painel (AIProviders) — nunca no boot.
 * - Só roda se o aparelho suportar WebGPU; senão, degrada para a explicação
 *   do motor estatístico sem quebrar nada.
 * - Os pesos do modelo NUNCA entram no repo: são baixados em runtime pelo
 *   usuário (cache do navegador, ~1 GB) na primeira ativação.
 * - Uso restrito a explicações em linguagem natural dos padrões históricos
 *   — nunca para "prever" sorteios.
 */
import type { MLCEngineInterface } from "@mlc-ai/web-llm";

/** Qwen 2.5 1.5B Instruct, quantizado (q4f16) — cabe em aparelhos comuns. */
export const LOCAL_MODEL_ID = "Qwen2.5-1.5B-Instruct-q4f16_1-MLC";

export const WEBLLM_ENABLED_KEY = "shark.webllm.enabled";

let enginePromise: Promise<MLCEngineInterface> | null = null;

export function isWebLLMEnabled(): boolean {
  try {
    return localStorage.getItem(WEBLLM_ENABLED_KEY) === "1";
  } catch {
    return false;
  }
}

export function setWebLLMEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(WEBLLM_ENABLED_KEY, enabled ? "1" : "0");
  } catch {
    /* ignora */
  }
}

export function isWebGPUSupported(): boolean {
  return typeof navigator !== "undefined" && "gpu" in navigator;
}

export type WebLLMProgress = { progress: number; text: string };

/**
 * Carrega o motor local (baixa os pesos na primeira vez). Devolve o engine
 * pronto. Lança erro legível se o aparelho não suportar ou o pacote falhar.
 */
export async function loadLocalEngine(
  onProgress?: (p: WebLLMProgress) => void,
): Promise<MLCEngineInterface> {
  if (!isWebGPUSupported()) {
    throw new Error("Este aparelho/navegador não suporta WebGPU — a IA local não pode rodar aqui. A explicação do motor estatístico continua disponível.");
  }
  if (!enginePromise) {
    enginePromise = (async () => {
      const { CreateMLCEngine } = await import("@mlc-ai/web-llm");
      const engine = await CreateMLCEngine(LOCAL_MODEL_ID, {
        initProgressCallback: (report) => {
          onProgress?.({ progress: report.progress, text: report.text });
        },
      });
      return engine;
    })().catch((err) => {
      enginePromise = null;
      throw err;
    });
  }
  return enginePromise;
}

/** Descarrega o motor local e libera memória. */
export async function unloadLocalEngine(): Promise<void> {
  if (!enginePromise) return;
  try {
    const engine = await enginePromise;
    await engine.unload();
  } catch {
    /* ignora */
  }
  enginePromise = null;
}

const HONEST_SYSTEM =
  "Você explica padrões HISTÓRICOS de loterias em português. Regras absolutas: " +
  "nunca afirme que é possível prever sorteios; nunca afirme que qualquer estratégia " +
  "aumenta a probabilidade de acerto — cada combinação tem a mesma probabilidade e " +
  "cada sorteio é independente. Descreva apenas o que os dados mostram e seja curto (no máximo 6 frases).";

/**
 * Explica um resumo de análise com o Qwen local. O resumo vem do motor
 * estatístico (servidor ou offline) — o modelo só transforma em texto.
 */
export async function explainWithLocalAI(
  summary: string,
  onProgress?: (p: WebLLMProgress) => void,
): Promise<string> {
  const engine = await loadLocalEngine(onProgress);
  const reply = await engine.chat.completions.create({
    messages: [
      { role: "system", content: HONEST_SYSTEM },
      { role: "user", content: summary },
    ],
    temperature: 0.3,
    max_tokens: 400,
  });
  const text = reply.choices[0]?.message?.content ?? "";
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("A IA local não devolveu explicação.");
  }
  return text.trim();
}
