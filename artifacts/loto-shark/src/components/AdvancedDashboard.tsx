import { useQuery } from "@tanstack/react-query";
import { Activity, Brain, Database, Gauge, ShieldAlert } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { apiFetch } from "@/lib/queryClient";

type HealthPayload = {
  status?: "ok" | "degraded";
  timestamp?: string;
  uptime?: number;
  checks?: Record<string, { status: "ok" | "error"; detail?: string }>;
};

type LearningPayload = {
  states?: Array<{
    lotteryId: string;
    gamesScored: number;
    totalHits: number;
    updatedAt?: string | null;
  }>;
  note?: string;
};

type LivePayload = {
  isLive?: boolean;
  activeLotteries?: string[];
  nextDrawAt?: string | null;
};

async function readApi<T>(path: string): Promise<T> {
  const response = await apiFetch(path);
  if (!response.ok) throw new Error(`API respondeu HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

export default function AdvancedDashboard() {
  const health = useQuery({
    queryKey: ["/api/health"],
    queryFn: () => readApi<HealthPayload>("/api/health"),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const learning = useQuery({
    queryKey: ["/api/analysis/learning"],
    queryFn: () => readApi<LearningPayload>("/api/analysis/learning"),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const live = useQuery({
    queryKey: ["/api/lotteries/live-status"],
    queryFn: () => readApi<LivePayload>("/api/lotteries/live-status"),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const checks = Object.entries(health.data?.checks ?? {});
  const healthyChecks = checks.filter(([, check]) => check.status === "ok").length;
  const failedChecks = checks.filter(([, check]) => check.status === "error").length;
  const scoredGames = learning.data?.states?.reduce((sum, state) => sum + (state.gamesScored || 0), 0) ?? 0;

  return (
    <main className="container mx-auto space-y-6 px-4 py-8" data-testid="advanced-dashboard">
      <header className="space-y-2">
        <div className="flex items-center gap-3">
          <Activity className="h-7 w-7 text-primary" />
          <h1 className="page-title font-bold">Dashboard avançado</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          Indicadores apresentados somente quando fornecidos por endpoints reais da API.
        </p>
      </header>

      <section className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2"><Database className="h-4 w-4" /> Saúde da API e banco</CardDescription>
            <CardTitle className="text-2xl">
              {health.isLoading ? "Consultando…" : health.data?.status === "ok" ? "Operacional" : health.isError ? "Indisponível" : "Degradado"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {health.isError ? health.error.message : `${healthyChecks} verificações aprovadas · ${failedChecks} com falha`}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2"><Brain className="h-4 w-4" /> Aprendizado do motor</CardDescription>
            <CardTitle className="text-2xl">
              {learning.isLoading ? "Consultando…" : learning.isError ? "Indisponível" : `${learning.data?.states?.length ?? 0} modalidades`}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {learning.isError ? learning.error.message : `${scoredGames} jogos avaliados pelo aprendizado`}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2"><Gauge className="h-4 w-4" /> Sorteios ao vivo</CardDescription>
            <CardTitle className="text-2xl">
              {live.isLoading ? "Consultando…" : live.isError ? "Indisponível" : live.data?.isLive ? "Ao vivo" : "Fora da janela"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {live.isError ? live.error.message : `${live.data?.activeLotteries?.length ?? 0} modalidades ativas`}
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ShieldAlert className="h-5 w-5" /> Integridade das informações</CardTitle>
          <CardDescription>
            Métricas de qualidade, satisfação, cache e uptime não são exibidas porque não há endpoints reais correspondentes configurados.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {health.isLoading && <p className="text-sm text-muted-foreground">Carregando verificações…</p>}
          {health.isError && <p className="text-sm text-destructive">{health.error.message}</p>}
          {checks.map(([name, check]) => (
            <div key={name} className="flex items-center justify-between gap-3 border-b pb-2 last:border-0">
              <div>
                <p className="text-sm font-medium">{name}</p>
                {check.detail && <p className="text-xs text-muted-foreground">{check.detail}</p>}
              </div>
              <Badge variant={check.status === "ok" ? "default" : "destructive"}>
                {check.status === "ok" ? "OK" : "Falha"}
              </Badge>
            </div>
          ))}
          {!health.isLoading && !health.isError && checks.length === 0 && (
            <p className="text-sm text-muted-foreground">A API não retornou verificações de saúde.</p>
          )}
          <p className="text-xs text-muted-foreground">
            {learning.data?.note ?? "Os dados do aprendizado serão exibidos quando a API responder."}
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
