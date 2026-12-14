import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLotteryTypes, useUserStats } from "@/hooks/useLotteryData";
import SequenceStudyCard from "@/components/SequenceStudyCard";
import { apiFetch } from "@/lib/queryClient";
import { Brain, Target, BarChart3, Zap, Activity, Scale, FlaskConical, RefreshCw } from "lucide-react";

interface LearningStateView {
  lotteryId: string;
  mix: { balanced: number; hot: number; cold: number };
  gamesScored: number;
  totalHits: number;
  expectedHits: number;
  hitRateRatio: number;
  updatedAt: string;
}

interface StrategyLabResult {
  lotteryId: string;
  lotteryName: string;
  contestsTested: number;
  drawsUsed: number;
  stale: boolean;
  source: string;
  strategies: Array<{
    id: string;
    label: string;
    totalGames: number;
    averageHits: number;
    expectedAverageHits: number;
    tierRate: number;
    expectedTierRate: number | null;
    simulatedCost: number;
    simulatedReturnAlternative: number | null;
    portfolio: { uniqueNumbers: number; coveragePercent: number; meanOverlap: number; expectedMeanOverlap: number };
  }>;
  note: string;
}

const CARD_STYLE: React.CSSProperties = {};

export default function AIAnalysis() {
  const [, setLocation] = useLocation();

  const { data: userStats } = useUserStats();
  const [learning, setLearning] = useState<LearningStateView[]>([]);
  const [learningError, setLearningError] = useState(false);
  const [labLottery, setLabLottery] = useState("megasena");
  const [labWindow, setLabWindow] = useState<10 | 20 | 30 | 50 | 100>(30);
  const [labResult, setLabResult] = useState<StrategyLabResult | null>(null);
  const [labLoading, setLabLoading] = useState(false);
  const { data: lotteryTypes } = useLotteryTypes();

  useEffect(() => {
    let cancelled = false;
    setLabLoading(true);
    setLabResult(null);
    apiFetch(`/api/analysis/${labLottery}/backtest/compare?contests=10&games=3&window=${labWindow}`)
      .then((res) => res.ok ? res.json() : res.json().then((body) => Promise.reject(new Error(body.message || `HTTP ${res.status}`))))
      .then((data) => { if (!cancelled) setLabResult(data); })
      .catch(() => { if (!cancelled) setLabResult(null); })
      .finally(() => { if (!cancelled) setLabLoading(false); });
    return () => { cancelled = true; };
  }, [labLottery, labWindow]);

  // Aprendizado contínuo real (Fase 4): mistura das lógicas + acertos vs
  // esperados, por modalidade. Não é "nível de IA" inventado.
  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/analysis/learning")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data) => {
        if (!cancelled) setLearning(data.states ?? []);
      })
      .catch(() => {
        if (!cancelled) setLearningError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const aiLearningProgress = userStats
    ? Math.min(100, Math.floor((userStats.totalGames / 100) * 100))
    : 0;

  return (
    <div className="min-h-screen bg-background text-foreground">

      <main className="container mx-auto px-4 py-8 pb-6">
        {/* Header */}
        <div className="text-center mb-8">
          <h2
            className="section-title font-bold neon-text text-primary mb-2"
            data-testid="ai-analysis-title"
          >
            Análises Inteligentes 🤖
          </h2>
          <p className="text-muted-foreground">
            Análise dos padrões históricos das modalidades, com aprendizado
            contínuo sobre os jogos gerados — sem prometer acertos
          </p>
        </div>

        {/* AI Status Overview */}
        <Card className="sk-card analysis-card mb-6">
          <CardContent className="p-6">
            <div className="grid grid-cols-1 gap-6">
              {/* Nível IA */}
              <div className="flex flex-col items-center text-center">
                <Brain className="h-7 w-7 mb-2 text-secondary" />
                <div
                  className="text-xl font-bold text-secondary neon-text"
                  data-testid="ai-level"
                >
                  Nível {Math.min(10, Math.floor((userStats?.totalGames || 0) / 10) + 1)}
                </div>
                <div className="text-xs text-muted-foreground">Sistema IA</div>
              </div>

              {/* Progresso */}
              <div className="flex flex-col items-center text-center">
                <Activity className="h-7 w-7 mb-2 text-primary" />
                <div
                  className="text-xl font-bold text-primary neon-text"
                  data-testid="learning-progress"
                >
                  {aiLearningProgress}%
                </div>
                <div className="text-xs text-muted-foreground">
                  Aprendizado ({userStats?.totalGames || 0} jogos)
                </div>
                <Progress
                  value={aiLearningProgress}
                  className="mt-2 h-1.5 w-full"
                />
              </div>

              {/* Taxa de Acerto */}
              <div className="flex flex-col items-center text-center">
                <Target className="h-7 w-7 mb-2 text-accent" />
                <div
                  className="text-xl font-bold text-accent neon-text"
                  data-testid="accuracy-improvement"
                >
                  {userStats
                    ? `${(((userStats.wins || 0) / (userStats.totalGames || 1)) * 100).toFixed(1)}%`
                    : "0.0%"}
                </div>
                <div className="text-xs text-muted-foreground">Taxa de Acerto</div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Aprendizado contínuo (Fase 4) — estado real do servidor */}
        <Card className="sk-card analysis-card mb-6">
          <CardContent className="p-6">
            <div className="flex items-center gap-2 mb-1">
              <Scale className="h-5 w-5 text-secondary" />
              <h3 className="text-lg font-bold">Aprendizado contínuo</h3>
            </div>
            <p className="text-xs text-muted-foreground mb-4">
              A cada sorteio novo, os jogos do motor são conferidos e a mistura
              das lógicas (equilibrado / quentes / frias) é re-pesada pelos
              acertos observados. Isso ajusta os pesos dos padrões históricos —
              não aumenta a probabilidade de acerto futuro.
            </p>
            {learningError ? (
              <p className="text-sm text-muted-foreground">
                Aprendizado indisponível no momento.
              </p>
            ) : learning.length === 0 ? (
              <p className="text-sm text-muted-foreground">Carregando aprendizado...</p>
            ) : (
              <div className="space-y-3">
                {learning
                  .filter((s) => s.gamesScored > 0)
                  .map((s) => (
                    <div key={s.lotteryId} className="rounded-lg bg-black/30 p-3 text-sm">
                      <div className="flex justify-between font-semibold">
                        <span className="capitalize">{s.lotteryId}</span>
                        <span>
                          {s.gamesScored} jogo(s) conferido(s) • {s.totalHits} acertos vs{" "}
                          {s.expectedHits} esperados (razão {s.hitRateRatio.toFixed(2)})
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">
                        Mistura atual — equilibrado {(s.mix.balanced * 100).toFixed(0)}% • quentes{" "}
                        {(s.mix.hot * 100).toFixed(0)}% • frias {(s.mix.cold * 100).toFixed(0)}%
                      </div>
                    </div>
                  ))}
                {learning.every((s) => s.gamesScored === 0) && (
                  <p className="text-sm text-muted-foreground">
                    Nenhum jogo do motor conferido ainda — gere jogos na aba
                    Gerador e o aprendizado aparece aqui após o próximo sorteio.
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Laboratório walk-forward: compara estratégias nos mesmos concursos,
            com janela histórica selecionável e sem olhar o resultado-alvo. */}
        <Card className="sk-card analysis-card mb-6">
          <CardContent className="p-6">
            <div className="flex items-center gap-2 mb-1">
              <FlaskConical className="h-5 w-5 text-secondary" />
              <h3 className="text-lg font-bold">Laboratório de estratégias</h3>
            </div>
            <p className="text-xs text-muted-foreground mb-4">
              Comparação walk-forward nos mesmos concursos, usando somente o histórico anterior a cada alvo. O resultado passado não prevê sorteios futuros.
            </p>
            <div className="flex flex-wrap gap-3 mb-4">
              <Select value={labLottery} onValueChange={setLabLottery}>
                <SelectTrigger className="w-48" data-testid="lab-lottery-selector">
                  <SelectValue placeholder="Modalidade" />
                </SelectTrigger>
                <SelectContent>
                  {lotteryTypes?.map((lottery) => (
                    <SelectItem key={lottery.id} value={lottery.id}>{lottery.displayName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={String(labWindow)} onValueChange={(value) => setLabWindow(Number(value) as 10 | 20 | 30 | 50 | 100)}>
                <SelectTrigger className="w-40" data-testid="lab-window-selector">
                  <SelectValue placeholder="Janela histórica" />
                </SelectTrigger>
                <SelectContent>
                  {[10, 20, 30, 50, 100].map((windowSize) => (
                    <SelectItem key={windowSize} value={String(windowSize)}>Treino: {windowSize} concursos</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {labLoading ? (
              <p className="text-sm text-muted-foreground flex items-center gap-2"><RefreshCw className="h-4 w-4 animate-spin" /> Calculando comparação...</p>
            ) : labResult ? (
              <>
                <div className="text-xs text-muted-foreground mb-3">
                  {labResult.lotteryName} • {labResult.contestsTested} concursos testados • {labResult.drawsUsed} sorteios carregados • Fonte: {labResult.source}
                  {labResult.stale ? " • dados desatualizados" : ""}
                </div>
                <div className="space-y-2">
                  {labResult.strategies.map((strategy) => (
                    <div key={strategy.id} className="rounded-lg border border-border/50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-sm">{strategy.label}</span>
                        <span className="text-xs text-muted-foreground">{(strategy.tierRate * 100).toFixed(2).replace(".", ",")}% em faixa • esperado {strategy.expectedTierRate === null ? "n/d" : `${(strategy.expectedTierRate * 100).toFixed(2).replace(".", ",")}%`}</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2 text-xs">
                        <div><span className="text-muted-foreground">Jogos</span><div className="font-semibold">{strategy.totalGames}</div></div>
                        <div><span className="text-muted-foreground">Média acertos</span><div className="font-semibold">{strategy.averageHits.toFixed(2)} / {strategy.expectedAverageHits.toFixed(2)} esperados</div></div>
                        <div><span className="text-muted-foreground">Cobertura</span><div className="font-semibold">{strategy.portfolio.uniqueNumbers} ({strategy.portfolio.coveragePercent.toFixed(1)}%)</div></div>
                        <div><span className="text-muted-foreground">Sobreposição</span><div className="font-semibold">{strategy.portfolio.meanOverlap.toFixed(2)} / {strategy.portfolio.expectedMeanOverlap.toFixed(2)} esperada</div></div>
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground mt-3">{labResult.note}</p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Comparação indisponível: histórico insuficiente ou fonte temporariamente fora do ar.</p>
            )}
          </CardContent>
        </Card>

        {/* Estudo de sequências — motor existente, faixa normal histórica */}
        <SequenceStudyCard />

        {/* Ações rápidas */}
        <div className="text-center mt-8">
          <div className="inline-flex gap-4 flex-wrap justify-center">
            <Button
              onClick={() => setLocation("/generator")}
              data-testid="go-to-generator-button"
            >
              <Zap className="h-4 w-4 mr-2" />
              Ir para Gerador
            </Button>

            <Button
              onClick={() => setLocation("/heat-map")}
              variant="outline"
              data-testid="view-heatmap-button"
            >
              <BarChart3 className="h-4 w-4 mr-2" />
              Ver Mapa de Calor
            </Button>
          </div>
        </div>
      </main>

      {/* Rodapé */}
      <footer className="text-center py-4 mt-8 border-t border-border/20">
        <p className="text-xs text-muted-foreground">
          powered by <span className="text-accent font-semibold">Shark062</span>
        </p>
      </footer>
    </div>
  );
}
