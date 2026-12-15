import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import HeatMapGrid from "@/components/HeatMapGrid";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useLotteryTypes, useHeatmap } from "@/hooks/useLotteryData";
import { useToast } from "@/hooks/use-toast";
import {
  Flame,
  Snowflake,
  Sun,
  RefreshCw,
  BarChart3,
  TrendingUp,
  TrendingDown,
  Calendar,
  Target,
  Zap,
  AlertTriangle,
  WifiOff,
} from "lucide-react";
import type { HeatmapCell } from "@/types/lottery";
import { analyzeOffline, saveCachedDraws } from "@/lib/offlineEngine";

/**
 * Mapa de calor — refatorado (Fase 4).
 * Dados do motor estatístico (GET /api/analysis/:type/heatmap): frequência
 * com escala normalizada (desvio vs esperado), janela recente ponderada e
 * atraso. Nunca usa os fallbacks desatualizados de junho/2026 como se
 * fossem atuais — quando só há fallback, o aviso de desatualizado aparece.
 * Sem API, usa os sorteios em cache e roda o motor no navegador (offline).
 */
export default function HeatMap() {
  const [, setLocation] = useLocation();
  const [selectedLottery, setSelectedLottery] = useState<string>("");
  const [selectedNumber, setSelectedNumber] = useState<number | null>(null);
  const [historyWindow, setHistoryWindow] = useState<10 | 20 | 30 | 50 | 100>(30);
  const [isUpdating, setIsUpdating] = useState(false);
  const { toast } = useToast();

  const { data: lotteryTypes, isLoading: lotteriesLoading } = useLotteryTypes();
  const {
    data: heatmap,
    isLoading: heatmapLoading,
    isError: heatmapError,
    refetch,
  } = useHeatmap(selectedLottery, historyWindow);

  const selectedLotteryData = lotteryTypes?.find((l) => l.id === selectedLottery);

  // Guarda os sorteios em cache para análise offline.
  useEffect(() => {
    if (heatmap?.draws?.length) {
      saveCachedDraws(selectedLottery, heatmap.draws, heatmap.latestContest);
    }
  }, [heatmap, selectedLottery]);

  // Fallback offline: motor local sobre os sorteios em cache.
  const offline = useMemo(() => {
    if (!selectedLottery || !heatmapError) return null;
    const result = analyzeOffline(selectedLottery);
    if (!result || result.analysis.drawsAnalyzed < 2) return null;
    return result;
  }, [selectedLottery, heatmapError]);

  const cells: HeatmapCell[] = heatmap?.cells ?? offline?.analysis.heatmap ?? [];
  const isOfflineMode = !heatmap && !!offline;
  const stale = heatmap?.stale ?? false;
  const warning = heatmap?.warning ?? null;
  const drawsAnalyzed = heatmap?.drawsAnalyzed ?? offline?.analysis.drawsAnalyzed ?? 0;

  const handleUpdate = async () => {
    if (!selectedLottery) return;
    setIsUpdating(true);
    try {
      await refetch();
      toast({
        title: "Mapa atualizado",
        description: "Os dados do mapa de calor foram atualizados.",
      });
    } catch {
      toast({
        title: "Erro ao atualizar",
        description: "Não foi possível atualizar o mapa. Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const getCell = (number: number): HeatmapCell | undefined =>
    cells.find((c) => c.number === number);

  const stats = {
    hot: cells.filter((c) => c.temperature === "hot").length,
    warm: cells.filter((c) => c.temperature === "warm").length,
    cold: cells.filter((c) => c.temperature === "cold").length,
    overdue: cells.filter((c) => c.overdue).length,
  };

  const mostFrequent = [...cells].sort((a, b) => b.frequency - a.frequency).slice(0, 5);
  const leastFrequent = [...cells].sort((a, b) => a.frequency - b.frequency).slice(0, 5);
  const selected = selectedNumber !== null ? getCell(selectedNumber) : undefined;

  return (
    <div className="min-h-screen w-full min-w-0 overflow-x-clip bg-background text-foreground">

      <main className="container mx-auto w-full min-w-0 px-3 py-5 sm:px-4 sm:py-8">
        {/* Header */}
        <div className="mx-auto mb-6 w-full max-w-3xl min-w-0 text-center sm:mb-8">
          <h2 className="section-title font-bold neon-text text-primary mb-2" data-testid="heatmap-title">
            Mapa de Calor 🔥❄️♨️
          </h2>
          <p className="mx-auto max-w-2xl break-words text-sm text-muted-foreground">
            Frequência das dezenas em relação ao esperado — padrões históricos, não previsão
          </p>
        </div>

        {/* Aviso de dado desatualizado (nunca apresentar fallback como atual) */}
        {selectedLottery && stale && warning && (
          <div
            className="mb-6 flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm"
            data-testid="stale-warning"
          >
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400" />
            <div>
              <div className="font-semibold text-amber-300">Dados desatualizados</div>
              <div className="text-muted-foreground">{warning}</div>
            </div>
          </div>
        )}

        {/* Modo offline (cache local + motor no navegador) */}
        {selectedLottery && isOfflineMode && (
          <div
            className="mb-6 flex items-start gap-3 rounded-xl border border-sky-500/40 bg-sky-500/10 p-4 text-sm"
            data-testid="offline-notice"
          >
            <WifiOff className="h-5 w-5 shrink-0 text-sky-400" />
            <div>
              <div className="font-semibold text-sky-300">Modo offline — dados em cache</div>
              <div className="text-muted-foreground">
                A API não respondeu. Mapa calculado no aparelho com os sorteios guardados em{" "}
                {offline?.cached.fetchedAt
                  ? new Date(offline.cached.fetchedAt).toLocaleDateString("pt-BR")
                  : "cache"}
                . Os números podem estar desatualizados.
              </div>
            </div>
          </div>
        )}

        {/* Controls */}
        <div className="mb-6 flex min-w-0 flex-col items-stretch justify-between gap-4 sm:mb-8 sm:flex-row sm:items-start">
          <div className="flex min-w-0 flex-1 flex-col gap-3 xs:flex-row xs:flex-wrap xs:items-center sm:flex-row sm:flex-wrap sm:gap-3">
            <Select value={selectedLottery} onValueChange={setSelectedLottery} disabled={lotteriesLoading}>
              <SelectTrigger className="w-full min-w-0 sm:w-52" data-testid="lottery-selector">
                <SelectValue placeholder="Selecione a modalidade" />
              </SelectTrigger>
              <SelectContent>
                {lotteryTypes?.map((lottery) => (
                  <SelectItem key={lottery.id} value={lottery.id}>
                    {lottery.displayName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={String(historyWindow)} onValueChange={(value) => setHistoryWindow(Number(value) as 10 | 20 | 30 | 50 | 100)}>
              <SelectTrigger className="w-full min-w-0 sm:w-36" data-testid="history-window-selector">
                <SelectValue placeholder="Janela histórica" />
              </SelectTrigger>
              <SelectContent>
                {[10, 20, 30, 50, 100].map((windowSize) => (
                  <SelectItem key={windowSize} value={String(windowSize)}>
                    Últimos {windowSize}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              onClick={handleUpdate}
              disabled={isUpdating || !selectedLottery}
              variant="outline"
              size="sm"
              data-testid="update-frequencies-button"
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${isUpdating ? "animate-spin" : ""}`} />
              {isUpdating ? "Atualizando..." : "Atualizar"}
            </Button>
          </div>

          <div className="flex min-w-0 items-start gap-2 text-sm text-muted-foreground sm:max-w-[48%] sm:justify-end">
            <Calendar className="h-4 w-4" />
            <span>
              {drawsAnalyzed > 0
                ? `Baseado nos últimos ${drawsAnalyzed} concursos (janela ${historyWindow})`
                : "Selecione uma modalidade"}
              {heatmap?.latestDrawDate ? ` • último sorteio ${heatmap.latestDrawDate}` : ""}
            </span>
          </div>
        </div>

        {/* Temperature Statistics */}
        <div className="mb-8 grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-3 sm:gap-4">
          <Card className="sk-card min-w-0">
            <CardContent className="p-4 text-center">
              <div className="flex items-center justify-center gap-1.5 mb-1.5">
                <Flame className="h-4 w-4 text-destructive" />
                <span className="text-base">🔥</span>
              </div>
              <div className="text-xl font-bold text-destructive neon-text" data-testid="hot-count">
                {stats.hot}
              </div>
              <div className="text-xs text-muted-foreground">Números Quentes</div>
            </CardContent>
          </Card>

          <Card className="sk-card min-w-0">
            <CardContent className="p-4 text-center">
              <div className="flex items-center justify-center gap-1.5 mb-1.5">
                <Sun className="h-4 w-4 text-amber-500" />
                <span className="text-base">♨️</span>
              </div>
              <div className="text-xl font-bold text-amber-500" data-testid="warm-count">
                {stats.warm}
              </div>
              <div className="text-xs text-muted-foreground">Números Mornos</div>
            </CardContent>
          </Card>

          <Card className="sk-card min-w-0">
            <CardContent className="p-4 text-center">
              <div className="flex items-center justify-center gap-1.5 mb-1.5">
                <Snowflake className="h-4 w-4 text-primary" />
                <span className="text-base">❄️</span>
              </div>
              <div className="text-xl font-bold text-primary neon-text" data-testid="cold-count">
                {stats.cold}
              </div>
              <div className="text-xs text-muted-foreground">Números Frios</div>
            </CardContent>
          </Card>
        </div>

        {/* Main Heat Map */}
        {selectedLotteryData && (
          <div className="mb-8">
            <HeatMapGrid
              cells={cells}
              maxNumbers={selectedLotteryData.totalNumbers}
              lotteryId={selectedLottery}
              isLoading={heatmapLoading}
              onNumberClick={setSelectedNumber}
            />
          </div>
        )}

        {/* Analysis Panels */}
        <div className="mb-8 grid min-w-0 grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
          {/* Most Frequent Numbers */}
          <Card className="sk-card min-w-0">
            <CardHeader>
              <CardTitle className="text-destructive flex items-center">
                <TrendingUp className="h-5 w-5 mr-2" />
                Mais Frequentes
              </CardTitle>
            </CardHeader>
            <CardContent className="min-w-0 space-y-3">
              {mostFrequent.map((cell, index) => (
                <div key={cell.number} className="flex min-w-0 items-center justify-between gap-2 rounded bg-black/30 p-2">
                  <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                    <Badge variant="destructive" className="w-8 h-8 rounded-full flex items-center justify-center p-0">
                      {cell.number}
                    </Badge>
                    <span className="font-mono">#{index + 1}</span>
                  </div>
                  <div className="min-w-0 text-right">
                    <div className="font-bold text-destructive">{cell.frequency}x</div>
                    <div className="text-xs text-muted-foreground">
                      esperado {cell.expected.toFixed(1)} • z {cell.z >= 0 ? "+" : ""}
                      {cell.z.toFixed(1)}
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Least Frequent Numbers */}
          <Card className="sk-card min-w-0">
            <CardHeader>
              <CardTitle className="text-primary flex items-center">
                <TrendingDown className="h-5 w-5 mr-2" />
                Menos Frequentes
              </CardTitle>
            </CardHeader>
            <CardContent className="min-w-0 space-y-3">
              {leastFrequent.map((cell, index) => (
                <div key={cell.number} className="flex min-w-0 items-center justify-between gap-2 rounded bg-black/30 p-2">
                  <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                    <Badge
                      variant="secondary"
                      className="w-8 h-8 rounded-full flex items-center justify-center p-0 bg-black/30 text-primary-foreground"
                    >
                      {cell.number}
                    </Badge>
                    <span className="font-mono">#{index + 1}</span>
                  </div>
                  <div className="min-w-0 text-right">
                    <div className="font-bold text-primary">{cell.frequency}x</div>
                    <div className="text-xs text-muted-foreground">
                      atraso {cell.delay} concurso(s)
                      {cell.overdue ? " • atrasada" : ""}
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Selected Number Details */}
          <Card className="sk-card min-w-0">
            <CardHeader>
              <CardTitle className="text-accent flex items-center">
                <Target className="h-5 w-5 mr-2" />
                Detalhes do Número
              </CardTitle>
            </CardHeader>
            <CardContent>
              {selectedNumber !== null && selected ? (
                <div className="space-y-4">
                  <div className="min-w-0 text-center">
                    <div className="flex justify-center mb-2" data-testid="selected-number">
                      <img
                        src={`/dezenas/dezena_${selectedNumber.toString().padStart(2, "0")}.svg`}
                        alt={selectedNumber.toString().padStart(2, "0")}
                        draggable={false}
                        className="w-16 h-16 [filter:drop-shadow(0_0_4px_rgba(0,220,255,0.35))]"
                      />
                    </div>
                    <Badge
                      variant="secondary"
                      className={`${
                        selected.temperature === "hot"
                          ? "bg-destructive"
                          : selected.temperature === "warm"
                            ? "bg-black/30"
                            : "bg-primary"
                      } text-white`}
                    >
                      {selected.temperature === "hot"
                        ? "🔥 Quente"
                        : selected.temperature === "warm"
                          ? "♨️ Morno"
                          : "❄️ Frio"}
                      {selected.overdue ? " • Atrasada" : ""}
                    </Badge>
                  </div>

                  <div className="min-w-0 space-y-2">
                    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,auto)] items-start gap-2">
                      <span className="min-w-0 break-words text-muted-foreground">Frequência:</span>
                      <span className="min-w-0 break-words text-right font-mono font-bold" data-testid="selected-frequency">
                        {selected.frequency}x (esperado {selected.expected.toFixed(1)})
                      </span>
                    </div>
                    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                      <span className="min-w-0 break-words text-muted-foreground">Desvio normalizado:</span>
                      <span className="min-w-0 break-words text-right font-mono font-bold">
                        z {selected.z >= 0 ? "+" : ""}
                        {selected.z.toFixed(2)} ({selected.deviation >= 0 ? "+" : ""}
                        {(selected.deviation * 100).toFixed(0)}%)
                      </span>
                    </div>
                    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                      <span className="min-w-0 break-words text-muted-foreground">Frequência recente (ponderada):</span>
                      <span className="min-w-0 break-words text-right font-mono font-bold">{selected.recentWeighted}</span>
                    </div>
                    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                      <span className="min-w-0 break-words text-muted-foreground">Atraso:</span>
                      <span className="min-w-0 break-words text-right font-mono font-bold">
                        {selected.delay} concurso(s)
                        {selected.delay === 0 ? " (saiu no último)" : ""}
                      </span>
                    </div>
                  </div>

                  <Button
                    onClick={() => setLocation(`/generator?lottery=${selectedLottery}&number=${selectedNumber}`)}
                    className="w-full bg-black/30"
                    data-testid="use-in-generator-button"
                  >
                    <Zap className="h-4 w-4 mr-2" />
                    Usar no Gerador
                  </Button>
                </div>
              ) : (
                <div className="py-8 text-center text-muted-foreground">
                  <Target className="h-8 w-8 mx-auto mb-3 opacity-50" />
                  <p className="text-sm">Clique em um número para ver os detalhes</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Honestidade */}
        <p className="text-center text-xs text-muted-foreground mb-8">
          O mapa mostra padrões dos últimos concursos. Frequência alta no passado não aumenta a
          probabilidade no próximo sorteio — cada sorteio é independente.
        </p>

        {/* Quick Actions */}
        <div className="min-w-0 text-center">
          <div className="flex flex-wrap justify-center gap-3 sm:gap-4">
            <Button onClick={() => setLocation("/generator")} data-testid="go-to-generator-button">
              <Zap className="h-4 w-4 mr-2" />
              Ir para Gerador
            </Button>

            <Button
              onClick={() => setLocation("/ai-analysis")}
              variant="outline"
              data-testid="ai-analysis-button"
            >
              <BarChart3 className="h-4 w-4 mr-2" />
              Análise IA
            </Button>
          </div>
        </div>
      </main>

      {/* Developer Footer */}
      <footer className="mt-8 border-t border-border/20 px-3 py-4 text-center">
        <p className="text-xs text-muted-foreground">
          powered by <span className="text-accent font-semibold">Shark062</span>
        </p>
      </footer>
    </div>
  );
}
