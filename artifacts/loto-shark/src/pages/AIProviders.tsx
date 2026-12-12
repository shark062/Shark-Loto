import { apiFetch } from "@/lib/queryClient";
import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Brain, CheckCircle, ChevronDown, Cpu, Download, LogIn, Loader2, RefreshCw, Trash2, Zap } from "lucide-react";
import { NeonCard } from "@/components/NeonCard";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import {
  LOCAL_MODEL_ID,
  explainWithLocalAI,
  isWebGPUSupported,
  isWebLLMEnabled,
  loadLocalEngine,
  setWebLLMEnabled,
  unloadLocalEngine,
  type WebLLMProgress,
} from "@/lib/webllm";

type AIProviderType =
  | "openai" | "anthropic" | "gemini" | "deepseek"
  | "groq" | "mistral" | "cohere" | "together" | "openrouter" | "qwen" | "custom";

interface ProviderConfig {
  id: string;
  type: AIProviderType;
  name: string;
  model: string;
  enabled: boolean;
  priority: number;
  totalCalls: number;
  successCalls: number;
  successRate: number;
  avgLatencyMs: number;
  lastUsed?: string;
  lastError?: string;
  apiKey?: string;
  hasEnvKey?: boolean;
  healthStatus?: string;
}

interface EvolutionEntry {
  timestamp: string;
  providerName: string;
  action: string;
  latencyMs?: number;
  details?: string;
}

const PROVIDER_LABELS: Record<AIProviderType, { label: string; color: string }> = {
  openai:      { label: "OpenAI",                    color: "text-green-400"  },
  anthropic:   { label: "Anthropic (Claude)",         color: "text-orange-400" },
  gemini:      { label: "Google Gemini",              color: "text-blue-400"   },
  deepseek:    { label: "DeepSeek",                   color: "text-purple-400" },
  groq:        { label: "Groq",                       color: "text-yellow-400" },
  mistral:     { label: "Mistral",                    color: "text-red-400"    },
  cohere:      { label: "Cohere",                     color: "text-pink-400"   },
  together:    { label: "Together AI",                color: "text-cyan-400"   },
  openrouter:  { label: "OpenRouter",                 color: "text-cyan-400"   },
  qwen:        { label: "Qwen (Alibaba)",             color: "text-violet-400" },
  custom:      { label: "API Custom",                 color: "text-gray-400"   },
};

const ACTION_ICONS: Record<string, string> = {
  call: "📡", success: "✅", error: "❌", promoted: "⬆️", demoted: "⬇️",
};

// ── Minhas chaves de API (chaves do próprio usuário) ────────────────────────
// A chave em si NUNCA volta da API: o GET devolve só provider/keyHint/model.
// Depois de salva, ela não é exibida — só dá para testar, substituir ou excluir.
// "custom" fica fora: sem campo de URL base no contrato, não há onde usá-la.
const USER_KEY_PROVIDERS: Exclude<AIProviderType, "custom">[] = [
  "openai", "anthropic", "gemini", "deepseek", "groq",
  "mistral", "cohere", "together", "openrouter", "qwen",
];

interface UserApiKey {
  provider: string;
  keyHint: string;
  model?: string | null;
  updatedAt?: string;
}

const USER_KEYS_QUERY_KEY = ["/api/user/ai-keys"] as const;

async function readApiError(res: Response): Promise<string> {
  try {
    const data = await res.clone().json();
    if (typeof data?.error === "string" && data.error) return data.error;
    if (typeof data?.message === "string" && data.message) return data.message;
  } catch {
    // corpo não-JSON: cai para o status abaixo
  }
  return `Erro ${res.status}${res.statusText ? `: ${res.statusText}` : ""}`;
}

const keyInputClass =
  "w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white " +
  "placeholder:text-gray-500 outline-none focus:border-cyan-500/60 disabled:opacity-60";
const primaryBtnClass =
  "flex items-center gap-1.5 px-3 py-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 " +
  "hover:bg-cyan-500/20 text-cyan-400 hover:text-cyan-300 font-medium text-xs transition-all " +
  "disabled:opacity-60 disabled:cursor-not-allowed shrink-0";
const neutralBtnClass =
  "flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/10 bg-white/5 " +
  "hover:bg-white/10 text-gray-300 font-medium text-xs transition-all " +
  "disabled:opacity-60 disabled:cursor-not-allowed shrink-0";
const dangerBtnClass =
  "flex items-center gap-1.5 px-3 py-2 rounded-xl border border-red-500/40 bg-red-500/10 " +
  "hover:bg-red-500/20 text-red-400 font-medium text-xs transition-all " +
  "disabled:opacity-60 disabled:cursor-not-allowed shrink-0";

function ProviderKeyRow({
  provider,
  saved,
}: {
  provider: Exclude<AIProviderType, "custom">;
  saved?: UserApiKey;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { label } = PROVIDER_LABELS[provider];

  // A chave digitada vive só neste estado do campo — nunca em storage.
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busy, setBusy] = useState<"save" | "test" | "delete" | null>(null);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: USER_KEYS_QUERY_KEY });

  const openReplace = () => {
    setApiKey("");
    setModel(saved?.model ?? "");
    setConfirmingDelete(false);
    setReplacing(true);
  };

  const cancelReplace = () => {
    setApiKey("");
    setModel("");
    setReplacing(false);
  };

  const save = async () => {
    const key = apiKey.trim();
    if (!key || busy) return;
    setBusy("save");
    try {
      const res = await apiFetch(`/api/user/ai-keys/${provider}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKey: key,
          ...(model.trim() ? { model: model.trim() } : {}),
        }),
      });
      if (!res.ok) throw new Error(await readApiError(res));
      // Limpa o campo imediatamente: a chave não fica na tela nem no estado.
      setApiKey("");
      setModel("");
      setReplacing(false);
      await invalidate();
      toast({
        title: "Chave salva",
        description: `Sua chave do ${label} foi salva. Por segurança, ela não será exibida — só é possível testar, substituir ou excluir.`,
      });
    } catch (err) {
      toast({
        title: "Não foi possível salvar a chave",
        description: err instanceof Error ? err.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    if (busy) return;
    setBusy("test");
    try {
      const res = await apiFetch(`/api/user/ai-keys/${provider}/test`, {
        method: "POST",
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        toast({
          title: "Chave funcionando",
          description: `O teste da sua chave do ${label} deu certo.`,
        });
      } else {
        toast({
          title: "Teste da chave falhou",
          description:
            (typeof data?.error === "string" && data.error) ||
            (await readApiError(res)),
          variant: "destructive",
        });
      }
    } catch (err) {
      toast({
        title: "Teste da chave falhou",
        description: err instanceof Error ? err.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (busy) return;
    setBusy("delete");
    try {
      const res = await apiFetch(`/api/user/ai-keys/${provider}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(await readApiError(res));
      setConfirmingDelete(false);
      await invalidate();
      toast({
        title: "Chave excluída",
        description: `Sua chave do ${label} foi removida.`,
      });
    } catch (err) {
      toast({
        title: "Não foi possível excluir a chave",
        description: err instanceof Error ? err.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  const showForm = !saved || replacing;
  const updatedLabel = saved?.updatedAt
    ? new Date(saved.updatedAt).toLocaleDateString("pt-BR")
    : null;

  return (
    <div>
      {saved && !replacing && (
          <span className="text-xs text-green-400 flex items-center gap-1">
            <CheckCircle className="w-3.5 h-3.5" />
            Chave salva ••••{saved.keyHint}
            {saved.model ? <span className="text-gray-400 font-mono">· {saved.model}</span> : null}
            {updatedLabel ? <span className="text-gray-500">· atualizada em {updatedLabel}</span> : null}
          </span>
      )}

      {showForm ? (
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void save(); }}
            placeholder={replacing ? `Cole a nova chave do ${label}` : `Cole sua chave de API do ${label}`}
            aria-label={`Chave de API do ${label}`}
            disabled={busy !== null}
            className={`${keyInputClass} sm:flex-[2]`}
          />
          <input
            type="text"
            autoComplete="off"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void save(); }}
            placeholder="Modelo (opcional)"
            aria-label={`Modelo do ${label} (opcional)`}
            disabled={busy !== null}
            className={`${keyInputClass} sm:flex-1`}
          />
          <div className="flex gap-2">
            <button
              onClick={() => void save()}
              disabled={busy !== null || !apiKey.trim()}
              className={primaryBtnClass}
            >
              {busy === "save" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {busy === "save" ? "Salvando…" : "Salvar"}
            </button>
            {replacing && (
              <button onClick={cancelReplace} disabled={busy !== null} className={neutralBtnClass}>
                Cancelar
              </button>
            )}
          </div>
        </div>
      ) : confirmingDelete ? (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-gray-300">
            Excluir sua chave do {label}? Isso não pode ser desfeito.
          </span>
          <button onClick={() => void remove()} disabled={busy !== null} className={dangerBtnClass}>
            {busy === "delete" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {busy === "delete" ? "Excluindo…" : "Sim, excluir"}
          </button>
          <button
            onClick={() => setConfirmingDelete(false)}
            disabled={busy !== null}
            className={neutralBtnClass}
          >
            Cancelar
          </button>
        </div>
      ) : (
        <div className="flex gap-2 flex-wrap">
          <button onClick={() => void test()} disabled={busy !== null} className={neutralBtnClass}>
            {busy === "test"
              ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
              : <Zap className="w-3.5 h-3.5" />}
            {busy === "test" ? "Testando…" : "Testar"}
          </button>
          <button onClick={openReplace} disabled={busy !== null} className={neutralBtnClass}>
            <RefreshCw className="w-3.5 h-3.5" />
            Substituir
          </button>
          <button
            onClick={() => setConfirmingDelete(true)}
            disabled={busy !== null}
            className={dangerBtnClass}
          >
            <Trash2 className="w-3.5 h-3.5" />
            Excluir
          </button>
        </div>
      )}
    </div>
  );
}

function useMyApiKeys() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const query = useQuery<UserApiKey[]>({
    queryKey: USER_KEYS_QUERY_KEY,
    enabled: isAuthenticated,
    retry: false,
    queryFn: async () => {
      const res = await apiFetch("/api/user/ai-keys");
      if (!res.ok) throw new Error(await readApiError(res));
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    },
  });
  return { isAuthenticated, authLoading, ...query };
}

export default function AIProviders() {
  const [providers, setProviders]       = useState<ProviderConfig[]>([]);
  const [evolutionLog, setEvolutionLog] = useState<EvolutionEntry[]>([]);
  const [showLog, setShowLog]           = useState(false);
  const [loading, setLoading]           = useState(false);
  const [expanded, setExpanded]         = useState<string | null>(null);
  const [showWebllm, setShowWebllm]     = useState(false);
  const { isAuthenticated, authLoading, data: savedKeys, isLoading: keysLoading, isError: keysError, refetch: refetchKeys, isRefetching: keysRefetching } = useMyApiKeys();

  // ── IA local on-device (WebLLM + Qwen — Fase 4) ──────────────────────────
  // Carregamento preguiçoso: o modelo só baixa quando o usuário ativa aqui.
  const [webllmEnabled, setWebllmEnabledState] = useState(isWebLLMEnabled());
  const [webllmStatus, setWebllmStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [webllmProgress, setWebllmProgress] = useState<WebLLMProgress | null>(null);
  const [webllmError, setWebllmError] = useState<string | null>(null);
  const [webllmTest, setWebllmTest] = useState<string | null>(null);
  const webgpuSupported = isWebGPUSupported();

  const toggleWebLLM = (enabled: boolean) => {
    setWebLLMEnabled(enabled);
    setWebllmEnabledState(enabled);
    if (!enabled) {
      void unloadLocalEngine();
      setWebllmStatus("idle");
      setWebllmTest(null);
      setWebllmError(null);
    }
  };

  const testWebLLM = async () => {
    setWebllmStatus("loading");
    setWebllmError(null);
    setWebllmTest(null);
    try {
      await loadLocalEngine((p) => setWebllmProgress(p));
      const text = await explainWithLocalAI(
        "Modalidade: Lotofácil. Sorteios analisados: 30. Dezenas mais frequentes: 15 (23x), 13 (22x), 23 (21x). " +
          "Dezena há mais tempo sem sair: 19 (7 concursos). Soma média: 198,2. Paridade média: 7,1 pares por concurso. " +
          "Explique esses padrões em linguagem simples.",
      );
      setWebllmTest(text);
      setWebllmStatus("ready");
    } catch (err) {
      setWebllmStatus("error");
      setWebllmError(err instanceof Error ? err.message : String(err));
    }
  };

  const fetchData = async () => {
    setLoading(true);
    try {
      const [provRes, logRes] = await Promise.all([
        apiFetch("/api/ai-providers"),
        apiFetch("/api/ai-providers/evolution?limit=30"),
      ]);
      const provData = await provRes.json();
      const logData  = await logRes.json();
      setProviders(provData.providers || []);
      setEvolutionLog(logData.log || []);
    } catch (e) {
      console.error("Erro ao carregar providers:", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 30000);
    return () => clearInterval(interval);
  }, []);

  const info = (type: AIProviderType) => PROVIDER_LABELS[type] ?? { label: type, color: "text-gray-400" };
  const savedFor = (provider: string) =>
    savedKeys?.find((k) => k.provider === provider || (provider === "gemini" && k.provider === "google"));

  return (
    <div className="container mx-auto px-4 py-6 max-w-2xl">
      {/* Título enxuto */}
      <div className="flex items-center justify-between mb-5">
        <h1 className="text-xl font-bold text-white flex items-center gap-2">
          <Brain className="text-cyan-400 w-5 h-5" /> Provedores de IA
        </h1>
        <button
          onClick={fetchData}
          disabled={loading}
          aria-label="Atualizar"
          className="p-2 rounded-full border border-white/10 bg-white/5 text-gray-300 hover:text-white transition-all disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* IA local em destaque, simples */}
      <NeonCard className="mb-6 border border-green-500/25 bg-green-500/5">
        <div className="flex items-center gap-3">
          <span className="relative shrink-0">
            <span className="block w-2.5 h-2.5 rounded-full bg-green-400" />
            <span className="absolute inset-0 rounded-full bg-green-400 animate-ping opacity-40" />
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-white font-semibold text-sm">IA local estatística — ativa</p>
            <p className="text-gray-400 text-xs mt-0.5">
              Funciona sem chave: frequências, atrasos, geração e chat com dados reais.
            </p>
          </div>
        </div>
      </NeonCard>

      {/* Provedores externos: lista enxuta, detalhe ao tocar */}
      <h2 className="text-sm font-semibold text-white mb-1">Provedores externos</h2>
      <p className="text-xs text-gray-500 mb-3">Opcionais. Toque num provedor para ver detalhes e configurar sua chave.</p>

      <NeonCard className="p-0 overflow-hidden mb-6">
        <div className="divide-y divide-white/5">
          {USER_KEY_PROVIDERS.map((type) => {
            const { label } = info(type);
            const p = providers.find((x) => x.type === type);
            const saved = savedFor(type);
            // Sem chave configurada o provider NÃO está funcionando:
            // está apenas registrado. Verde só com chave + sem falha total.
            const configured = !!p && (p.hasEnvKey === true || p.apiKey === "configurada");
            const isOperational = !!p && configured && p.enabled && !(p.totalCalls > 0 && p.successRate === 0);
            const status = saved
              ? { text: "Sua chave salva", cls: "text-green-400", dot: "bg-green-400" }
              : isOperational
                ? { text: "Funcionando", cls: "text-green-400", dot: "bg-green-400" }
                : configured
                  ? { text: "Com problema", cls: "text-yellow-400", dot: "bg-yellow-400" }
                  : { text: "Sem chave", cls: "text-gray-500", dot: "bg-gray-600" };
            const open = expanded === type;
            return (
              <div key={type}>
                <button
                  onClick={() => setExpanded(open ? null : type)}
                  aria-expanded={open}
                  className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-white/5 transition-colors"
                >
                  <span className={`w-2 h-2 rounded-full shrink-0 ${status.dot}`} />
                  <span className="flex-1 min-w-0 text-sm font-medium text-white truncate">{label}</span>
                  <span className={`text-xs shrink-0 ${status.cls}`}>{status.text}</span>
                  <ChevronDown className={`w-4 h-4 text-gray-500 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
                </button>
                {open && (
                  <div className="px-4 pb-4 pt-1 space-y-3">
                    {p && (
                      <p className="text-xs text-gray-500">
                        <span className="font-mono">{p.model}</span>
                        {p.totalCalls > 0 && <> · {Math.round(p.successRate * 100)}% sucesso · {p.totalCalls} chamadas</>}
                        {p.avgLatencyMs > 0 && <> · {Math.round(p.avgLatencyMs)}ms</>}
                        {configured && p.lastError && <span className="block text-red-400 mt-1">Último erro: {p.lastError}</span>}
                      </p>
                    )}
                    {authLoading || (isAuthenticated && keysLoading) ? (
                      <p className="text-xs text-gray-500">Carregando…</p>
                    ) : !isAuthenticated ? (
                      <Link href="/login" className="inline-flex items-center gap-2 text-xs font-medium text-cyan-400 hover:text-cyan-300">
                        <LogIn className="w-3.5 h-3.5" /> Faça login para salvar sua chave
                      </Link>
                    ) : keysError ? (
                      <button onClick={() => void refetchKeys()} disabled={keysRefetching} className="text-xs font-medium text-red-400 hover:text-red-300">
                        Não foi possível carregar suas chaves — tocar para tentar de novo
                      </button>
                    ) : (
                      <ProviderKeyRow provider={type} saved={saved} />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </NeonCard>
      <p className="text-[11px] text-gray-600 -mt-3 mb-6">
        Suas chaves ficam criptografadas no servidor e nunca são exibidas depois de salvas.
      </p>

      {/* IA no aparelho: recolhida por padrão */}
      <NeonCard className="p-0 overflow-hidden mb-4">
        <button
          onClick={() => setShowWebllm(!showWebllm)}
          aria-expanded={showWebllm}
          className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-white/5 transition-colors"
        >
          <Cpu className="w-4 h-4 text-violet-400 shrink-0" />
          <span className="flex-1 text-sm font-medium text-white">IA no aparelho (Qwen)</span>
          <span className="text-xs text-gray-500">{webllmEnabled ? "Ativada" : "Desativada"}</span>
          <ChevronDown className={`w-4 h-4 text-gray-500 shrink-0 transition-transform ${showWebllm ? "rotate-180" : ""}`} />
        </button>
        {showWebllm && (
          <div className="px-4 pb-4 pt-1">
            <p className="text-gray-400 text-xs leading-relaxed">
              Modelo pequeno ({LOCAL_MODEL_ID}) rodando no aparelho com WebGPU, sem enviar dados
              a servidor. Só explica padrões históricos; nunca prevê sorteios. Os pesos (~1 GB)
              baixam na primeira ativação.
            </p>
            {!webgpuSupported ? (
              <p className="text-amber-400 text-xs mt-2">Este aparelho/navegador não suporta WebGPU.</p>
            ) : (
              <div className="flex items-center gap-2 mt-3 flex-wrap">
                <button
                  onClick={() => toggleWebLLM(!webllmEnabled)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${webllmEnabled ? "bg-violet-500/30 text-violet-200" : "bg-white/10 text-gray-300"}`}
                >
                  {webllmEnabled ? "Desativar" : "Ativar"}
                </button>
                {webllmEnabled && (
                  <button
                    onClick={testWebLLM}
                    disabled={webllmStatus === "loading"}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/20 text-violet-300 text-xs font-medium disabled:opacity-60"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {webllmStatus === "loading"
                      ? `Carregando… ${webllmProgress ? Math.round(webllmProgress.progress * 100) : 0}%`
                      : webllmStatus === "ready" ? "Testar novamente" : "Carregar e testar"}
                  </button>
                )}
              </div>
            )}
            {webllmProgress && webllmStatus === "loading" && (
              <p className="text-[11px] text-gray-500 mt-2">{webllmProgress.text}</p>
            )}
            {webllmError && <p className="text-xs text-red-400 mt-2">{webllmError}</p>}
            {webllmTest && (
              <div className="mt-3 rounded-lg bg-black/40 p-3 text-xs text-gray-300 leading-relaxed">
                <span className="text-violet-300 font-semibold">Qwen local: </span>{webllmTest}
              </div>
            )}
          </div>
        )}
      </NeonCard>

      {/* Log de atividade, discreto */}
      {evolutionLog.length > 0 && (
        <div>
          <button
            className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-white"
            onClick={() => setShowLog(!showLog)}
          >
            Log de atividade ({evolutionLog.length})
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showLog ? "rotate-180" : ""}`} />
          </button>
          {showLog && (
            <NeonCard className="max-h-64 overflow-y-auto mt-2">
              <div className="space-y-1">
                {evolutionLog.map((entry, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs py-1 border-b border-white/5">
                    <span>{ACTION_ICONS[entry.action] || "•"}</span>
                    <span className="text-gray-500 shrink-0">{new Date(entry.timestamp).toLocaleTimeString("pt-BR")}</span>
                    <span className="text-cyan-400 shrink-0">{entry.providerName}</span>
                    <span className="text-gray-400">{entry.action}</span>
                    {entry.latencyMs && <span className="text-green-400">{entry.latencyMs}ms</span>}
                    {entry.details && <span className="text-gray-500 truncate">{entry.details}</span>}
                  </div>
                ))}
              </div>
            </NeonCard>
          )}
        </div>
      )}
    </div>
  );
}
