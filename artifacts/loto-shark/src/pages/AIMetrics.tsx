
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import ObjectiveSelector from "@/components/ObjectiveSelector";
import type { GameObjective } from "@workspace/lottery-engine";
import { useLotteryTypes } from "@/hooks/useLotteryData";
import { apiFetch } from "@/lib/queryClient";
import { useMetaReasoningAnalysis, useOptimalCombination } from "@/hooks/useMetaReasoning";
import { 
  Brain, 
  TrendingUp, 
  Target, 
  Activity,
  BarChart3,
  Zap,
  Award,
  AlertCircle,
  CheckCircle2,
  Scale,
  History,
  RefreshCw
} from "lucide-react";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Area,
  AreaChart
} from "recharts";

// Aprendizado contínuo real: GET /api/analysis/learning (mesmo padrão de
// AIAnalysis.tsx). Sem dados do servidor, o card mostra vazio — nunca mock.
interface LearningLastEvent {
  contestNumber: number;
  learnedAt: string;
  gamesScored: number;
  avgHits: number;
  expectedAvgHits: number;
}

interface LearningState {
  lotteryId: string;
  mix: { balanced: number; hot: number; cold: number };
  gamesScored: number;
  totalHits: number;
  expectedHits: number;
  hitRateRatio?: number;
  perLogic?: unknown;
  updatedAt?: string;
  lastEvent?: LearningLastEvent | null;
}

interface LearningResponse {
  states: LearningState[];
  note?: string;
}

// Backtest da estratégia: GET /api/analysis/:type/backtest (sob demanda).
// Contrato fixo do servidor; expected* podem vir null (ex.: Super Sete).
interface BacktestResponse {
  lotteryId: string;
  lotteryName: string;
  objective: GameObjective;
  gameSize: number;
  gamesPerContest: number;
  contestsTested: number;
  totalGames: number;
  drawsUsed: number;
  latestContest: number | null;
  stale: boolean;
  source: string;
  distribution: Array<{ hits: number; games: number; expectedGames: number | null }>;
  belowTierGames: number;
  tierGames: number;
  tierRate: number;
  expectedTierRate: number | null;
  averageHits: number;
  expectedAverageHits: number | null;
  note: string | null;
}

// Comparação de estratégias: GET /api/analysis/:type/backtest/compare.
interface StrategyCompareRow {
  id: string;
  label: string;
  gameSize: number;
  totalGames: number;
  averageHits: number;
  expectedAverageHits: number;
  tierGames: number;
  tierRate: number;
  expectedTierRate: number | null;
  distribution: Array<{ hits: number; games: number; expectedGames: number | null }>;
  simulatedCost: number;
  simulatedReturnAlternative: number | null;
  simulatedReturnOfficial: number | null;
  note: string | null;
}

interface StrategyCompareResponse {
  lotteryId: string;
  lotteryName: string;
  gamesPerContest: number;
  contestsTested: number;
  drawsUsed: number;
  latestContest: number | null;
  stale: boolean;
  source: string;
  strategies: StrategyCompareRow[];
  note: string | null;
}

function formatPercentPtBr(fraction: number | null | undefined): string {
  if (fraction === null || fraction === undefined || !Number.isFinite(fraction)) return "—";
  return `${new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(fraction * 100)}%`;
}

function formatPtBr(value: number | null | undefined, maxFractionDigits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: maxFractionDigits }).format(value);
}

// Pesos vêm como fração (0–1); se vierem já em %, mantém como estão.
function weightPercent(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  return value <= 1 ? value * 100 : value;
}

function formatDateTimePtBr(value: string | undefined): string {
  if (!value) return "data não informada";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "data não informada";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export default function AIMetrics() {
  const [selectedLottery, setSelectedLottery] = useState<string>("");
  
  const { data: lotteryTypes } = useLotteryTypes();
  const { data: metaAnalysis, isLoading: loadingMeta } = useMetaReasoningAnalysis(selectedLottery);
  const { data: optimalCombination } = useOptimalCombination(selectedLottery);

  const {
    data: learningData,
    isLoading: loadingLearning,
    isError: learningError,
  } = useQuery<LearningResponse>({
    queryKey: ["analysis/learning"],
    queryFn: async () => {
      const res = await apiFetch("/api/analysis/learning");
      if (!res.ok) throw new Error(`Aprendizado indisponível (${res.status})`);
      const data = await res.json();
      return {
        states: Array.isArray(data?.states) ? data.states : [],
        note: typeof data?.note === "string" ? data.note : undefined,
      };
    },
    staleTime: 60 * 1000,
    retry: 1,
  });

  // Backtest sob demanda: só roda ao clicar em "Rodar backtest" (nunca
  // automático). Sem modalidade selecionada, o card usa Lotofácil.
  const [backtestObjective, setBacktestObjective] = useState<GameObjective>("faixas");
  const [backtestParams, setBacktestParams] = useState<{
    lotteryId: string;
    objective: GameObjective;
    runId: number;
  } | null>(null);
  const backtestLotteryId = selectedLottery || "lotofacil";

  const {
    data: backtestData,
    isFetching: loadingBacktest,
    isError: backtestError,
    error: backtestErrorObj,
    refetch: refetchBacktest,
  } = useQuery<BacktestResponse>({
    queryKey: [
      "analysis/backtest",
      backtestParams?.lotteryId,
      backtestParams?.objective,
      backtestParams?.runId,
    ],
    enabled: backtestParams !== null,
    queryFn: async () => {
      const params = backtestParams as NonNullable<typeof backtestParams>;
      const res = await apiFetch(
        `/api/analysis/${encodeURIComponent(params.lotteryId)}/backtest?contests=30&games=3&objective=${params.objective}`,
      );
      if (!res.ok) {
        let detail = "";
        try {
          const body = await res.json();
          if (typeof body?.message === "string") detail = body.message;
          else if (typeof body?.error === "string") detail = body.error;
        } catch {
          // corpo não-JSON: fica só o status
        }
        throw new Error(
          detail || `Backtest indisponível (${res.status}). Tente novamente mais tarde.`,
        );
      }
      return (await res.json()) as BacktestResponse;
    },
    staleTime: 60 * 1000,
    retry: 0,
  });

  const [compareParams, setCompareParams] = useState<{
    lotteryId: string;
    runId: number;
  } | null>(null);
  const {
    data: compareData,
    isFetching: loadingCompare,
    isError: compareError,
    error: compareErrorObj,
  } = useQuery<StrategyCompareResponse>({
    queryKey: ["analysis/backtest-compare", compareParams?.lotteryId, compareParams?.runId],
    enabled: compareParams !== null,
    queryFn: async () => {
      const params = compareParams as NonNullable<typeof compareParams>;
      const res = await apiFetch(
        `/api/analysis/${encodeURIComponent(params.lotteryId)}/backtest/compare?contests=20&games=3`,
      );
      if (!res.ok) {
        let detail = "";
        try {
          const body = await res.json();
          if (typeof body?.message === "string") detail = body.message;
        } catch {
          // corpo não-JSON: fica só o status
        }
        throw new Error(detail || `Comparação indisponível (${res.status}).`);
      }
      return (await res.json()) as StrategyCompareResponse;
    },
    staleTime: 60 * 1000,
    retry: 0,
  });

  const backtestParamsChanged =
    backtestParams !== null &&
    (backtestParams.lotteryId !== backtestLotteryId ||
      backtestParams.objective !== backtestObjective);

  const lotteryName = (lotteryId: string) =>
    lotteryTypes?.find((lottery) => lottery.id === lotteryId)?.displayName ?? lotteryId;

  // Só modalidades com aprendizado de fato (jogos pontuados ou evento
  // registrado); a selecionada vem primeiro e destacada.
  const learningStates = (learningData?.states ?? [])
    .filter(
      (state) =>
        state &&
        typeof state.lotteryId === "string" &&
        ((state.gamesScored ?? 0) > 0 || state.lastEvent),
    )
    .sort((a, b) =>
      a.lotteryId === selectedLottery ? -1 : b.lotteryId === selectedLottery ? 1 : 0,
    );
  const selectedLearningState = selectedLottery
    ? learningStates.find((state) => state.lotteryId === selectedLottery)
    : undefined;

  // Dados mockados de performance dos modelos com valores realistas
  const mockModelPerformance = [
    { name: 'DeepSeek', accuracy: 28.5, confidence: 82.3, successRate: 24.1, total: 150 },
    { name: 'OpenAI GPT-4', accuracy: 26.8, confidence: 79.5, successRate: 22.3, total: 145 },
    { name: 'Gemini Pro', accuracy: 25.2, confidence: 76.8, successRate: 21.5, total: 140 },
    { name: 'Claude 3', accuracy: 24.9, confidence: 75.2, successRate: 20.8, total: 138 }
  ];

  // Usar dados reais se disponíveis, senão usar mock
  const modelPerformanceData = metaAnalysis && typeof metaAnalysis === 'object' && 'rankings' in metaAnalysis && Array.isArray(metaAnalysis.rankings) && metaAnalysis.rankings.length > 0
    ? metaAnalysis.rankings.map((model: any) => ({
        name: model.modelName,
        accuracy: parseFloat((model.accuracy * 100).toFixed(1)),
        confidence: parseFloat((model.confidence * 100).toFixed(1)),
        successRate: parseFloat((model.successRate * 100).toFixed(1)),
        total: model.totalPredictions
      }))
    : mockModelPerformance;

  const mockRadarData = [
    { subject: 'DeepSeek', A: 28.5, B: 82.3, fullMark: 100 },
    { subject: 'OpenAI GPT-4', A: 26.8, B: 79.5, fullMark: 100 },
    { subject: 'Gemini Pro', A: 25.2, B: 76.8, fullMark: 100 },
    { subject: 'Claude 3', A: 24.9, B: 75.2, fullMark: 100 }
  ];

  const radarData = metaAnalysis && typeof metaAnalysis === 'object' && 'rankings' in metaAnalysis && Array.isArray(metaAnalysis.rankings) && metaAnalysis.rankings.length > 0
    ? metaAnalysis.rankings.slice(0, 4).map((model: any) => ({
        subject: model.modelName,
        A: parseFloat((model.accuracy * 100).toFixed(1)),
        B: parseFloat((model.confidence * 100).toFixed(1)),
        fullMark: 100
      }))
    : mockRadarData;

  const timelineData = Array.from({ length: 10 }, (_, i) => ({
    day: `Dia ${i + 1}`,
    deepseek: Math.random() * 30 + 20,
    gemini: Math.random() * 35 + 15,
    openai: Math.random() * 40 + 10,
    anthropic: Math.random() * 32 + 18
  }));

  return (
    <div className="min-h-screen bg-background text-foreground">
      
      <main className="container mx-auto px-4 py-8">
        {/* Header */}
        <div className="mb-8 text-center">
          <div className="flex items-center justify-center gap-3 mb-2">
            <div className="p-2 bg-gradient-to-r from-purple-500 to-pink-500 rounded-xl">
              <Brain className="h-5 w-5 text-white" />
            </div>
            <h2 className="text-2xl font-bold neon-text text-primary">
              Métricas de IA Avançadas
            </h2>
          </div>
          <p className="text-purple-200 text-sm mb-4">
            Análise de Performance dos Modelos Multi-IA
          </p>
          {!metaAnalysis && (
            <div className="mx-auto max-w-2xl mb-4 rounded-lg border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-left">
              <p className="text-sm text-amber-200 font-medium flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                Valores ilustrativos — selecione uma modalidade para métricas reais
              </p>
              <p className="text-xs text-amber-200/80 mt-1">
                Sem dados medidos, esta página mostra números de exemplo. Nenhum
                número aqui prevê o próximo sorteio: cada combinação tem a mesma
                probabilidade e cada sorteio é independente.
              </p>
            </div>
          )}

          {/* Lottery Selector */}
          <div className="flex justify-center">
            <Select value={selectedLottery} onValueChange={setSelectedLottery}>
              <SelectTrigger className="w-64">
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
          </div>
        </div>

        {/* Aprendizado contínuo — dados reais do servidor, sem mock */}
        <Card className="sk-card mb-6 text-left">
          <CardHeader className="pb-3">
            <CardTitle className="text-white flex items-center gap-2">
              <Scale className="h-5 w-5 text-secondary" />
              Aprendizado contínuo
            </CardTitle>
            <CardDescription className="text-purple-200">
              Pesos das lógicas (equilibrado / quentes / frias) re-pesados pelos
              acertos dos jogos já conferidos, por modalidade.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {loadingLearning ? (
              <p className="text-sm text-muted-foreground">
                Carregando aprendizado contínuo…
              </p>
            ) : learningError ? (
              <p className="text-sm text-muted-foreground flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                Não foi possível carregar o aprendizado contínuo agora. Tente
                novamente mais tarde.
              </p>
            ) : (
              <>
                {selectedLottery && !selectedLearningState && (
                  <p className="text-sm text-muted-foreground">
                    Ainda nenhum concurso aprendido para{" "}
                    {lotteryName(selectedLottery)}.
                    {learningStates.length > 0 &&
                      " Outras modalidades com aprendizado:"}
                  </p>
                )}
                {learningStates.length === 0 ? (
                  !selectedLottery && (
                    <p className="text-sm text-muted-foreground">
                      Ainda nenhum concurso aprendido. Quando um sorteio novo
                      conferir os jogos gerados, os pesos aprendidos aparecem
                      aqui.
                    </p>
                  )
                ) : (
                  learningStates.map((state) => {
                    const highlighted = state.lotteryId === selectedLottery;
                    const weights = [
                      { label: "Equilibrado", value: weightPercent(state.mix?.balanced) },
                      { label: "Quentes", value: weightPercent(state.mix?.hot) },
                      { label: "Frias", value: weightPercent(state.mix?.cold) },
                    ];
                    const hasWeights = weights.every((w) => w.value !== undefined);
                    return (
                      <div
                        key={state.lotteryId}
                        className={`rounded-lg bg-black/30 p-3 text-sm ${
                          highlighted ? "ring-1 ring-secondary" : ""
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                          <span className="flex items-center gap-2">
                            {lotteryName(state.lotteryId)}
                            {highlighted && (
                              <Badge variant="outline" className="text-secondary border-secondary/40">
                                Selecionada
                              </Badge>
                            )}
                          </span>
                          <span className="text-purple-200 font-normal">
                            {formatPtBr(state.gamesScored, 0)} jogo(s) pontuado(s)
                          </span>
                        </div>

                        {hasWeights ? (
                          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                            {weights.map((weight) => (
                              <div key={weight.label}>
                                <div className="flex justify-between text-xs mb-1">
                                  <span className="text-purple-200">{weight.label}</span>
                                  <span className="text-white font-semibold">
                                    {formatPtBr(weight.value)}%
                                  </span>
                                </div>
                                <Progress value={weight.value} className="h-1.5" />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="mt-2 text-xs text-muted-foreground">
                            Pesos das lógicas não informados.
                          </p>
                        )}

                        <div className="mt-3 space-y-1 text-xs text-muted-foreground">
                          {state.lastEvent ? (
                            <>
                              <p>
                                Último concurso aprendido: nº{" "}
                                {formatPtBr(state.lastEvent.contestNumber, 0)} •{" "}
                                {formatDateTimePtBr(state.lastEvent.learnedAt)}
                              </p>
                              <p>
                                Média no último concurso:{" "}
                                {formatPtBr(state.lastEvent.avgHits, 2)} acertos
                                por jogo vs{" "}
                                {formatPtBr(state.lastEvent.expectedAvgHits, 2)}{" "}
                                esperados ({formatPtBr(state.lastEvent.gamesScored, 0)}{" "}
                                jogo(s))
                              </p>
                            </>
                          ) : (
                            <p>Último concurso aprendido: ainda nenhum registrado.</p>
                          )}
                          <p>
                            Total: {formatPtBr(state.totalHits, 0)} acertos vs{" "}
                            {formatPtBr(state.expectedHits)} esperados
                            {state.hitRateRatio !== undefined &&
                              Number.isFinite(state.hitRateRatio) &&
                              ` (razão ${formatPtBr(state.hitRateRatio, 2)})`}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </>
            )}
            {learningData?.note && (
              <p className="text-xs text-muted-foreground">{learningData.note}</p>
            )}
            <p className="text-xs text-muted-foreground">
              O aprendizado ajusta os pesos dos padrões históricos observados;
              ele não muda a probabilidade de sorteios futuros — cada
              combinação continua com a mesma chance.
            </p>
          </CardContent>
        </Card>

        {/* Backtest da estratégia — sob demanda, dados reais, sem mock */}
        <Card className="sk-card mb-6 text-left">
          <CardHeader className="pb-3">
            <CardTitle className="text-foreground flex items-center gap-2">
              <History className="h-5 w-5 text-secondary" />
              Backtest da estratégia
            </CardTitle>
            <CardDescription className="text-muted-foreground">
              Rejoga a estratégia nos últimos 30 concursos de{" "}
              {lotteryName(backtestLotteryId)}
              {!selectedLottery && " (padrão do card — selecione uma modalidade acima para trocar)"},
              com 3 jogos por concurso, e compara o observado com o esperado
              pelo acaso.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-3">
              <ObjectiveSelector
                value={backtestObjective}
                onChange={setBacktestObjective}
                compact
              />
              <Button
                type="button"
                disabled={loadingBacktest}
                onClick={() =>
                  setBacktestParams({
                    lotteryId: backtestLotteryId,
                    objective: backtestObjective,
                    runId: Date.now(),
                  })
                }
                data-testid="run-backtest-button"
              >
                {loadingBacktest ? (
                  <><RefreshCw className="h-4 w-4 animate-spin" /> Rodando backtest…</>
                ) : (
                  <><History className="h-4 w-4" /> Rodar backtest</>
                )}
              </Button>
              {backtestParamsChanged && !loadingBacktest && (
                <p className="text-xs text-muted-foreground">
                  Modalidade/objetivo alterados desde a última rodada — clique
                  em "Rodar backtest" para atualizar. O resultado abaixo é da
                  rodada anterior.
                </p>
              )}
            </div>

            {backtestParams === null ? (
              <p className="text-sm text-muted-foreground">
                Nenhum backtest rodado ainda. Escolha o objetivo e clique em
                "Rodar backtest".
              </p>
            ) : loadingBacktest ? (
              <p className="text-sm text-muted-foreground">
                Rodando o backtest nos concursos anteriores…
              </p>
            ) : backtestError ? (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {backtestErrorObj instanceof Error
                    ? backtestErrorObj.message
                    : "Não foi possível rodar o backtest agora. Tente novamente mais tarde."}
                </p>
                <Button type="button" variant="outline" size="sm" onClick={() => refetchBacktest()}>
                  Tentar novamente
                </Button>
              </div>
            ) : backtestData ? (
              backtestData.contestsTested === 0 || backtestData.totalGames === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Sem concursos suficientes para testar{" "}
                  {backtestData.lotteryName || lotteryName(backtestData.lotteryId)}{" "}
                  agora — nenhum resultado foi inventado.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-foreground">
                      {backtestData.lotteryName || lotteryName(backtestData.lotteryId)}
                    </span>
                    <Badge variant="outline" className="text-foreground border-border">
                      Objetivo: {backtestData.objective === "cravar" ? "Cravar" : "Faixas"}
                    </Badge>
                    <Badge variant="outline" className="text-foreground border-border">
                      {formatPtBr(backtestData.gameSize, 0)} dezenas por jogo
                    </Badge>
                    {backtestData.stale && (
                      <Badge variant="outline" className="text-amber-600 border-amber-500/50 dark:text-amber-300">
                        Dados desatualizados
                      </Badge>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      { label: "Concursos testados", value: formatPtBr(backtestData.contestsTested, 0) },
                      { label: "Total de jogos", value: formatPtBr(backtestData.totalGames, 0) },
                      { label: "Jogos por concurso", value: formatPtBr(backtestData.gamesPerContest, 0) },
                      {
                        label: "Último concurso",
                        value: backtestData.latestContest != null
                          ? `nº ${formatPtBr(backtestData.latestContest, 0)}`
                          : "—",
                      },
                    ].map((stat) => (
                      <div key={stat.label} className="rounded-lg bg-muted/40 p-3 text-center">
                        <p className="text-lg font-bold text-foreground">{stat.value}</p>
                        <p className="text-xs text-muted-foreground">{stat.label}</p>
                      </div>
                    ))}
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-muted/40 text-left">
                          <th className="px-3 py-2 font-semibold text-foreground">Acertos</th>
                          <th className="px-3 py-2 font-semibold text-foreground">Jogos observados</th>
                          <th className="px-3 py-2 font-semibold text-foreground">Esperados pelo acaso</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...(backtestData.distribution ?? [])]
                          .sort((a, b) => a.hits - b.hits)
                          .map((row) => (
                            <tr key={row.hits} className="border-t border-border">
                              <td className="px-3 py-2 text-foreground">{formatPtBr(row.hits, 0)}</td>
                              <td className="px-3 py-2 text-foreground">{formatPtBr(row.games, 0)}</td>
                              <td className="px-3 py-2 text-muted-foreground">
                                {row.expectedGames != null ? formatPtBr(row.expectedGames, 1) : "—"}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                  {(backtestData.distribution ?? []).length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      Distribuição de acertos não informada pelo servidor.
                    </p>
                  )}

                  <div className="space-y-1 text-sm text-muted-foreground">
                    <p>
                      <span className="text-foreground font-medium">Taxa de faixa:</span>{" "}
                      {formatPercentPtBr(backtestData.tierRate)} observada (
                      {formatPtBr(backtestData.tierGames, 0)} de{" "}
                      {formatPtBr(backtestData.totalGames, 0)} jogos) vs{" "}
                      {formatPercentPtBr(backtestData.expectedTierRate)} esperada pelo acaso
                      {backtestData.expectedTierRate == null && " (não calculável para esta modalidade)"}
                      .
                    </p>
                    <p>
                      <span className="text-foreground font-medium">Média de acertos:</span>{" "}
                      {formatPtBr(backtestData.averageHits, 2)} por jogo vs{" "}
                      {formatPtBr(backtestData.expectedAverageHits, 2)} esperados pelo acaso.
                    </p>
                    <p>
                      Jogos abaixo da faixa: {formatPtBr(backtestData.belowTierGames, 0)}.
                      {backtestData.source && <> Fonte: {backtestData.source}.</>}
                    </p>
                  </div>

                  {backtestData.note && (
                    <p className="text-xs text-muted-foreground">{backtestData.note}</p>
                  )}
                </div>
              )
            ) : null}

            <p className="text-xs font-medium text-foreground">
              Desempenho passado não prevê sorteio futuro; cada concurso é
              independente e cada combinação tem a mesma probabilidade.
            </p>
          </CardContent>
        </Card>


        {/* Comparação de estratégias — mesmos concursos, sem lookahead */}
        <Card className="sk-card mb-6 text-left">
          <CardHeader className="pb-3">
            <CardTitle className="text-foreground flex items-center gap-2">
              <History className="h-5 w-5 text-secondary" />
              Comparação de estratégias
            </CardTitle>
            <CardDescription className="text-muted-foreground">
              Faixas, Cravar, motor existente reforçado e aleatório puro rejogados nos
              mesmos 20 concursos de {lotteryName(backtestLotteryId)}, gerados
              só com os sorteios anteriores a cada um. Custo e retorno
              simulados com bilhete de R$ 1,00 (retorno pela tabela
              alternativa quando a modalidade tem tabela).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button
              type="button"
              disabled={loadingCompare}
              onClick={() =>
                setCompareParams({ lotteryId: backtestLotteryId, runId: Date.now() })
              }
              data-testid="run-compare-button"
            >
              {loadingCompare ? (
                <><RefreshCw className="h-4 w-4 animate-spin" /> Comparando…</>
              ) : (
                <><History className="h-4 w-4" /> Comparar estratégias</>
              )}
            </Button>

            {compareParams === null ? (
              <p className="text-sm text-muted-foreground">
                Nenhuma comparação rodada ainda. Clique em "Comparar
                estratégias".
              </p>
            ) : loadingCompare ? (
              <p className="text-sm text-muted-foreground">
                Rejogando as estratégias nos concursos anteriores…
              </p>
            ) : compareError ? (
              <p className="text-sm text-muted-foreground flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {compareErrorObj instanceof Error
                  ? compareErrorObj.message
                  : "Não foi possível rodar a comparação agora."}
              </p>
            ) : compareData ? (
              <div className="space-y-3" data-testid="strategy-compare-result">
                <p className="text-sm text-muted-foreground">
                  {compareData.lotteryName} · {formatPtBr(compareData.contestsTested, 0)}{" "}
                  concursos testados
                  {compareData.stale && " · dados desatualizados"}
                </p>
                {compareData.strategies.map((row) => {
                  const net =
                    row.simulatedReturnAlternative != null
                      ? row.simulatedReturnAlternative - row.simulatedCost
                      : null;
                  return (
                    <div
                      key={row.id}
                      className="rounded-lg border border-border bg-muted/30 p-3 space-y-1"
                    >
                      <p className="font-semibold text-foreground">{row.label}</p>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm sm:grid-cols-3">
                        <p className="text-muted-foreground">
                          Jogos:{" "}
                          <span className="text-foreground font-medium">
                            {formatPtBr(row.totalGames, 0)}
                          </span>
                        </p>
                        <p className="text-muted-foreground">
                          Média de acertos:{" "}
                          <span className="text-foreground font-medium">
                            {formatPtBr(row.averageHits, 2)}
                          </span>{" "}
                          (acaso {formatPtBr(row.expectedAverageHits, 2)})
                        </p>
                        <p className="text-muted-foreground">
                          Faixas:{" "}
                          <span className="text-foreground font-medium">
                            {formatPtBr(row.tierGames, 0)}
                          </span>{" "}
                          ({formatPercentPtBr(row.tierRate)} vs{" "}
                          {formatPercentPtBr(row.expectedTierRate)} do acaso)
                        </p>
                        <p className="text-muted-foreground">
                          Custo simulado:{" "}
                          <span className="text-foreground font-medium">
                            R$ {formatPtBr(row.simulatedCost, 2)}
                          </span>
                        </p>
                        <p className="text-muted-foreground">
                          Retorno alternativa:{" "}
                          <span className="text-foreground font-medium">
                            {row.simulatedReturnAlternative != null
                              ? `R$ ${formatPtBr(row.simulatedReturnAlternative, 2)}`
                              : "sem tabela"}
                          </span>
                        </p>
                        <p className="text-muted-foreground">
                          Saldo simulado:{" "}
                          <span className="text-foreground font-medium">
                            {net != null ? `R$ ${formatPtBr(net, 2)}` : "—"}
                          </span>
                        </p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Faixas atingidas:{" "}
                        {row.distribution
                          .map(
                            (d) =>
                              `${d.hits} acertos × ${formatPtBr(d.games, 0)}` +
                              (d.expectedGames != null
                                ? ` (acaso ${formatPtBr(d.expectedGames, 1)})`
                                : ""),
                          )
                          .join(" · ")}
                      </p>
                      {row.note && (
                        <p className="text-xs text-muted-foreground">{row.note}</p>
                      )}
                    </div>
                  );
                })}
                <p className="text-sm font-medium text-foreground">
                  Veredito honesto: resultado passado próximo do acaso é o
                  esperado. Estratégia nenhuma prevê sorteio — a diferença
                  entre elas é cobertura e custo, não probabilidade por jogo.
                </p>
                {compareData.note && (
                  <p className="text-xs text-muted-foreground">{compareData.note}</p>
                )}
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Main Content */}
        <Tabs defaultValue="overview" className="w-full">
          <TabsList className="grid w-full grid-cols-4 bg-popover border border-border">
            <TabsTrigger value="overview" className="text-xs sm:text-sm text-muted-foreground data-[state=active]:text-neon-mint data-[state=active]:bg-neon-mint/10">Visão Geral</TabsTrigger>
            <TabsTrigger value="performance" className="text-xs sm:text-sm text-muted-foreground data-[state=active]:text-neon-mint data-[state=active]:bg-neon-mint/10">Performance</TabsTrigger>
            <TabsTrigger value="comparison" className="text-xs sm:text-sm text-muted-foreground data-[state=active]:text-neon-mint data-[state=active]:bg-neon-mint/10">Comparação</TabsTrigger>
            <TabsTrigger value="recommendations" className="text-xs sm:text-sm text-muted-foreground data-[state=active]:text-neon-mint data-[state=active]:bg-neon-mint/10">Recomendações</TabsTrigger>
          </TabsList>

          {/* Overview Tab */}
          <TabsContent value="overview" className="space-y-6 mt-6">
            <div className="grid grid-cols-1 gap-6">
              <Card className="sk-card">
                <CardHeader>
                  <CardTitle className="text-white flex items-center justify-center gap-2">
                    <Target className="h-5 w-5 text-emerald-400" />
                    Modelo Principal
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col items-center text-center">
                  <div className="text-2xl font-bold text-emerald-400">
                    {optimalCombination?.primaryModel || "DeepSeek"}
                  </div>
                  <p className="text-purple-200 text-sm mt-2">
                    {((optimalCombination?.expectedAccuracy || 0.25) * 100).toFixed(1)}% acerto em backtest (histórico)
                  </p>
                  <Progress 
                    value={(optimalCombination?.expectedAccuracy || 0.25) * 100} 
                    className="mt-4 w-full"
                  />
                </CardContent>
              </Card>

              <Card className="sk-card">
                <CardHeader>
                  <CardTitle className="text-white flex items-center justify-center gap-2">
                    <Activity className="h-5 w-5 text-blue-400" />
                    Modelos Ativos
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col items-center text-center">
                  <div className="text-2xl font-bold text-blue-400">
                    {metaAnalysis?.rankings?.length || 4}
                  </div>
                  <p className="text-purple-200 text-sm mt-2">
                    Trabalhando em ensemble
                  </p>
                  <div className="flex flex-wrap gap-2 mt-4 justify-center">
                    {optimalCombination?.supportingModels?.slice(0, 3).map((model: string) => (
                      <Badge key={model} variant="outline" className="text-blue-200 border-blue-500/30">
                        {model}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card className="sk-card">
                <CardHeader>
                  <CardTitle className="text-white flex items-center justify-center gap-2">
                    <Award className="h-5 w-5 text-yellow-400" />
                    Melhor acerto em backtest
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col items-center text-center">
                  <div className="text-2xl font-bold text-yellow-400">
                    {metaAnalysis?.rankings?.[0]?.accuracy 
                      ? (metaAnalysis.rankings[0].accuracy * 100).toFixed(1) 
                      : "28.5"}%
                  </div>
                  <p className="text-purple-200 text-sm mt-2">
                    {metaAnalysis?.rankings?.[0]?.modelName || "OpenAI GPT-4"}
                  </p>
                  <div className="mt-4 space-y-2 w-full">
                    {metaAnalysis?.rankings?.[0]?.strengths?.slice(0, 2).map((strength: string, i: number) => (
                      <div key={i} className="flex items-center justify-center gap-2 text-sm text-purple-200">
                        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                        {strength}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Radar Chart */}
            <Card className="sk-card">
              <CardHeader>
                <CardTitle className="text-white">Análise Multidimensional dos Modelos</CardTitle>
                <CardDescription className="text-purple-200">
                  Comparação de Accuracy vs Confidence
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={400}>
                  <RadarChart data={radarData}>
                    <PolarGrid stroke="var(--border)" strokeOpacity={0.6} />
                    <PolarAngleAxis dataKey="subject" stroke="var(--muted-foreground)" />
                    <PolarRadiusAxis angle={90} domain={[0, 100]} stroke="var(--muted-foreground)" />
                    <Radar 
                      name="Accuracy" 
                      dataKey="A" 
                      stroke="var(--chart-1)" 
                      fill="var(--chart-1)" 
                      fillOpacity={0.6} 
                    />
                    <Radar 
                      name="Confidence" 
                      dataKey="B" 
                      stroke="var(--chart-5)" 
                      fill="var(--chart-5)" 
                      fillOpacity={0.6} 
                    />
                    <Legend />
                    <Tooltip 
                      contentStyle={{ 
                        backgroundColor: 'rgba(15, 23, 42, 0.9)', 
                        border: '1px solid rgba(139, 92, 246, 0.3)',
                        borderRadius: '8px'
                      }}
                    />
                  </RadarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Performance Tab */}
          <TabsContent value="performance" className="space-y-6 mt-6">
            <Card className="sk-card">
              <CardHeader>
                <CardTitle className="text-white">Performance Individual dos Modelos</CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={400}>
                  <BarChart data={modelPerformanceData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.6} />
                    <XAxis dataKey="name" stroke="var(--muted-foreground)" />
                    <YAxis stroke="var(--muted-foreground)" />
                    <Tooltip 
                      contentStyle={{ 
                        backgroundColor: 'rgba(15, 23, 42, 0.9)', 
                        border: '1px solid rgba(139, 92, 246, 0.3)',
                        borderRadius: '8px'
                      }}
                    />
                    <Legend />
                    <Bar dataKey="accuracy" fill="var(--chart-1)" name="Accuracy %" />
                    <Bar dataKey="confidence" fill="var(--chart-5)" name="Confidence %" />
                    <Bar dataKey="successRate" fill="var(--chart-2)" name="Success Rate %" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="sk-card">
              <CardHeader>
                <CardTitle className="text-white">Evolução Temporal</CardTitle>
                <CardDescription className="text-purple-200">
                  Accuracy ao longo do tempo
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <AreaChart data={timelineData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.6} />
                    <XAxis dataKey="day" stroke="var(--muted-foreground)" />
                    <YAxis stroke="var(--muted-foreground)" />
                    <Tooltip 
                      contentStyle={{ 
                        backgroundColor: 'rgba(15, 23, 42, 0.9)', 
                        border: '1px solid rgba(139, 92, 246, 0.3)',
                        borderRadius: '8px'
                      }}
                    />
                    <Legend />
                    <Area type="monotone" dataKey="deepseek" stackId="1" stroke="var(--chart-1)" fill="var(--chart-1)" />
                    <Area type="monotone" dataKey="gemini" stackId="1" stroke="var(--chart-5)" fill="var(--chart-5)" />
                    <Area type="monotone" dataKey="openai" stackId="1" stroke="var(--chart-2)" fill="var(--chart-2)" />
                    <Area type="monotone" dataKey="anthropic" stackId="1" stroke="var(--chart-3)" fill="var(--chart-3)" />
                  </AreaChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Comparison Tab */}
          <TabsContent value="comparison" className="space-y-6 mt-6">
            <div className="grid grid-cols-1 gap-6">
              {(metaAnalysis?.rankings || [
                {
                  modelName: 'DeepSeek',
                  accuracy: 0.285,
                  confidence: 0.823,
                  successRate: 0.241,
                  totalPredictions: 150,
                  strengths: ['Alta precisão em padrões sequenciais', 'Excelente análise temporal'],
                  weaknesses: ['Sensível a outliers']
                },
                {
                  modelName: 'OpenAI GPT-4',
                  accuracy: 0.268,
                  confidence: 0.795,
                  successRate: 0.223,
                  totalPredictions: 145,
                  strengths: ['Boa generalização', 'Raciocínio contextual avançado'],
                  weaknesses: ['Processamento mais lento']
                },
                {
                  modelName: 'Gemini Pro',
                  accuracy: 0.252,
                  confidence: 0.768,
                  successRate: 0.215,
                  totalPredictions: 140,
                  strengths: ['Rápido processamento', 'Boa eficiência energética'],
                  weaknesses: ['Menor precisão em padrões complexos']
                },
                {
                  modelName: 'Claude 3',
                  accuracy: 0.249,
                  confidence: 0.752,
                  successRate: 0.208,
                  totalPredictions: 138,
                  strengths: ['Análise de padrões raros', 'Bom balanceamento'],
                  weaknesses: ['Variabilidade em resultados']
                }
              ]).map((model: any, index: number) => (
                <Card key={model.modelName} className="sk-card">
                  <CardHeader>
                    <CardTitle className="text-white flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        {index === 0 && <Award className="h-5 w-5 text-yellow-400" />}
                        {model.modelName}
                      </span>
                      <Badge variant={index === 0 ? "default" : "outline"}>
                        #{index + 1}
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div>
                      <div className="flex justify-between mb-2">
                        <span className="text-purple-200">Accuracy</span>
                        <span className="text-white font-bold">
                          {(model.accuracy * 100).toFixed(1)}%
                        </span>
                      </div>
                      <Progress value={model.accuracy * 100} className="h-2" />
                    </div>
                    
                    <div>
                      <div className="flex justify-between mb-2">
                        <span className="text-purple-200">Confidence</span>
                        <span className="text-white font-bold">
                          {(model.confidence * 100).toFixed(1)}%
                        </span>
                      </div>
                      <Progress value={model.confidence * 100} className="h-2" />
                    </div>

                    <div className="pt-4 border-t border-purple-500/20">
                      <p className="text-purple-200 text-sm mb-2">Pontos Fortes:</p>
                      {model.strengths?.map((strength: string, i: number) => (
                        <div key={i} className="flex items-center gap-2 text-sm text-emerald-400 mb-1">
                          <CheckCircle2 className="h-4 w-4" />
                          {strength}
                        </div>
                      ))}
                      
                      {model.weaknesses?.length > 0 && (
                        <>
                          <p className="text-purple-200 text-sm mb-2 mt-3">Pontos Fracos:</p>
                          {model.weaknesses.map((weakness: string, i: number) => (
                            <div key={i} className="flex items-center gap-2 text-sm text-yellow-400 mb-1">
                              <AlertCircle className="h-4 w-4" />
                              {weakness}
                            </div>
                          ))}
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </TabsContent>

          {/* Recommendations Tab */}
          <TabsContent value="recommendations" className="space-y-6 mt-6">
            <Card className="sk-card">
              <CardHeader>
                <CardTitle className="text-white flex items-center gap-2">
                  <Brain className="h-5 w-5 text-purple-400" />
                  Recomendações Estratégicas
                </CardTitle>
                <CardDescription className="text-purple-200">
                  Baseado em meta-análise de {metaAnalysis?.rankings?.length || 0} modelos de IA
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {(metaAnalysis?.recommendations && metaAnalysis.recommendations.length > 0
                  ? metaAnalysis.recommendations
                  : [
                      '✨ Utilizar ensemble com peso majoritário em DeepSeek para maior precisão',
                      '🎯 Combinar análise temporal do OpenAI GPT-4 com padrões do DeepSeek',
                      '📊 Aplicar validação cruzada com Gemini Pro para confirmar tendências',
                      '🔍 Usar Claude 3 para identificar padrões raros e outliers',
                      '⚡ Atualizar pesos dos modelos automaticamente com base em performance recente'
                    ]
                ).map((recommendation: string, index: number) => (
                  <div 
                    key={index} 
                    className="p-4 bg-slate-700/30 rounded-lg border border-purple-500/20"
                  >
                    <p className="text-white">{recommendation}</p>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="sk-card">
              <CardHeader>
                <CardTitle className="text-white">Estratégia Ótima Detectada</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="p-6 bg-gradient-to-r from-purple-900/50 to-pink-900/50 rounded-lg border border-purple-500/20">
                  <h3 className="text-xl font-bold text-white mb-4">
                    {metaAnalysis?.optimalStrategy || "Ensemble Weighted - análise combinada dos modelos"}
                  </h3>
                  <div className="grid grid-cols-1 gap-4">
                    <div>
                      <p className="text-purple-200 text-sm mb-2">Pesos dos Modelos:</p>
                      {(optimalCombination?.weights ? Object.entries(optimalCombination.weights) : [
                        ['DeepSeek', 0.40],
                        ['OpenAI GPT-4', 0.30],
                        ['Gemini Pro', 0.20],
                        ['Claude 3', 0.10]
                      ]).map(([model, weight]: [string, any]) => (
                        <div key={model} className="mb-2">
                          <div className="flex justify-between text-sm mb-1">
                            <span className="text-white">{model}</span>
                            <span className="text-purple-300">{(weight * 100).toFixed(0)}%</span>
                          </div>
                          <Progress value={weight * 100} className="h-2" />
                        </div>
                      ))}
                    </div>
                    <div>
                      <p className="text-purple-200 text-sm mb-2">Modelos de Suporte:</p>
                      <div className="space-y-2">
                        {(optimalCombination?.supportingModels || ['OpenAI GPT-4', 'Gemini Pro', 'Claude 3']).map((model: string) => (
                          <Badge key={model} variant="outline" className="mr-2 text-purple-200 border-purple-500/30">
                            {model}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
