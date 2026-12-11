import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { apiFetch, apiRequest } from "@/lib/queryClient";
import { formatBRL } from "@/components/CheckModeSelector";
import ObjectiveSelector from "@/components/ObjectiveSelector";
import {
  alternativeExpectedReturn,
  buildLooseGamesFromPool,
  buildWheel,
  decideAutomaticGames,
  DEFAULT_AUTO_BUDGET,
  formatOneIn,
  getAlternativeTable,
  getLotteryRule,
  maxPrizeProbability,
  optimizeLooseGames,
  suggestAnalysisPool,
  wheelConditionProbability,
  wheelGuaranteeText,
  type AutomaticDecision,
  type CheckMode,
  type GameObjective,
  type WheelResult,
} from "@workspace/lottery-engine";
import { Brain, ChevronDown, Grid3x3, Loader2, RotateCcw, ShieldCheck, Sparkles, Wand2 } from "lucide-react";

export interface UnifiedResult {
  games: number[][];
  pool: number[];
  summary: string;
  guaranteeText: string | null;
}

interface UnifiedPanelProps {
  lotteryId: string;
  checkMode: CheckMode;
  ticketValue: number;
  specialChoice: string;
  isAuthenticated: boolean;
  onNeedLogin: () => void;
  onGameSizeChange: (gameSize: number) => void;
  onGenerated: (result: UnifiedResult) => void;
}

const TEMP_STYLE: Record<string, string> = {
  hot: "border-red-400/60 text-red-300",
  warm: "border-border text-muted-foreground",
  cold: "border-blue-400/60 text-blue-300",
};

/**
 * Fluxo unificado (pedido do Alex): análise e fechamento trabalhando
 * JUNTOS, sem botão para cada modo. A análise monta e ordena o grupo
 * de dezenas; a cobertura garante o fechamento desse grupo (ou, com a
 * garantia desligada, os jogos avulsos saem do mesmo grupo). Um botão
 * só: "Gerar jogos".
 *
 * Honestidade: análise organiza a escolha, fechamento organiza a
 * cobertura — nenhum dos dois muda a chance do sorteio.
 */
export default function UnifiedPanel({
  lotteryId,
  checkMode,
  ticketValue,
  specialChoice,
  isAuthenticated,
  onNeedLogin,
  onGameSizeChange,
  onGenerated,
}: UnifiedPanelProps) {
  const rule = getLotteryRule(lotteryId);
  const { toast } = useToast();
  const [gameSizeInput, setGameSizeInput] = useState<number | "">("");
  const [poolSizeInput, setPoolSizeInput] = useState<number | "">("");
  const [manualPool, setManualPool] = useState<number[] | null>(null);
  const [guaranteeOn, setGuaranteeOn] = useState(true);
  const [conditionInput, setConditionInput] = useState<number | "">("");
  const [guaranteeInput, setGuaranteeInput] = useState<number | "">("");
  const [gamesInput, setGamesInput] = useState<number | "">("");
  const [pricePerGame, setPricePerGame] = useState(1);
  const [objective, setObjective] = useState<GameObjective>("faixas");
  const [budgetInput, setBudgetInput] = useState<number | "">("");
  const [savingAuto, setSavingAuto] = useState(false);
  const [autoSaved, setAutoSaved] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<{
    games: number[][];
    wheel: WheelResult | null;
    summary: string;
  } | null>(null);

  const wheelApplicable = !!rule && rule.id !== "supersete" && rule.id !== "lotomania";
  const gameSize =
    gameSizeInput === "" || Number.isNaN(gameSizeInput)
      ? (rule?.minNumbers ?? 0)
      : gameSizeInput;
  const defaultPoolSize = rule
    ? Math.min(rule.totalNumbers, gameSize + 3)
    : 0;
  const poolSize =
    poolSizeInput === "" || Number.isNaN(poolSizeInput)
      ? defaultPoolSize
      : poolSizeInput;
  const condition =
    conditionInput === "" || Number.isNaN(conditionInput)
      ? Math.max(1, (rule?.drawCount ?? 1) - 1)
      : conditionInput;
  const guarantee =
    guaranteeInput === "" || Number.isNaN(guaranteeInput)
      ? Math.max(1, gameSize - 2)
      : guaranteeInput;
  const gamesCount =
    gamesInput === "" || Number.isNaN(gamesInput)
      ? guaranteeOn && wheelApplicable
        ? 30
        : 5
      : gamesInput;
  const unitPrice =
    checkMode === "alternative"
      ? Number.isFinite(ticketValue) && ticketValue > 0
        ? ticketValue
        : 1
      : Number.isFinite(pricePerGame) && pricePerGame > 0
        ? pricePerGame
        : 1;

  useEffect(() => {
    setManualPool(null);
    setResult(null);
    setGameSizeInput("");
    setPoolSizeInput("");
    setConditionInput("");
    setGuaranteeInput("");
    setGamesInput("");
    setAutoSaved(false);
  }, [lotteryId]);

  useEffect(() => {
    if (rule) onGameSizeChange(gameSize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameSize, lotteryId]);

  const analysisQuery = useQuery({
    queryKey: ["/api/analysis/unified", lotteryId],
    enabled: !!lotteryId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const res = await apiFetch(
        `/api/analysis/${encodeURIComponent(lotteryId)}?games=0`,
      );
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
  });
  const analysis = analysisQuery.data?.analysis;
  const learningMix = analysisQuery.data?.learning?.state?.mix;
  const stale = analysisQuery.data?.data?.stale === true;

  const suggestion = useMemo(() => {
    if (!rule) return null;
    return suggestAnalysisPool({
      rule,
      frequencies: analysis?.frequencies ?? [],
      poolSize,
      objective,
      mix: learningMix,
      grid: analysis?.grid,
      drawsAnalyzed: analysis?.drawsAnalyzed,
      pairs: analysis?.pairs,
      triples: analysis?.triples,
      recentShifts: analysis?.recentWindow
        ? [...(analysis.recentWindow.heated ?? []), ...(analysis.recentWindow.cooled ?? [])]
        : undefined,
      positional: analysis?.positional,
    });
  }, [rule, analysis, poolSize, objective, learningMix]);

  const pool = manualPool ?? suggestion?.pool ?? [];

  // ── Automático (caminho principal): a análise roda sozinha e o motor
  // decide perfil, grupo, dezenas por jogo, objetivo, garantia e
  // quantidade de jogos pelo melhor custo-benefício dentro do
  // orçamento. Zero decisão manual; os jogos já nascem prontos.
  const budget =
    budgetInput === "" || Number.isNaN(budgetInput) || budgetInput <= 0
      ? DEFAULT_AUTO_BUDGET
      : budgetInput;
  const decision: AutomaticDecision | null = useMemo(() => {
    if (!rule || analysisQuery.isLoading) return null;
    return decideAutomaticGames({
      rule,
      frequencies: analysis?.frequencies ?? [],
      draws: analysisQuery.data?.data?.draws,
      mix: learningMix,
      grid: analysis?.grid,
      drawsAnalyzed: analysis?.drawsAnalyzed,
      pairs: analysis?.pairs,
      triples: analysis?.triples,
      recentShifts: analysis?.recentWindow
        ? [...(analysis.recentWindow.heated ?? []), ...(analysis.recentWindow.cooled ?? [])]
        : undefined,
      positional: analysis?.positional,
      budget,
      unitPrice,
      checkMode,
      fitness: {
        sumMean: analysis?.sums?.mean,
        evensMean: analysis?.parity?.meanEvens,
        consecutivesMean: analysis?.consecutives?.meanPairs,
        rangeMean: analysis?.range?.mean,
        repeatsMean: analysis?.repeats?.meanFromPrevious,
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rule, analysis, budget, unitPrice, checkMode, learningMix]);

  useEffect(() => {
    setAutoSaved(false);
  }, [decision]);

  useEffect(() => {
    if (decision) onGameSizeChange(decision.config.gameSize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decision?.config.gameSize, lotteryId]);

  const saveAutomatic = async () => {
    if (!decision) return;
    if (!isAuthenticated) {
      toast({
        title: "Faça login para gerar jogos",
        description: "Entre na sua conta para gerar e salvar seus jogos.",
        variant: "destructive",
      });
      onNeedLogin();
      return;
    }
    setSavingAuto(true);
    try {
      const guaranteeText = decision.wheel
        ? wheelGuaranteeText(lotteryId, decision.wheel)
        : null;
      for (const game of decision.games) {
        await apiRequest("POST", "/api/user/games", {
          lotteryId,
          selectedNumbers: game,
          strategy: "automatico",
          reasoning:
            `${decision.explanation} ${decision.summary} ` +
            (guaranteeText ??
              `Jogos avulsos do grupo de ${decision.pool.length} dezenas, sem garantia de cobertura.`),
          ...(specialChoice ? { specialChoice } : {}),
          ...(checkMode === "alternative" && getAlternativeTable(lotteryId)
            ? { checkMode: "alternative", ticketValue: unitPrice }
            : {}),
        });
      }
      setAutoSaved(true);
      onGenerated({
        games: decision.games,
        pool: decision.pool,
        summary: decision.summary,
        guaranteeText,
      });
      toast({
        title: "Jogos gerados!",
        description: `${decision.games.length} jogo(s) salvos para conferência automática.`,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "";
      if (msg.startsWith("401")) {
        toast({
          title: "Faça login para gerar jogos",
          description: "Sua sessão não está ativa. Entre na sua conta e tente de novo.",
          variant: "destructive",
        });
        onNeedLogin();
        return;
      }
      toast({
        title: "Erro ao gerar jogos",
        description: "Não foi possível salvar os jogos. Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setSavingAuto(false);
    }
  };
  const rankedByNumber = useMemo(
    () => new Map((suggestion?.ranked ?? []).map((r) => [r.number, r])),
    [suggestion],
  );

  if (!rule) {
    return (
      <p className="text-sm text-muted-foreground">
        Selecione uma modalidade: a análise monta o grupo de dezenas e a
        cobertura fecha os jogos em cima dele, num fluxo só.
      </p>
    );
  }

  const togglePoolNumber = (n: number) => {
    setResult(null);
    const current = [...pool];
    if (current.includes(n)) {
      setManualPool(current.filter((x) => x !== n));
      return;
    }
    if (current.length >= poolSize) {
      // Troca: sai a dezena mais fraca do grupo segundo a análise.
      const weakest = [...current].sort(
        (a, b) =>
          (rankedByNumber.get(a)?.score ?? 0) - (rankedByNumber.get(b)?.score ?? 0),
      )[0];
      setManualPool(
        current.filter((x) => x !== weakest).concat(n).sort((a, b) => a - b),
      );
    } else {
      setManualPool([...current, n].sort((a, b) => a - b));
    }
  };

  const generate = async () => {
    if (!isAuthenticated) {
      toast({
        title: "Faça login para gerar jogos",
        description: "Entre na sua conta para gerar e salvar seus jogos.",
        variant: "destructive",
      });
      onNeedLogin();
      return;
    }
    if (pool.length < gameSize) {
      toast({
        title: "Grupo pequeno demais",
        description: `O grupo precisa de pelo menos ${gameSize} dezenas.`,
        variant: "destructive",
      });
      return;
    }
    setGenerating(true);
    try {
      let games: number[][];
      let wheel: WheelResult | null = null;
      let guaranteeText: string | null = null;
      if (guaranteeOn && wheelApplicable) {
        const built = buildWheel({
          pool,
          gameSize,
          guaranteeHits: guarantee,
          conditionHits: condition,
          maxGames: Math.min(Math.max(gamesCount, 1), 100),
        });
        if ("error" in built) {
          toast({
            title: "Não deu para montar a cobertura",
            description: built.error,
            variant: "destructive",
          });
          return;
        }
        wheel = built;
        games = built.games;
        guaranteeText = wheelGuaranteeText(lotteryId, built);
      } else {
        const loose = buildLooseGamesFromPool({
          rule,
          pool,
          ranked: suggestion?.ranked ?? [],
          gameSize,
          count: Math.min(Math.max(gamesCount, 1), 20),
          objective,
        });
        games = optimizeLooseGames(loose, pool, {
          rule,
          ranked: suggestion?.ranked ?? [],
          sumMean: analysis?.sums?.mean,
          evensMean: analysis?.parity?.meanEvens,
          consecutivesMean: analysis?.consecutives?.meanPairs,
          rangeMean: analysis?.range?.mean,
          repeatsMean: analysis?.repeats?.meanFromPrevious,
        });
      }
      const summary = suggestion?.summary ?? "";
      for (const game of games) {
        await apiRequest("POST", "/api/user/games", {
          lotteryId,
          selectedNumbers: game,
          strategy: "unificado",
          reasoning:
            `${summary} ` +
            (guaranteeText ??
              `Jogos avulsos do grupo de ${pool.length} dezenas, sem garantia de cobertura.`),
          ...(specialChoice ? { specialChoice } : {}),
          ...(checkMode === "alternative" && getAlternativeTable(lotteryId)
            ? { checkMode: "alternative", ticketValue: unitPrice }
            : {}),
        });
      }
      setResult({ games, wheel, summary });
      onGenerated({ games, pool, summary, guaranteeText });
      toast({
        title: "Jogos gerados!",
        description: `${games.length} jogo(s) salvos para conferência automática.`,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "";
      if (msg.startsWith("401")) {
        toast({
          title: "Faça login para gerar jogos",
          description: "Sua sessão não está ativa. Entre na sua conta e tente de novo.",
          variant: "destructive",
        });
        onNeedLogin();
        return;
      }
      toast({
        title: "Erro ao gerar jogos",
        description: "Não foi possível gerar e salvar os jogos. Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setGenerating(false);
    }
  };

  const numbers = Array.from(
    { length: rule.totalNumbers },
    (_, i) => rule.startNumber + i,
  );
  const conditionProbability =
    result?.wheel != null
      ? wheelConditionProbability(rule, result.wheel.pool.length, result.wheel.conditionHits)
      : null;
  const maxPrize = result ? maxPrizeProbability(rule, result.games) : null;
  const expectedReturn =
    checkMode === "alternative"
      ? alternativeExpectedReturn(rule, gameSize, unitPrice)
      : null;

  return (
    <div className="space-y-4" data-testid="unified-panel">
      {/* ── Automático: zero decisão, jogos prontos ao abrir ── */}
      <div
        className="rounded-xl border border-primary/50 bg-primary/5 p-4 space-y-3"
        data-testid="automatic-panel"
      >
        <p className="flex items-center gap-2 font-semibold text-foreground">
          <Wand2 className="h-5 w-5 text-primary" />
          Automático — o motor decide sozinho
        </p>
        <p className="text-sm text-muted-foreground">
          A análise roda na hora e pega a melhor opção: perfil calibrado
          nos últimos concursos, grupo, garantia e quantidade de jogos
          pelo melhor custo-benefício. Você só confirma.
        </p>
        {analysisQuery.isLoading || !decision ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Analisando e
            montando os jogos…
          </p>
        ) : (
          <>
            <p className="text-sm text-foreground" data-testid="automatic-explanation">
              {decision.explanation}
            </p>
            <div>
              <Label className="text-sm font-medium text-foreground">
                Grupo escolhido pela análise ({decision.pool.length} dezenas)
              </Label>
              <div className="mt-2 flex flex-wrap gap-1.5" data-testid="automatic-pool">
                {decision.pool.map((n) => (
                  <span
                    key={n}
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-primary bg-primary/20 text-sm font-semibold text-foreground ring-1 ring-primary"
                  >
                    {String(n).padStart(2, "0")}
                  </span>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {decision.summary}
                {stale && " Atenção: dados da fonte desatualizados."}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm space-y-1.5" data-testid="automatic-metrics">
              <p className="font-semibold text-foreground">
                {decision.games.length} jogos de {decision.config.gameSize}{" "}
                dezenas · custo total {formatBRL(decision.totalCost)} de{" "}
                {formatBRL(decision.budget)} de orçamento
              </p>
              {decision.wheel && (
                <p className="text-foreground">
                  {wheelGuaranteeText(lotteryId, decision.wheel)}
                </p>
              )}
              <p className="text-foreground">
                Chance de pelo menos um jogo cair em faixa premiada:{" "}
                <span className="font-semibold">
                  {(decision.probabilityAnyPrize * 100).toFixed(1).replace(".", ",")}%
                </span>{" "}
                (estimativa por simulação determinística).
              </p>
              {decision.maxPrize && decision.maxPrize.probability > 0 && (
                <p className="text-foreground">
                  Prêmio máximo: o conjunto cobre{" "}
                  {decision.maxPrize.coveredCombinations.toLocaleString("pt-BR")} de{" "}
                  {decision.maxPrize.totalCombinations.toLocaleString("pt-BR")}{" "}
                  combinações — chance real{" "}
                  <span className="font-semibold">
                    {formatOneIn(decision.maxPrize.probability)}
                  </span>
                  {decision.maxPrize.exact ? " (cálculo exato)" : " (aproximação)"}.
                </p>
              )}
              {decision.expectedReturn != null && (
                <p className="text-foreground">
                  Retorno esperado na alternativa:{" "}
                  <span className="font-semibold">
                    {formatBRL(decision.expectedReturn)}
                  </span>{" "}
                  para um custo de {formatBRL(decision.totalCost)} — em
                  média, no longo prazo, retorna menos do que custa.
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Automático otimiza construção e custo-benefício — não prevê
                sorteio nem muda a chance de cada jogo, que é a mesma de
                qualquer combinação.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <Label htmlFor="automatic-budget" className="text-sm">
                  Orçamento (R$, opcional)
                </Label>
                <Input
                  id="automatic-budget"
                  type="number"
                  min={1}
                  step="1"
                  placeholder={String(DEFAULT_AUTO_BUDGET)}
                  value={budgetInput}
                  onChange={(e) =>
                    setBudgetInput(e.target.value === "" ? "" : e.target.valueAsNumber)
                  }
                  className="bg-input border-border mt-1 w-[140px]"
                  data-testid="automatic-budget-input"
                />
              </div>
              <p className="pb-2 text-xs text-muted-foreground">
                Só mexa se quiser gastar mais ou menos — o motor recalcula
                a melhor opção na hora.
              </p>
            </div>
            <Button
              type="button"
              onClick={saveAutomatic}
              disabled={savingAuto || autoSaved}
              data-testid="automatic-generate-button"
              className="w-full border text-white bg-primary/20 hover:bg-primary/30 border-primary/50"
            >
              {savingAuto ? (
                <>
                  <Loader2 className="h-5 w-5 mr-2 animate-spin" /> SALVANDO JOGOS…
                </>
              ) : autoSaved ? (
                <>
                  <ShieldCheck className="h-5 w-5 mr-2" /> JOGOS SALVOS
                </>
              ) : (
                <>
                  <Sparkles className="h-5 w-5 mr-2" /> GERAR JOGOS
                </>
              )}
            </Button>
          </>
        )}
      </div>

      {/* ── Manual: opção avançada, nunca o caminho principal ── */}
      <details className="rounded-xl border border-border" data-testid="manual-advanced">
        <summary className="flex cursor-pointer items-center gap-2 p-3 text-sm font-medium text-muted-foreground hover:text-foreground">
          <ChevronDown className="h-4 w-4" />
          Ajustar manualmente (avançado)
        </summary>
        <div className="space-y-4 p-3 pt-0">
          <div>
            <Label className="text-sm font-medium text-foreground mb-2 block">
              Objetivo
            </Label>
            <ObjectiveSelector value={objective} onChange={setObjective} />
          </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="unified-game-size" className="text-sm">
            Dezenas por jogo
          </Label>
          <Input
            id="unified-game-size"
            type="number"
            min={rule.minNumbers}
            max={rule.totalNumbers}
            placeholder={String(rule.minNumbers)}
            value={gameSizeInput}
            onChange={(e) => {
              setGameSizeInput(e.target.value === "" ? "" : e.target.valueAsNumber);
              setResult(null);
            }}
            className="bg-input border-border mt-1"
            data-testid="unified-game-size-input"
          />
        </div>
        <div>
          <Label htmlFor="unified-pool-size" className="text-sm">
            Tamanho do grupo
          </Label>
          <Input
            id="unified-pool-size"
            type="number"
            min={gameSize}
            max={Math.min(rule.totalNumbers, 30)}
            placeholder={String(defaultPoolSize)}
            value={poolSizeInput}
            onChange={(e) => {
              setPoolSizeInput(e.target.value === "" ? "" : e.target.valueAsNumber);
              setManualPool(null);
              setResult(null);
            }}
            className="bg-input border-border mt-1"
            data-testid="unified-pool-size-input"
          />
        </div>
      </div>

      <div>
        <Label className="flex items-center text-sm font-medium text-foreground mb-2">
          <Grid3x3 className="h-4 w-4 mr-2 text-primary" />
          Grupo da análise ({pool.length} dezenas — toque para trocar)
        </Label>
        {analysisQuery.isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Analisando os últimos
            concursos…
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5" data-testid="unified-pool">
              {numbers.map((n) => {
                const selected = pool.includes(n);
                const ranked = rankedByNumber.get(n);
                return (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={selected}
                    title={ranked ? `${String(n).padStart(2, "0")} — ${ranked.reason}` : undefined}
                    data-testid={`unified-number-${n}`}
                    onClick={() => togglePoolNumber(n)}
                    className={`h-10 w-10 rounded-full border text-sm font-semibold transition-colors ${
                      selected
                        ? "border-primary bg-primary/20 text-foreground ring-1 ring-primary"
                        : `${TEMP_STYLE[ranked?.temperature ?? "warm"]} hover:border-primary/50 hover:text-foreground`
                    }`}
                  >
                    {String(n).padStart(2, "0")}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              <span className="text-red-300">vermelho = quente</span> ·{" "}
              <span className="text-blue-300">azul = fria/atrasada</span> ·
              anel = dentro do grupo
              {stale && " · atenção: dados da fonte desatualizados"}
              {analysisQuery.isError &&
                " · análise indisponível agora: grupo montado sem os sinais históricos"}
            </p>
            {suggestion && (
              <p className="mt-2 text-sm text-muted-foreground" data-testid="unified-summary">
                {suggestion.summary}
              </p>
            )}
            {manualPool && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mt-1"
                onClick={() => {
                  setManualPool(null);
                  setResult(null);
                }}
              >
                <RotateCcw className="h-4 w-4 mr-1" /> Voltar ao grupo da análise
              </Button>
            )}
          </>
        )}
      </div>

      {wheelApplicable ? (
        <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="unified-guarantee-toggle" className="flex items-center text-sm font-medium">
              <ShieldCheck className="h-4 w-4 mr-2 text-primary" />
              Cobertura garantida do grupo
            </Label>
            <Switch
              id="unified-guarantee-toggle"
              checked={guaranteeOn}
              onCheckedChange={(v) => {
                setGuaranteeOn(v);
                setResult(null);
              }}
              data-testid="unified-guarantee-toggle"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Ligada: os jogos cobrem o grupo com garantia verificada em todas
            as combinações. Desligada: jogos avulsos do mesmo grupo, sem
            garantia — o fluxo é o mesmo.
          </p>
          {guaranteeOn && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="unified-condition" className="text-sm">
                  Se caírem no grupo
                </Label>
                <Input
                  id="unified-condition"
                  type="number"
                  min={1}
                  max={rule.drawCount}
                  placeholder={String(Math.max(1, rule.drawCount - 1))}
                  value={conditionInput}
                  onChange={(e) =>
                    setConditionInput(e.target.value === "" ? "" : e.target.valueAsNumber)
                  }
                  className="bg-input border-border mt-1"
                  data-testid="unified-condition-input"
                />
              </div>
              <div>
                <Label htmlFor="unified-guarantee" className="text-sm">
                  Garantir acertos
                </Label>
                <Input
                  id="unified-guarantee"
                  type="number"
                  min={1}
                  max={gameSize}
                  placeholder={String(Math.max(1, gameSize - 2))}
                  value={guaranteeInput}
                  onChange={(e) =>
                    setGuaranteeInput(e.target.value === "" ? "" : e.target.valueAsNumber)
                  }
                  className="bg-input border-border mt-1"
                  data-testid="unified-guarantee-input"
                />
              </div>
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Nesta modalidade não há fechamento de grupo — os jogos saem do
          grupo da análise, diversificados e otimizados.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="unified-games-count" className="text-sm">
            {guaranteeOn && wheelApplicable ? "Máx. de jogos" : "Qtd. de jogos"}
          </Label>
          <Input
            id="unified-games-count"
            type="number"
            min={1}
            max={guaranteeOn && wheelApplicable ? 100 : 20}
            placeholder={guaranteeOn && wheelApplicable ? "30" : "5"}
            value={gamesInput}
            onChange={(e) =>
              setGamesInput(e.target.value === "" ? "" : e.target.valueAsNumber)
            }
            className="bg-input border-border mt-1"
            data-testid="unified-games-input"
          />
        </div>
        {checkMode !== "alternative" && (
          <div>
            <Label htmlFor="unified-price" className="text-sm">
              Valor por jogo (R$)
            </Label>
            <Input
              id="unified-price"
              type="number"
              min={0}
              step="0.01"
              value={Number.isNaN(pricePerGame) ? "" : pricePerGame}
              onChange={(e) => setPricePerGame(e.target.valueAsNumber)}
              className="bg-input border-border mt-1"
              data-testid="unified-price-input"
            />
          </div>
        )}
      </div>

      <Button
        type="button"
        onClick={generate}
        disabled={generating || analysisQuery.isLoading}
        data-testid="unified-generate-button"
        className="w-full border text-white bg-primary/20 hover:bg-primary/30 border-primary/50"
      >
        {generating ? (
          <>
            <Loader2 className="h-5 w-5 mr-2 animate-spin" /> GERANDO JOGOS…
          </>
        ) : (
          <>
            <Sparkles className="h-5 w-5 mr-2" /> GERAR JOGOS
          </>
        )}
      </Button>

      {result && (
        <div
          className="rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm space-y-2"
          data-testid="unified-result"
        >
          <p className="font-semibold text-foreground">
            {result.games.length} jogos de {gameSize} dezenas · custo total{" "}
            {formatBRL(result.games.length * unitPrice)} (
            {formatBRL(unitPrice)} por jogo)
          </p>
          <p className="text-muted-foreground">{result.summary}</p>
          {result.wheel && (
            <p className="text-foreground">
              {wheelGuaranteeText(lotteryId, result.wheel)}
            </p>
          )}
          {conditionProbability != null && conditionProbability > 0 && result.wheel && (
            <p className="text-foreground">
              Chance de a condição acontecer ({result.wheel.conditionHits} ou
              mais sorteadas no grupo de {result.wheel.pool.length}):{" "}
              <span className="font-semibold">{formatOneIn(conditionProbability)}</span>.
              É essa chance — e não a cobertura — que decide se a garantia
              entra em cena.
            </p>
          )}
          {maxPrize && maxPrize.probability > 0 && (
            <p className="text-foreground" data-testid="unified-max-prize">
              Prêmio máximo: o conjunto cobre{" "}
              <span className="font-semibold">
                {maxPrize.coveredCombinations.toLocaleString("pt-BR")} de{" "}
                {maxPrize.totalCombinations.toLocaleString("pt-BR")} combinações
              </span>{" "}
              — chance real de cravar a faixa máxima:{" "}
              <span className="font-semibold">{formatOneIn(maxPrize.probability)}</span>
              {maxPrize.exact ? " (cálculo exato)" : " (aproximação)"}. Cada
              jogo tem a mesma chance de qualquer combinação; o conjunto só
              soma combinações cobertas.
            </p>
          )}
          {expectedReturn != null && (
            <p className="text-foreground">
              Retorno esperado na alternativa:{" "}
              <span className="font-semibold">
                {formatBRL(expectedReturn * result.games.length)}
              </span>{" "}
              para um custo de {formatBRL(result.games.length * unitPrice)} —
              em média, no longo prazo, retorna menos do que custa. É o
              número honesto para decidir quanto jogar.
            </p>
          )}
          {checkMode === "official" && (
            <p className="text-xs text-muted-foreground">
              Na oficial o retorno esperado depende do rateio do concurso,
              que varia — por isso não mostramos um número inventado.
            </p>
          )}
        </div>
      )}
        </div>
      </details>
    </div>
  );
}
