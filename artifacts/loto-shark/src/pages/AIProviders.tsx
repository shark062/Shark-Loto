import { apiFetch } from "@/lib/queryClient";
import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Brain, CheckCircle, XCircle, TrendingUp, Zap, Shield, RefreshCw, ChevronDown, ChevronUp, Cpu, Download, KeyRound, Trash2, LogIn, Loader2 } from "lucide-react";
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
  const { label, color } = PROVIDER_LABELS[provider];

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
    <NeonCard className="border border-white/10">
      <div className="flex items-center gap-2 flex-wrap mb-2">
        <span className={`text-xs font-bold px-2 py-0.5 rounded-full bg-black/40 ${color}`}>
          {label}
        </span>
        {saved && !replacing && (
          <span className="text-xs text-green-400 flex items-center gap-1">
            <CheckCircle className="w-3.5 h-3.5" />
            Chave salva ••••{saved.keyHint}
            {saved.model ? <span className="text-gray-400 font-mono">· {saved.model}</span> : null}
            {updatedLabel ? <span className="text-gray-500">· atualizada em {updatedLabel}</span> : null}
          </span>
        )}
      </div>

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
    </NeonCard>
  );
}

function MyApiKeysSection() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  const {
    data: savedKeys,
    isLoading,
    isError,
    error,
    refetch,
    isRefetching,
  } = useQuery<UserApiKey[]>({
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

  return (
    <section className="mb-6" aria-label="Minhas chaves de API">
      <div className="flex items-center gap-2 mb-1">
        <KeyRound className="text-cyan-400 w-5 h-5" />
        <h2 className="text-lg font-bold text-white">Minhas chaves de API</h2>
      </div>
      <p className="text-xs text-gray-400 leading-relaxed mb-3">
        Configure suas próprias chaves dos provedores de IA. Elas ficam criptografadas
        no servidor e, depois de salvas, nunca são exibidas — por segurança, só dá
        para testar, substituir ou excluir.
      </p>

      {authLoading ? (
        <div className="space-y-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <NeonCard key={i} className="border border-white/10">
              <div className="h-4 w-32 rounded bg-white/10 animate-pulse mb-2" />
              <div className="h-9 w-full rounded-xl bg-white/5 animate-pulse" />
            </NeonCard>
          ))}
        </div>
      ) : !isAuthenticated ? (
        <NeonCard className="border border-amber-500/20 bg-amber-500/5 text-center py-8">
          <LogIn className="w-8 h-8 text-amber-400 mx-auto mb-3" />
          <p className="text-gray-300 text-sm font-medium mb-1">
            Faça login para salvar suas chaves de API
          </p>
          <p className="text-gray-400 text-xs mb-4">
            Suas chaves ficam vinculadas à sua conta, criptografadas no servidor.
          </p>
          <Link
            href="/login"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 hover:text-cyan-300 font-medium text-sm transition-all"
          >
            <LogIn className="w-4 h-4" />
            Entrar
          </Link>
        </NeonCard>
      ) : isLoading ? (
        <div className="space-y-3" aria-busy="true">
          {USER_KEY_PROVIDERS.slice(0, 3).map((p) => (
            <NeonCard key={p} className="border border-white/10">
              <div className="h-4 w-32 rounded bg-white/10 animate-pulse mb-2" />
              <div className="h-9 w-full rounded-xl bg-white/5 animate-pulse" />
            </NeonCard>
          ))}
          <p className="text-xs text-gray-500 text-center">Carregando suas chaves…</p>
        </div>
      ) : isError ? (
        <NeonCard className="border border-red-500/20 bg-red-500/5 text-center py-8">
          <XCircle className="w-8 h-8 text-red-400 mx-auto mb-3" />
          <p className="text-gray-300 text-sm font-medium mb-1">
            Não foi possível carregar suas chaves
          </p>
          <p className="text-gray-400 text-xs mb-4">
            {error instanceof Error ? error.message : "Tente novamente em instantes."}
          </p>
          <button
            onClick={() => void refetch()}
            disabled={isRefetching}
            className={`${primaryBtnClass} mx-auto`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefetching ? "animate-spin" : ""}`} />
            {isRefetching ? "Tentando…" : "Tentar novamente"}
          </button>
        </NeonCard>
      ) : (
        <div className="space-y-3">
          {USER_KEY_PROVIDERS.map((provider) => (
            <ProviderKeyRow
              key={provider}
              provider={provider}
              saved={savedKeys?.find(
                (k) => k.provider === provider || (provider === "gemini" && k.provider === "google"),
              )}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export default function AIProviders() {
  const [providers, setProviders]       = useState<ProviderConfig[]>([]);
  const [evolutionLog, setEvolutionLog] = useState<EvolutionEntry[]>([]);
  const [stats, setStats]               = useState<any>(null);
  const [showLog, setShowLog]           = useState(false);
  const [loading, setLoading]           = useState(false);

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
      setStats(provData.stats);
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

  return (
    <>
      <div className="container mx-auto px-4 py-6 max-w-4xl">

        {/* Header */}
        <div className="text-center mb-6">
          <div className="flex items-center justify-center gap-2 mb-1">
            <Brain className="text-cyan-400 w-5 h-5" />
            <h1 className="text-2xl font-bold text-white">Provedores de IA</h1>
          </div>
          <p className="text-sm text-gray-400 mb-3">
            IAs do servidor, configuradas pelo desenvolvedor — e você também pode
            adicionar as suas próprias chaves de API abaixo
          </p>
          <button
            onClick={fetchData}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 hover:text-cyan-300 font-medium text-sm transition-all disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Atualizando…" : "Atualizar"}
          </button>
        </div>

        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
            {[
              { label: "Providers",  value: stats.total,      icon: Shield,    color: "text-blue-400"   },
              { label: "Ativos",     value: stats.active,     icon: Zap,       color: "text-green-400"  },
              { label: "Melhor IA",  value: stats.best,       icon: TrendingUp, color: "text-yellow-400" },
              { label: "Chamadas",   value: stats.totalCalls, icon: Brain,     color: "text-purple-400" },
            ].map(({ label, value, icon: Icon, color }) => (
              <NeonCard key={label} className="p-3 flex flex-col items-center text-center">
                <Icon className={`w-5 h-5 mb-1 ${color}`} />
                <div className="text-lg font-bold text-white">{value ?? "—"}</div>
                <div className="text-xs text-gray-400">{label}</div>
              </NeonCard>
            ))}
          </div>
        )}

        {/* Aviso informativo */}
        <NeonCard className="mb-5 border border-cyan-500/20 bg-cyan-500/5">
          <div className="flex items-start gap-3">
            <span className="text-cyan-400 text-lg mt-0.5">🔐</span>
            <div>
              <p className="text-cyan-300 text-sm font-medium mb-1">Chaves do servidor e suas chaves</p>
              <p className="text-gray-400 text-xs leading-relaxed">
                Existem dois tipos de chave: as do servidor, configuradas pelo desenvolvedor
                via variáveis de ambiente (o sistema seleciona e rotaciona automaticamente o
                melhor provedor disponível), e as suas próprias chaves, que você configura na
                seção abaixo. As suas ficam criptografadas no servidor e nunca são exibidas
                depois de salvas — só dá para testar, substituir ou excluir. Usar uma chave
                própria não muda as chances de nenhum sorteio.
              </p>
            </div>
          </div>
        </NeonCard>

        {/* Minhas chaves de API (chaves do próprio usuário) */}
        <MyApiKeysSection />

        {/* Lista de Providers do servidor */}
        <div className="flex items-center gap-2 mb-3">
          <Shield className="text-cyan-400 w-5 h-5" />
          <h2 className="text-lg font-bold text-white">Provedores do servidor</h2>
        </div>
        {providers.length === 0 ? (
          <NeonCard className="text-center py-12 mb-6">
            <Brain className="w-8 h-8 text-gray-600 mx-auto mb-3" />
            <p className="text-gray-400">Nenhum provider do servidor configurado.</p>
            <p className="text-gray-500 text-sm mt-1">As chaves do servidor são configuradas pelo desenvolvedor via variáveis de ambiente.</p>
          </NeonCard>
        ) : (
          <div className="space-y-3 mb-6">
            {providers.map((p) => {
              const { label, color } = info(p.type);
              // Só mostra erro se o provider estiver desativado OU se todas as chamadas falharam
              const hasRealError = !p.enabled || (p.totalCalls > 0 && p.successRate === 0);
              // Provider está operacional: ativo e sem falha total
              const isOperational = p.enabled && !(p.totalCalls > 0 && p.successRate === 0);
              return (
                <NeonCard
                  key={p.id}
                  className={`border ${p.enabled ? "border-white/10" : "border-white/5 opacity-50"}`}
                >
                  <div className="flex items-center gap-3">
                    {/* Status dot com pulso se operacional */}
                    <div className="relative shrink-0">
                      <div className={`w-2.5 h-2.5 rounded-full ${isOperational ? "bg-green-400" : p.enabled ? "bg-yellow-400" : "bg-gray-600"}`} />
                      {isOperational && (
                        <div className="absolute inset-0 rounded-full bg-green-400 animate-ping opacity-40" />
                      )}
                    </div>

                    {/* Info principal */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-0.5">
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full bg-black/40 ${color}`}>
                          {label}
                        </span>
                        <span className="text-white font-medium text-sm truncate">{p.name}</span>
                        {p.priority === 1 && (
                          <span className="text-xs bg-yellow-500/20 text-yellow-400 px-2 py-0.5 rounded-full">
                            ⭐ Principal
                          </span>
                        )}
                        {isOperational && (
                          <span className="text-xs bg-green-500/20 text-green-400 px-2 py-0.5 rounded-full">
                            ✓ Funcionando
                          </span>
                        )}
                        {!p.enabled && (
                          <span className="text-xs bg-red-500/20 text-red-400 px-2 py-0.5 rounded-full">
                            Inativo
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-gray-500 font-mono mb-1">{p.model}</div>
                      <div className="flex items-center gap-3 text-xs text-gray-400 flex-wrap">
                        {p.totalCalls > 0 && <span>🎯 {Math.round(p.successRate * 100)}% sucesso</span>}
                        {p.avgLatencyMs > 0 && <span>⚡ {Math.round(p.avgLatencyMs)}ms</span>}
                        <span>📡 {p.totalCalls} chamadas</span>
                        {p.priority && <span>🏆 #{p.priority}</span>}
                      </div>
                      {/* Só exibe erro se o provider estiver realmente com problema */}
                      {hasRealError && p.lastError && (
                        <div className="text-[10px] text-red-400 mt-1 truncate">
                          Último erro: {p.lastError}
                        </div>
                      )}
                    </div>

                    {/* Ícone de status */}
                    <div className="shrink-0">
                      {isOperational
                        ? <CheckCircle className="w-4 h-4 text-green-400" />
                        : p.enabled
                          ? <CheckCircle className="w-4 h-4 text-yellow-400" />
                          : <XCircle className="w-4 h-4 text-red-400" />
                      }
                    </div>
                  </div>
                </NeonCard>
              );
            })}
          </div>
        )}

        {/* IA local on-device (WebLLM + Qwen — Fase 4) */}
        <NeonCard className="mb-5 border border-violet-500/20 bg-violet-500/5">
          <div className="flex items-start gap-3">
            <Cpu className="text-violet-400 w-5 h-5 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-violet-300 text-sm font-medium">IA local no aparelho (Qwen via WebLLM)</p>
                <button
                  onClick={() => toggleWebLLM(!webllmEnabled)}
                  disabled={!webgpuSupported}
                  className={`px-3 py-1 rounded-full text-xs font-semibold transition-all disabled:opacity-50 ${
                    webllmEnabled ? "bg-violet-500/30 text-violet-200" : "bg-white/10 text-gray-300"
                  }`}
                >
                  {webllmEnabled ? "Ativada" : "Desativada"}
                </button>
              </div>
              <p className="text-gray-400 text-xs leading-relaxed mt-1">
                Modelo pequeno ({LOCAL_MODEL_ID}) rodando no seu aparelho com WebGPU — sem enviar
                dados para nenhum servidor. Serve só para explicar padrões históricos em linguagem
                natural; nunca prevê sorteios. Os pesos (~1 GB) baixam na primeira ativação e ficam
                no cache do navegador — nada vai para o repositório.
              </p>
              {!webgpuSupported && (
                <p className="text-amber-400 text-xs mt-2">
                  Este aparelho/navegador não suporta WebGPU — a IA local não pode rodar aqui.
                  A explicação do motor estatístico continua disponível.
                </p>
              )}
              {webllmEnabled && webgpuSupported && (
                <div className="mt-3">
                  <button
                    onClick={testWebLLM}
                    disabled={webllmStatus === "loading"}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/20 text-violet-300 text-xs font-medium disabled:opacity-60"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {webllmStatus === "loading"
                      ? `Carregando modelo… ${webllmProgress ? Math.round(webllmProgress.progress * 100) : 0}%`
                      : webllmStatus === "ready"
                        ? "Testar novamente"
                        : "Carregar modelo e testar"}
                  </button>
                  {webllmProgress && webllmStatus === "loading" && (
                    <p className="text-[11px] text-gray-500 mt-1">{webllmProgress.text}</p>
                  )}
                  {webllmError && (
                    <p className="text-xs text-red-400 mt-2">{webllmError}</p>
                  )}
                  {webllmTest && (
                    <div className="mt-2 rounded-lg bg-black/40 p-3 text-xs text-gray-300 leading-relaxed">
                      <span className="text-violet-300 font-semibold">Qwen local: </span>
                      {webllmTest}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </NeonCard>

        {/* Log Evolutivo */}
        {evolutionLog.length > 0 && (
          <div className="mt-6">
            <button
              className="flex items-center gap-2 text-sm text-gray-400 hover:text-white mb-3"
              onClick={() => setShowLog(!showLog)}
            >
              <TrendingUp className="w-4 h-4" />
              Log de Atividade ({evolutionLog.length} entradas)
              {showLog ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showLog && (
              <NeonCard className="max-h-64 overflow-y-auto">
                <div className="space-y-1">
                  {evolutionLog.map((entry, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs py-1 border-b border-white/5">
                      <span>{ACTION_ICONS[entry.action] || "•"}</span>
                      <span className="text-gray-500 shrink-0">
                        {new Date(entry.timestamp).toLocaleTimeString("pt-BR")}
                      </span>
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
    </>
  );
}
