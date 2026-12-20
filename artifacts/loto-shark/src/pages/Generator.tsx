import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useLotteryTypes, useTrevoFrequencies } from "@/hooks/useLotteryData";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import {
  Dice6,
  Sparkles,
  Zap,
  Flame,
  Snowflake,
  Sun,
  Brain,
  Copy,
  Share,
  RefreshCw,
  Target,
  Settings,
  CheckCircle2,
  Trash2,
  Info,
  TrendingUp,
  BookOpen,
  Award,
  RotateCcw,
  BarChart3,
} from "lucide-react";
import type { LotteryType } from "@/types/lottery";
import {
  salvarJogos,
  carregarPesos,
  ajustarPesos,
  registrarResultadoOficial,
  analisarPerformance,
  estatisticasGerais,
  resetarMemoria,
  type SharkPesos,
} from "@/core/sharkMemory";
import { gerarRelatorio, getEmojiEstrategia, type Relatorio } from "@/core/sharkAnalytics";
import { salvarJogosGerados, toSavedGame } from "@/core/sharkSavedGames";
import BettingPlatformIntegration from "@/components/BettingPlatformIntegration";
import ObjectiveSelector from "@/components/ObjectiveSelector";
import SpecialChoiceSelector from "@/components/SpecialChoiceSelector";
import TrevoSelector from "@/components/TrevoSelector";
import CheckModeSelector from "@/components/CheckModeSelector";
import CopyGamesButton from "@/components/CopyGamesButton";
import { hasSpecialChoice } from "@/lib/specialChoice";

import {
  ALL_LOTTERY_RULES as LOTTERY_RULES,
  getAlternativeTable,
  getLotteryRule,
  objectiveProbability,
  formatOneIn,
  recommendedRange,
  type CheckMode,
  type GameObjective,
} from "@workspace/lottery-engine";

/** Percentual exato em pt-BR, com casas suficientes p/ chances muito pequenas. */
function formatProbabilityPercent(probability: number): string {
  const percent = probability * 100;
  if (percent >= 0.01) {
    return `${new Intl.NumberFormat("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(percent)}%`;
  }
  return `${new Intl.NumberFormat("pt-BR", {
    maximumSignificantDigits: 2,
  }).format(percent)}%`;
}

// Campo numérico vazio vira NaN com valueAsNumber — trata como "não preenchido"
// para a mensagem de erro ser a nossa ("Informe a quantidade..."), não a do zod.
const optionalCount = (min: number, max: number) =>
  z.preprocess(
    (v) => (typeof v === "number" && Number.isNaN(v) ? undefined : v),
    z.number().int().min(min).max(max).optional(),
  );

const generateGameSchema = z.object({
  lotteryId: z.string().min(1, "Selecione uma modalidade"),
  numbersCount: optionalCount(1, 100),
  gamesCount: optionalCount(1, 20),
  strategy: z.enum(['hot', 'cold', 'mixed', 'ai', 'shark', 'manual']),
}).superRefine((data, ctx) => {
  if (data.strategy !== 'manual') {
    if (!data.numbersCount || data.numbersCount < 1) {
      ctx.addIssue({ code: 'custom', message: 'Informe a quantidade de dezenas', path: ['numbersCount'] });
    } else if (data.lotteryId) {
      // Qualquer quantidade acima do padrão, até o total da modalidade
      // (ex.: Lotofácil de 15 a 25 dezenas).
      const rule = LOTTERY_RULES.find((l) => l.id === data.lotteryId);
      if (rule && data.numbersCount < rule.minNumbers) {
        ctx.addIssue({ code: 'custom', message: `Mínimo de ${rule.minNumbers} dezenas para ${rule.displayName}`, path: ['numbersCount'] });
      }
      if (rule && data.numbersCount > rule.totalNumbers) {
        ctx.addIssue({ code: 'custom', message: `Máximo de ${rule.totalNumbers} dezenas para ${rule.displayName}`, path: ['numbersCount'] });
      }
      if (rule?.id === "maismilionaria" && data.numbersCount > rule.maxNumbers) {
        ctx.addIssue({ code: 'custom', message: "Máximo de 12 dezenas na +Milionária", path: ['numbersCount'] });
      }
    }
    if (!data.gamesCount  || data.gamesCount  < 1) ctx.addIssue({ code: 'custom', message: 'Informe a quantidade de jogos',   path: ['gamesCount']  });
  }
});

type GenerateGameForm = z.infer<typeof generateGameSchema>;

interface GeneratedPortfolio {
  gamesAnalyzed: number;
  uniqueNumbers: number;
  coveragePercent: number;
  numberUsage: Array<{ number: number; games: number }>;
  meanOverlap: number;
  maxOverlap: number;
  expectedMeanOverlap: number;
  duplicatePairs: number;
  note: string;
}

interface GeneratedGame {
  numbers: number[];
  strategy: string;
  confidence?: number;
  reasoning?: string;
  sharkScore?: number;
  sharkOrigem?: string;
  sharkContexto?: {
    hot: number[];
    warm: number[];
    cold: number[];
    totalCandidatos: number;
    totalValidados: number;
    portfolio?: GeneratedPortfolio;
  };
  portfolio?: GeneratedPortfolio;
  rawGame?: any;
}

export default function Generator() {
  const [location, setLocation] = useLocation();
  const [generatedGames, setGeneratedGames] = useState<GeneratedGame[]>([]);
  const [wheelStrength, setWheelStrength] = useState(2);
  const [wheelMaxGames, setWheelMaxGames] = useState(100);
  const [wheelTicketCost, setWheelTicketCost] = useState(1);
  const [wheelBudget, setWheelBudget] = useState(100);
  const [wheelResult, setWheelResult] = useState<any>(null);
  const [wheelLoading, setWheelLoading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [sharkRawGames, setSharkRawGames] = useState<any[]>([]);
  const [sharkPesos, setSharkPesos] = useState<SharkPesos>({ frequencia: 0.5, atraso: 0.3, repeticao: 0.2 });
  const [sharkStats, setSharkStats] = useState<ReturnType<typeof estatisticasGerais> | null>(null);
  const [showMemoriaPanel, setShowMemoriaPanel] = useState(false);
  const [resultInput, setResultInput] = useState("");
  const [showRegistrar, setShowRegistrar] = useState(false);
  const [relatorio, setRelatorio] = useState<Relatorio>({});
  // Objetivo do jogo: faixas (padrão) ou cravar. Trocar o objetivo nunca
  // preenche nem altera os campos de dezenas/jogos (regra do Alex).
  const [objective, setObjective] = useState<GameObjective>("faixas");
  // Escolha especial (etapa 2): time do coração (Timemania) / mês da
  // sorte (Dia de Sorte). Vale para todos os jogos gerados na chamada e
  // fica guardada neles para a conferência somar a faixa de time/mês.
  const [specialChoice, setSpecialChoice] = useState("");
  const [selectedTrevos, setSelectedTrevos] = useState<number[]>([]);
  // Modo de conferência: oficial (Caixa, padrão) ou alternativa (tabela
  // fixa publicada pela plataforma) + valor do bilhete na alternativa.
  const [checkMode, setCheckMode] = useState<CheckMode>("official");
  const [ticketValue, setTicketValue] = useState(1);
  const { toast } = useToast();
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();

  useEffect(() => {
    const pesos = ajustarPesos();
    setSharkPesos(pesos);
    setSharkStats(estatisticasGerais());
    setRelatorio(gerarRelatorio());
  }, []);

  const clearGeneratedGames = () => {
    setGeneratedGames([]);
    setSharkRawGames([]);
    toast({ title: "Jogos Limpos!", description: "Todos os jogos foram removidos." });
  };

  // Parse URL parameters
  const urlParams = new URLSearchParams(location.split('?')[1] || '');
  const preselectedLottery = urlParams.get('lottery');
  const preselectedNumber = urlParams.get('number');

  // Estado para selectedLotteryId - inicializa com valor da URL se disponível
  const [selectedLotteryId, setSelectedLotteryId] = useState<string>(preselectedLottery || '');

  // Data queries
  const { data: lotteryTypes, isLoading: lotteriesLoading } = useLotteryTypes();
  const { data: trevoFrequencyData } = useTrevoFrequencies(selectedLotteryId);
  const { data: frequenciesRaw } = useQuery({
    queryKey: ["/api/lotteries", selectedLotteryId, "frequency"],
    enabled: !!selectedLotteryId,
    select: (data: any) => {
      const arr = Array.isArray(data) ? data : (data?.frequencies ?? []);
      const meta = Array.isArray(data) ? {} : (data?.meta ?? {});
      return { frequencies: arr, meta };
    },
    staleTime: 60 * 1000,
    refetchInterval: 60 * 1000,
    refetchOnWindowFocus: true,
  });
  const frequencies = frequenciesRaw?.frequencies ?? [];
  const frequencyMeta = frequenciesRaw?.meta ?? {};

  // Form setup
  const form = useForm<GenerateGameForm>({
    resolver: zodResolver(generateGameSchema),
    defaultValues: {
      lotteryId: preselectedLottery || '',
      numbersCount: undefined,
      gamesCount: undefined,
      strategy: 'shark' as const,
    },
  });

  // Atualiza o estado local selectedLotteryId sempre que o valor do formulário mudar
  useEffect(() => {
    const subscription = form.watch((value) => {
      if (value.lotteryId !== undefined && value.lotteryId !== selectedLotteryId) {
        setSelectedLotteryId(value.lotteryId);
      }
    });
    return () => subscription.unsubscribe();
  }, [selectedLotteryId]);


  const selectedLottery = lotteryTypes?.find(l => l.id === selectedLotteryId);

  // Objetivo × probabilidade exata (motor compartilhado). O campo de dezenas
  // começa em branco e nunca é preenchido sozinho: sem valor digitado, a
  // probabilidade exibida é só uma referência rotulada com o início da faixa
  // recomendada — nunca fingimos que ela é do campo vazio.
  const engineRule = selectedLotteryId ? getLotteryRule(selectedLotteryId) : undefined;
  const watchedNumbersCount = form.watch('numbersCount');
  const numbersCountFilled =
    typeof watchedNumbersCount === 'number' && !Number.isNaN(watchedNumbersCount);
  const numbersCountValid =
    !!engineRule &&
    numbersCountFilled &&
    Number.isInteger(watchedNumbersCount) &&
    watchedNumbersCount >= engineRule.minNumbers &&
    watchedNumbersCount <= engineRule.totalNumbers;
  const recommended = engineRule ? recommendedRange(engineRule, objective) : null;
  const probabilityChosen = numbersCountValid
    ? (watchedNumbersCount as number)
    : !numbersCountFilled && recommended
      ? recommended.min
      : null;
  const probabilityResult =
    engineRule && probabilityChosen !== null
      ? objectiveProbability(engineRule, objective, probabilityChosen, selectedTrevos.length)
      : null;
  const probabilityText =
    engineRule && probabilityChosen !== null && probabilityResult?.probability != null
      ? objective === 'cravar'
        ? engineRule.id === "maismilionaria"
          ? `Chance de cobrir as 6 dezenas e os 2 trevos sorteados: ${formatOneIn(probabilityResult.probability)} (${formatProbabilityPercent(probabilityResult.probability)})`
          : `Chance de as ${engineRule.drawCount} sorteadas estarem dentro das suas ${probabilityChosen}: ${formatOneIn(probabilityResult.probability)} (${formatProbabilityPercent(probabilityResult.probability)})`
        : engineRule.id === "maismilionaria"
          ? `Chance conjunta de atingir uma das 10 faixas (dezenas + trevos): ${formatOneIn(probabilityResult.probability)} (${formatProbabilityPercent(probabilityResult.probability)})`
          : `Chance de acertar pelo menos ${engineRule.minHits} dezenas: ${formatOneIn(probabilityResult.probability)} (${formatProbabilityPercent(probabilityResult.probability)})`
      : null;

  // Os campos de dezenas e jogos começam sempre em branco e continuam em
  // branco ao trocar de modalidade — nada é preenchido sozinho. Quem digita
  // a quantidade é o usuário; o placeholder mostra o mínimo da modalidade.
  useEffect(() => {
    if (selectedLottery) {
      form.setValue('numbersCount', undefined);
    }
  }, [selectedLottery?.id]);

  // Generate games mutation
  const generateGamesMutation = useMutation({
    mutationFn: async (data: GenerateGameForm) => {
      const payload: any = { ...data, objective };
      if (hasSpecialChoice(data.lotteryId) && specialChoice) {
        payload.specialChoice = specialChoice;
      }
      if (data.lotteryId === "maismilionaria") {
        if (selectedTrevos.length < 2 || selectedTrevos.length > 6) {
          throw new Error("Selecione de 2 a 6 trevos para a +Milionária.");
        }
        payload.specialChoice = JSON.stringify({ trevos: selectedTrevos });
      }
      if (checkMode === "alternative" && getAlternativeTable(data.lotteryId)) {
        payload.checkMode = "alternative";
        payload.ticketValue =
          Number.isFinite(ticketValue) && ticketValue >= 1 ? ticketValue : 1;
      }
      if (data.strategy === 'shark') {
        payload.pesos = carregarPesos();
      }
      const response = await apiRequest('POST', '/api/games/generate', payload);
      return response.json();
    },
    onSuccess: (data) => {
      const isShark = data[0]?.strategy === 'shark';
      setGeneratedGames(data.map((game: any) => ({
        numbers: game.selectedNumbers,
        strategy: game.strategy || 'mixed',
        confidence: game.confidence,
        reasoning: game.reasoning,
        sharkScore: game.sharkScore,
        sharkOrigem: game.sharkOrigem,
        sharkContexto: game.sharkContexto,
        portfolio: game.portfolio ?? game.sharkContexto?.portfolio,
        rawGame: game,
      })));
      if (isShark) {
        setSharkRawGames(data);
        setShowRegistrar(false);
        setResultInput("");
        // Salva na memória
        salvarJogos(
          data.map((g: any) => ({ jogo: g.selectedNumbers, score: g.sharkScore || 0, origem: g.sharkOrigem || 'master' })),
          data[0]?.lotteryId || form.getValues('lotteryId'),
        );
        setSharkStats(estatisticasGerais());
      } else {
        setSharkRawGames([]);
      }
      queryClient.invalidateQueries({ queryKey: ["/api/games"] });
      queryClient.invalidateQueries({ queryKey: ["/api/users/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/user/games"] });
      toast({
        title: "Jogos Gerados!",
        description: `${data.length} jogo(s) gerado(s) e salvos com sucesso.`,
      });
    },
    onError: (error) => {
      // Sessão expirada/ausente: o servidor responde 401 — avisar e levar
      // ao login em vez de mostrar um erro genérico que parece backend fora.
      const msg = error instanceof Error ? error.message : "";
      if (msg.startsWith("401")) {
        toast({
          title: "Faça login para gerar jogos",
          description: "Sua sessão não está ativa. Entre na sua conta e tente de novo.",
          variant: "destructive",
        });
        setLocation('/login');
        return;
      }
      toast({
        title: "Erro ao Gerar Jogos",
        description: "Não foi possível gerar os jogos. Tente novamente.",
        variant: "destructive",
      });
    },
  });

  const generateFullWheel = async () => {
    if (!isAuthenticated) {
      toast({ title: "Faça login", description: "Entre na sua conta para gerar e salvar combinações.", variant: "destructive" });
      setLocation("/login");
      return;
    }
    const poolNumbers = [...new Set(generatedGames.flatMap((game) => game.numbers))].sort((a, b) => a - b);
    const gameSize = generatedGames[0]?.numbers.length ?? engineRule?.minNumbers ?? 0;
    if (!selectedLotteryId || poolNumbers.length < gameSize || gameSize < 1) {
      toast({ title: "Pool insuficiente", description: "Gere jogos primeiro para formar o pool de dezenas.", variant: "destructive" });
      return;
    }
    setWheelLoading(true);
    setWheelResult(null);
    try {
      const response = await apiRequest("POST", "/api/games/desdobramento/full-wheel", {
        lotteryId: selectedLotteryId,
        poolNumbers,
        gameSize,
        coverageStrength: wheelStrength,
        maxGames: wheelMaxGames,
        ticketCost: wheelTicketCost,
        budget: wheelBudget,
      });
      const payload = await response.json();
      setWheelResult(payload);
      if (!response.ok) {
        throw new Error(payload.reason || payload.message || "Não foi possível gerar o fechamento completo.");
      }
      toast({ title: "Fechamento completo gerado", description: `${payload.generatedGames} jogos • custo ${Number(payload.projectedCost).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}` });
    } catch (error) {
      toast({ title: "Desdobramento não gerado", description: error instanceof Error ? error.message : "Verifique o limite e o orçamento.", variant: "destructive" });
    } finally {
      setWheelLoading(false);
    }
  };

  const onSubmit = async (data: GenerateGameForm) => {
    // Modo manual
    if (data.strategy === 'manual') {
      if (selectedNumbers.length === 0) {
        toast({ title: "Selecione números", description: "Selecione pelo menos 1 número.", variant: "destructive" });
        return;
      }
      if (data.lotteryId === "maismilionaria" && (selectedNumbers.length < 6 || selectedNumbers.length > 12)) {
        toast({ title: "Quantidade inválida", description: "A +Milionária exige de 6 a 12 dezenas na primeira matriz.", variant: "destructive" });
        return;
      }
      if (data.lotteryId === "maismilionaria" && (selectedTrevos.length < 2 || selectedTrevos.length > 6)) {
        toast({ title: "Selecione os trevos", description: "A +Milionária exige de 2 a 6 trevos diferentes entre 1 e 6.", variant: "destructive" });
        return;
      }
      setGeneratedGames([{
        numbers: selectedNumbers,
        strategy: 'manual',
        rawGame: data.lotteryId === "maismilionaria" ? { specialChoice: JSON.stringify({ trevos: selectedTrevos }) } : undefined,
      }]);
      toast({ title: "Jogo criado!", description: "Seus números foram selecionados com sucesso." });
      return;
    }

    // Gerar jogos exige login (os jogos ficam salvos na conta do usuário).
    if (!isAuthenticated) {
      toast({
        title: "Faça login para gerar jogos",
        description: "Entre na sua conta para gerar e salvar seus jogos.",
        variant: "destructive",
      });
      setLocation('/login');
      return;
    }

    // Modo automático: gerar jogos com IA
    setIsGenerating(true);
    try {
      await generateGamesMutation.mutateAsync(data);
    } finally {
      setIsGenerating(false);
    }
  };

  const getNumberFrequency = (number: number) => {
    return (frequencies as any[]).find((f: any) => f.number === number);
  };

  const toggleNumber = (number: number) => {
    if (!selectedLottery) return;

    if (selectedNumbers.includes(number)) {
      setSelectedNumbers(selectedNumbers.filter(n => n !== number));
    } else {
      setSelectedNumbers([...selectedNumbers, number].sort((a, b) => a - b));
    }
  };

  const clearSelection = () => {
    setSelectedNumbers([]);
  };

  // Limpar seleção ao trocar de modalidade
  useEffect(() => {
    setSelectedNumbers([]);
    setSpecialChoice("");
    setSelectedTrevos([]);
  }, [selectedLotteryId]);

  const getStrategyInfo = (strategy: string) => {
    const strategies = {
      hot: {
        icon: <Flame className="h-4 w-4 text-destructive" />,
        emoji: '🔥',
        name: 'Números Quentes',
        description: 'Frequência recente como critério descritivo de construção; não prevê sorteios',
        color: 'text-destructive',
      },
      cold: {
        icon: <Snowflake className="h-4 w-4 text-primary" />,
        emoji: '❄️',
        name: 'Números Frios',
        description: 'Atraso histórico como critério descritivo de construção; não prevê sorteios',
        color: 'text-primary',
      },
      mixed: {
        icon: <Sun className="h-4 w-4 text-amber-500" />,
        emoji: '♨️',
        name: 'Estratégia Mista',
        description: 'Combina critérios descritivos do histórico, sem vantagem preditiva',
        color: 'text-amber-500',
      },
      ai: {
        icon: <Brain className="h-4 w-4 text-secondary" />,
        emoji: '🤖',
        name: 'IA Avançada',
        description: 'Organiza a construção com critérios estatísticos; não prevê resultados',
        color: 'text-secondary',
      },
      shark: {
        icon: <Brain className="h-4 w-4 text-primary" />,
        emoji: '',
        name: 'Análise com IA',
        description: 'Motor de construção e diversificação; não identifica padrões capazes de prever sorteios',
        color: 'text-primary',
      },
      manual: {
        icon: <Target className="h-4 w-4 text-accent" />,
        emoji: '🎯',
        name: 'Escolha Manual',
        description: 'Selecione seus próprios números',
        color: 'text-accent',
      },
    };
    return strategies[strategy as keyof typeof strategies] || strategies.mixed;
  };

  const getNumberStyle = (number: number, strategy: string) => {
    const baseStyle = "w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold";
    const colorStyle = "text-white"; // White numbers as requested

    if (strategy === 'hot') {
      return `${baseStyle} ${colorStyle} bg-red-500`;
    } else if (strategy === 'cold') {
      return `${baseStyle} ${colorStyle} bg-blue-500`;
    } else if (strategy === 'mixed') {
      const mod = number % 3;
      if (mod === 0) return `${baseStyle} ${colorStyle} bg-orange-500`; // Warm
      if (mod === 1) return `${baseStyle} ${colorStyle} bg-red-500`; // Hot
      return `${baseStyle} ${colorStyle} bg-blue-500`; // Cold
    } else if (strategy === 'ai') {
      return `${baseStyle} ${colorStyle} bg-purple-500`;
    } else if (strategy === 'shark') {
      return `${baseStyle} ${colorStyle} bg-yellow-500`;
    }
    return `${baseStyle} ${colorStyle} bg-gray-500`; // Default neutral color
  };


  return (
    <div className="min-h-screen bg-background text-foreground">

      <main className="container mx-auto px-4 py-4">
        <div className="text-center mb-4">
          <div>
            <h2 className="section-title font-bold neon-text text-primary mb-1" data-testid="generator-title">
              Gerador Inteligente 🔮
            </h2>
            <p className="text-sm text-muted-foreground">
              Gere jogos com estratégias baseadas em IA e análise estatística
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4">
          {/* Generator Form */}
          <Card className="sk-card">
            <CardHeader>
              <CardTitle className="text-primary flex items-center">
                <Settings className="h-5 w-5 mr-2" />
                Configurações do Jogo
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4">
              <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
                {/* Lottery Selection */}
                <div>
                  <Label className="flex items-center text-sm font-medium text-foreground mb-2">
                    <Target className="h-4 w-4 mr-2 text-primary" />
                    Modalidade
                  </Label>
                  <Select
                    value={form.watch('lotteryId')}
                    onValueChange={(value) => {
                      form.setValue('lotteryId', value);
                      // O useEffect acima irá capturar essa mudança e atualizar setSelectedLotteryId
                    }}
                    disabled={lotteriesLoading}
                  >
                    <SelectTrigger className="w-full">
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
                  {form.formState.errors.lotteryId && (
                    <p className="text-destructive text-sm mt-1">{form.formState.errors.lotteryId.message}</p>
                  )}
                </div>

                {/* Time do coração / mês da sorte (Timemania/Dia de Sorte) */}
                <SpecialChoiceSelector
                  lotteryId={selectedLotteryId}
                  value={specialChoice}
                  onChange={setSpecialChoice}
                />
                {selectedLotteryId === "maismilionaria" && (
                  <TrevoSelector value={selectedTrevos} onChange={setSelectedTrevos} frequencies={trevoFrequencyData?.frequencies ?? []} drawsAnalyzed={trevoFrequencyData?.drawsAnalyzed ?? 0} numbersCount={numbersCountFilled ? watchedNumbersCount : selectedNumbers.length} />
                )}

                {/* Conferência oficial × alternativa + cotação publicada */}
                <CheckModeSelector
                  lotteryId={selectedLotteryId}
                  numbersCount={numbersCountFilled ? watchedNumbersCount : null}
                  value={checkMode}
                  onChange={setCheckMode}
                  ticketValue={ticketValue}
                  onTicketValueChange={setTicketValue}
                />


                {/* Objetivo — hidden for manual mode */}
                {form.watch('strategy') !== 'manual' && (
                  <div>
                    <Label className="flex items-center text-sm font-medium text-foreground mb-2">
                      <Target className="h-4 w-4 mr-2 text-primary" />
                      Objetivo
                    </Label>
                    <ObjectiveSelector value={objective} onChange={setObjective} />
                    <p className="text-xs text-muted-foreground mt-2">
                      O objetivo muda a construção do jogo, não a probabilidade
                      de cada combinação — todas têm a mesma chance de serem
                      sorteadas.
                    </p>
                    {engineRule && recommended ? (
                      <div className="mt-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
                        <p className="text-foreground">
                          Recomendado:{" "}
                          {recommended.min === recommended.max
                            ? `${recommended.min} dezenas`
                            : `${recommended.min}–${recommended.max} dezenas`}{" "}
                          <span className="text-muted-foreground">
                            para {engineRule.displayName} no objetivo{" "}
                            {objective === 'cravar' ? 'Cravar' : 'Faixas'}.
                          </span>
                        </p>
                        {probabilityText ? (
                          <p className="mt-1 text-foreground">
                            {!numbersCountValid && (
                              <span className="text-muted-foreground">
                                Referência com {probabilityChosen} dezenas
                                (preencha o campo abaixo para ver a do seu
                                jogo):{" "}
                              </span>
                            )}
                            <span className="font-semibold">{probabilityText}</span>
                          </p>
                        ) : probabilityResult?.note ? (
                          <p className="mt-1 text-muted-foreground">
                            {!numbersCountValid &&
                              `Referência com ${probabilityChosen} dezenas: `}
                            {probabilityResult.note}
                          </p>
                        ) : numbersCountFilled && !numbersCountValid ? (
                          <p className="mt-1 text-muted-foreground">
                            Informe entre {engineRule.minNumbers} e{" "}
                            {engineRule.totalNumbers} dezenas para ver a
                            probabilidade exata.
                          </p>
                        ) : null}
                        {probabilityText && probabilityResult?.note && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {probabilityResult.note}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground mt-2">
                        Selecione uma modalidade para ver a faixa recomendada
                        e a probabilidade exata do objetivo.
                      </p>
                    )}
                  </div>
                )}

                {/* Numbers Count — hidden for manual mode */}
                {form.watch('strategy') !== 'manual' && (
                  <div className="grid grid-cols-1 gap-4">
                    <div>
                      <Label className="flex items-center text-sm font-medium text-foreground mb-2">
                        <Dice6 className="h-4 w-4 mr-2 text-accent" />
                        Quantidade de dezenas
                        {selectedLottery && (
                          <span className="ml-2 text-xs text-muted-foreground font-normal">
                            (mín. {selectedLottery.minNumbers} — máx. {selectedLottery.id === "maismilionaria" ? selectedLottery.maxNumbers : selectedLottery.totalNumbers})
                          </span>
                        )}
                      </Label>
                      <Input
                        type="number"
                        placeholder={selectedLottery ? `Mín. ${selectedLottery.minNumbers}` : "Dezenas"}
                        min={selectedLottery?.minNumbers ?? 1}
                        max={selectedLottery?.id === "maismilionaria" ? selectedLottery.maxNumbers : selectedLottery?.totalNumbers ?? 60}
                        {...form.register('numbersCount', { valueAsNumber: true })}
                        className="bg-input border-border"
                        data-testid="numbers-count-input"
                      />
                      {form.formState.errors.numbersCount && (
                        <p className="text-destructive text-xs mt-1">{form.formState.errors.numbersCount.message}</p>
                      )}
                    </div>

                    <div>
                      <Label className="flex items-center text-sm font-medium text-foreground mb-2">
                        <Copy className="h-4 w-4 mr-2 text-secondary" />
                        Quantidade de jogos
                        <span className="ml-2 text-xs text-muted-foreground font-normal">(máx. 20)</span>
                      </Label>
                      <Input
                        type="number"
                        placeholder="Ex: 5"
                        min={1}
                        max={20}
                        {...form.register('gamesCount', { valueAsNumber: true })}
                        className="bg-input border-border"
                        data-testid="games-count-input"
                      />
                      {form.formState.errors.gamesCount && (
                        <p className="text-destructive text-xs mt-1">{form.formState.errors.gamesCount.message}</p>
                      )}
                    </div>
                  </div>
                )}

                {/* Strategy — single fixed option */}
                <Card className="sk-card border-primary/50 shadow-lg shadow-primary/20">
                  <CardContent className="p-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-3">
                        <div className="p-2 rounded-full bg-primary/30">
                          <Brain className="h-4 w-4 text-primary" />
                        </div>
                        <div>
                          <h4 className="font-semibold text-primary">Análise com IA</h4>
                          <p className="text-sm text-muted-foreground mt-1">
                            Motor autônomo: simula milhares de combinações e seleciona as melhores com aprendizado contínuo
                          </p>
                        </div>
                      </div>
                      <div className="w-4 h-4 rounded-full bg-primary flex items-center justify-center shrink-0 ml-3">
                        <div className="w-2 h-2 rounded-full bg-white" />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Manual Number Selection */}
                {form.watch('strategy') === 'manual' && selectedLottery && (
                  <Card className="sk-card">
                    <CardContent className="p-3">
                      <div className="flex items-center justify-between mb-3">
                        <h5 className="font-medium text-accent flex items-center">
                          <Target className="h-4 w-4 mr-2" />
                          Cartela - {selectedLottery.displayName}
                        </h5>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="text-xs">
                            {selectedNumbers.length} números
                          </Badge>
                          {selectedNumbers.length > 0 && (
                            <CheckCircle2 className="h-4 w-4 text-green-500" />
                          )}
                        </div>
                      </div>

                      {/* Grid de números - Cartela estilo mapa de calor */}
                      <div className="glass-card rounded-xl p-3 mb-3 shadow-lg">
                        <div
                          className="number-grid"
                          style={{
                            display: 'grid',
                            gridTemplateColumns: `repeat(${selectedLottery.totalNumbers <= 25 ? 5 : selectedLottery.totalNumbers <= 35 ? 7 : 10}, minmax(0, 1fr))`,
                            gap: '6px',
                          }}
                        >
                          {Array.from({ length: selectedLottery.totalNumbers }, (_, i) => {
                            const startNum = ['lotomania', 'supersete'].includes(selectedLottery.id) ? 0 : 1;
                            const number = i + startNum;
                            const isSelected = selectedNumbers.includes(number);
                            const freq = getNumberFrequency(number);
                            const temp = freq?.temperature || 'cold';

                            return (
                              <button
                                key={number}
                                type="button"
                                onClick={() => toggleNumber(number)}
                                className={`
                                  relative aspect-square rounded-full p-0 overflow-hidden
                                  transition-all duration-200
                                  ${isSelected
                                    ? temp === 'hot'
                                      ? 'ring-2 ring-red-400 shadow-lg shadow-red-500/60 scale-110 z-10'
                                      : temp === 'warm'
                                      ? 'ring-2 ring-yellow-400 shadow-lg shadow-yellow-500/60 scale-110 z-10'
                                      : 'ring-2 ring-blue-400 shadow-lg shadow-blue-500/60 scale-110 z-10'
                                    : 'ring-1 ring-white/20 hover:ring-white/50 hover:scale-105'
                                  }
                                `}
                              >
                                <img
                                  src={`/dezenas/dezena_${number.toString().padStart(2, '0')}.svg`}
                                  alt={number.toString().padStart(2, '0')}
                                  className="w-full h-full block"
                                  draggable={false}
                                />
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Números selecionados */}
                      {selectedNumbers.length > 0 && (
                        <div className="space-y-2 border-t border-primary/30 pt-2 mt-2">
                          <div className="bg-gradient-to-r from-black/50 to-black/30 rounded-xl p-2.5 border border-primary/20">
                            <div className="flex items-center justify-between mb-2">
                              <p className="text-xs font-semibold text-primary flex items-center gap-1.5">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Seus números selecionados:
                              </p>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={clearSelection}
                                className="h-11 text-xs text-muted-foreground hover:text-destructive px-2"
                              >
                                <Trash2 className="h-3 w-3 mr-1" />
                                Limpar
                              </Button>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {selectedNumbers.map((num) => {
                                const freq = getNumberFrequency(num);
                                const temp = freq?.temperature || 'cold';
                                return (
                                  <img
                                    key={num}
                                    src={`/dezenas/dezena_${num.toString().padStart(2, '0')}.svg`}
                                    alt={num.toString().padStart(2, '0')}
                                    draggable={false}
                                    className={`w-9 h-9 transition-all duration-200 ${
                                      temp === 'hot' ? '[filter:drop-shadow(0_0_3px_rgba(255,60,60,0.35))]' :
                                      temp === 'warm' ? '[filter:drop-shadow(0_0_3px_rgba(255,200,0,0.35))]' :
                                      '[filter:drop-shadow(0_0_3px_rgba(0,200,255,0.35))]'
                                    }`}
                                  />
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Legenda compacta */}
                      <div className="bg-white/[0.04] rounded-lg p-2 mt-2 border border-white/10">
                        <div className="flex justify-center gap-4 text-xs">
                          <div className="flex items-center gap-1.5">
                            <div className="w-3 h-3 rounded bg-red-500 shadow-sm shadow-red-500/50"></div>
                            <span className="font-medium">🔥 Quentes</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <div className="w-3 h-3 rounded bg-yellow-500 shadow-sm shadow-yellow-500/50"></div>
                            <span className="font-medium">♨️ Mornos</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <div className="w-3 h-3 rounded bg-blue-500 shadow-sm shadow-blue-500/50"></div>
                            <span className="font-medium">❄️ Frios</span>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}


                {/* Strategy Details */}
                {form.watch('strategy') && form.watch('strategy') !== 'manual' && (
                  <Card className="sk-card">
                    <CardContent className="p-3">
                      <h5 className="font-medium text-accent mb-2 flex items-center">
                        <Sparkles className="h-4 w-4 mr-2" />
                        Como Funciona: {getStrategyInfo(form.watch('strategy')).name}
                      </h5>
                      <div className="space-y-2">
                        {form.watch('strategy') === 'hot' && (
                          <div className="text-sm text-muted-foreground">
                            <div className="flex items-center mb-2">
                              <Flame className="h-4 w-4 mr-2 text-destructive" />
                              <span className="font-medium">Foco em números frequentes</span>
                            </div>
                            <ul className="space-y-1 ml-6">
                              <li>• Seleciona números que saíram mais vezes recentemente</li>
                              <li>• Frequência passada descreve o histórico e não prevê o próximo sorteio</li>
                              <li>• Não aumenta a probabilidade individual de uma combinação</li>
                            </ul>
                          </div>
                        )}
                        {form.watch('strategy') === 'cold' && (
                          <div className="text-sm text-muted-foreground">
                            <div className="flex items-center mb-2">
                              <Snowflake className="h-4 w-4 mr-2 text-primary" />
                              <span className="font-medium">Foco em números atrasados</span>
                            </div>
                            <ul className="space-y-1 ml-6">
                              <li>• Seleciona números que não saem há mais tempo</li>
                              <li>• Atrasos passados não tornam uma dezena mais provável no próximo sorteio</li>
                              <li>• Não existe compensação obrigatória em sorteios independentes</li>
                            </ul>
                          </div>
                        )}
                        {form.watch('strategy') === 'mixed' && (
                          <div className="text-sm text-muted-foreground">
                            <div className="flex items-center mb-2">
                              <Sun className="h-4 w-4 mr-2 text-amber-500" />
                              <span className="font-medium">Estratégia equilibrada</span>
                            </div>
                            <div className="grid grid-cols-1 gap-3 mb-3">
                              <div className="text-center p-2 bg-black/20 rounded">
                                <div className="font-bold text-destructive">40%</div>
                                <div className="text-xs">🔥 Quentes</div>
                              </div>
                              <div className="text-center p-2 bg-amber-500/10 rounded">
                                <div className="font-bold text-amber-500">30%</div>
                                <div className="text-xs">♨️ Mornos</div>
                              </div>
                              <div className="text-center p-2 bg-black/20 rounded">
                                <div className="font-bold text-primary">30%</div>
                                <div className="text-xs">❄️ Frios</div>
                              </div>
                            </div>
                            <p className="text-xs">Combina critérios de construção. A distribuição histórica não altera as probabilidades do sorteio.</p>
                          </div>
                        )}
                        {form.watch('strategy') === 'ai' && (
                          <div className="text-sm text-muted-foreground">
                            <div className="flex items-center mb-2">
                              <Brain className="h-4 w-4 mr-2 text-secondary" />
                              <span className="font-medium">Análise estatística multivariável</span>
                            </div>
                            <ul className="space-y-1 ml-6">
                              <li>• Frequência real dos últimos 30 sorteios da Caixa</li>
                              <li>• Pesos iguais: frequência recente + atraso acumulado</li>
                              <li>• Classifica dezenas em quentes, mornos e frias</li>
                              <li>• Valida paridade e sequências antes de incluir</li>
                            </ul>
                          </div>
                        )}
                        {form.watch('strategy') === 'shark' && (
                          <div className="text-sm text-muted-foreground">
                            <div className="flex items-center mb-2">
                              <Brain className="h-4 w-4 mr-2 text-primary" />
                              <span className="font-medium text-primary">Análise com IA</span>
                            </div>
                            <ul className="space-y-1 ml-6">
                              <li>• 🔬 Analisa os 30 últimos sorteios reais da Caixa</li>
                              <li>• 🏆 Gera e valida milhares de combinações</li>
                              <li>• 📊 Pontua cada jogo por frequência + atraso + repetição</li>
                              <li>• ✅ Valida paridade e sequências para cada modalidade</li>
                              <li>• 🧠 Registros anteriores não permitem prever resultados futuros</li>
                            </ul>
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Generate Button */}
                <Button
                  type="submit"
                  disabled={isGenerating || !selectedLotteryId}
                  className="w-full border text-white bg-primary/20 hover:bg-primary/30 border-primary/50"
                  data-testid="generate-games-button"
                >
                  {isGenerating ? (
                    <><RefreshCw className="h-5 w-5 mr-2 animate-spin" />GERANDO JOGOS...</>
                  ) : (
                    <><Brain className="h-5 w-5 mr-2" />GERAR JOGOS COM IA</>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Painel de Análise — exibido quando há jogos gerados */}
          {generatedGames.length > 0 && (() => {
            const ctx = (generatedGames[0] as any)?.rawGame?.sharkContexto || (generatedGames[0] as any)?.sharkContexto;
            if (!ctx) return null;
            return (
              <Card className="sk-card border-primary/30">
                <CardHeader className="pb-2">
                  <CardTitle className="text-primary text-sm flex items-center gap-2">
                    <BarChart3 className="h-4 w-4" />
                    Análise dos {ctx.sorteiosAnalisados || 30} Últimos Sorteios — {ctx.estrategia}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 p-4 pt-0">
                  <p className="text-xs text-muted-foreground rounded-md border border-white/10 bg-white/5 px-3 py-2">
                    Frequência, atraso e classificações quente/frio são indicadores descritivos do histórico; não têm efeito preditivo sobre o próximo sorteio.
                  </p>
                  {ctx.coverageMessage && (
                    <p className="text-xs text-amber-300 rounded-md border border-amber-400/20 bg-amber-400/5 px-3 py-2">
                      {ctx.coverageMessage}
                    </p>
                  )}
                  {ctx.guaranteeProof?.verified === true && (
                    <p className="text-xs text-emerald-300 rounded-md border border-emerald-400/20 bg-emerald-400/5 px-3 py-2">
                      Garantia condicional verificada ({ctx.coverageScope || "grupo selecionado"}): pelo menos {ctx.coverageMetrics?.guaranteedHits} acertos.
                    </p>
                  )}
                  {/* Dezenas Quentes */}
                  {ctx.hot?.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-red-400 mb-1.5 flex items-center gap-1">
                        <Flame className="h-3.5 w-3.5" /> Dezenas Quentes — alta freq. recente ({ctx.hot.length})
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {ctx.hot.map((n: number) => (
                          <img key={n} src={`/dezenas/dezena_${n.toString().padStart(2, '0')}.svg`} alt={n.toString().padStart(2,'0')} draggable={false} className="w-8 h-8 [filter:drop-shadow(0_0_3px_rgba(255,60,60,0.35))]" />
                        ))}
                      </div>
                    </div>
                  )}
                  {/* Dezenas Frias */}
                  {ctx.cold?.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-blue-400 mb-1.5 flex items-center gap-1">
                        <Snowflake className="h-3.5 w-3.5" /> Dezenas Frias — maior atraso ({ctx.cold.length})
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {ctx.cold.map((n: number) => (
                          <img key={n} src={`/dezenas/dezena_${n.toString().padStart(2, '0')}.svg`} alt={n.toString().padStart(2,'0')} draggable={false} className="w-8 h-8 [filter:drop-shadow(0_0_3px_rgba(0,200,255,0.35))]" />
                        ))}
                      </div>
                    </div>
                  )}
                  {/* Dezenas Mornos */}
                  {ctx.warm?.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-yellow-400 mb-1.5 flex items-center gap-1">
                        <Sun className="h-3.5 w-3.5" /> Dezenas Mornos ({ctx.warm.length})
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {ctx.warm.map((n: number) => (
                          <img key={n} src={`/dezenas/dezena_${n.toString().padStart(2, '0')}.svg`} alt={n.toString().padStart(2,'0')} draggable={false} className="w-8 h-8 [filter:drop-shadow(0_0_3px_rgba(255,200,0,0.35))]" />
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-3 text-xs text-muted-foreground pt-1 border-t border-white/10">
                    <span>📊 {ctx.sorteiosAnalisados || 30} sorteios analisados</span>
                    <span>✅ {ctx.totalValidados?.toLocaleString('pt-BR')} jogos validados</span>
                    {ctx.pesosUsados && (
                      <span>
                        🔥 freq {Math.round((ctx.pesosUsados.frequencia || 0) * 100)}%
                        · ❄️ atraso {Math.round((ctx.pesosUsados.atraso || 0) * 100)}%
                        · 🔄 rep {Math.round((ctx.pesosUsados.repeticao || 0) * 100)}%
                      </span>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })()}

          {/* Resumo de cobertura dos jogos gerados — métrica descritiva, não previsão. */}
          {generatedGames[0]?.portfolio && (
            <Card className="sk-card border-cyan-500/30">
              <CardHeader className="pb-2">
                <CardTitle className="text-cyan-400 text-sm flex items-center gap-2">
                  <BarChart3 className="h-4 w-4" />
                  Cobertura e diversidade da carteira
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 p-4 pt-0">
                {(() => {
                  const portfolio = generatedGames[0].portfolio!;
                  const total = engineRule?.totalNumbers ?? portfolio.numberUsage.length;
                  const used = [...portfolio.numberUsage]
                    .filter((entry) => entry.games > 0)
                    .sort((a, b) => b.games - a.games || a.number - b.number);
                  const unused = portfolio.numberUsage.filter((entry) => entry.games === 0);
                  return (
                    <>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Dezenas diferentes utilizadas</span>
                        <span className="font-semibold text-foreground">{portfolio.uniqueNumbers} / {total} ({portfolio.coveragePercent.toFixed(1).replace('.', ',')}%)</span>
                      </div>
                      <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                        <div className="h-full rounded-full bg-cyan-400" style={{ width: `${Math.min(100, Math.max(0, portfolio.coveragePercent))}%` }} />
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-md bg-white/[0.04] p-2">
                          <p className="text-muted-foreground">Sobreposição média</p>
                          <p className="text-base font-semibold">{portfolio.meanOverlap.toFixed(2).replace('.', ',')}</p>
                          <p className="text-[10px] text-muted-foreground">Referência aleatória: {portfolio.expectedMeanOverlap.toFixed(2).replace('.', ',')}</p>
                        </div>
                        <div className="rounded-md bg-white/[0.04] p-2">
                          <p className="text-muted-foreground">Maior sobreposição</p>
                          <p className="text-base font-semibold">{portfolio.maxOverlap} dezenas</p>
                          <p className="text-[10px] text-muted-foreground">Jogos idênticos: {portfolio.duplicatePairs}</p>
                        </div>
                      </div>
                      <div className="text-xs text-muted-foreground space-y-1">
                        <p><span className="font-medium text-foreground">Mais utilizadas:</span> {used.slice(0, 6).map((entry) => `${String(entry.number).padStart(2, '0')} (${entry.games}x)`).join(' · ') || '—'}</p>
                        <p><span className="font-medium text-foreground">Não utilizadas:</span> {unused.slice(0, 12).map((entry) => String(entry.number).padStart(2, '0')).join(', ') || 'nenhuma'}</p>
                      </div>
                      <p className="text-[10px] text-muted-foreground">{portfolio.note}</p>
                    </>
                  );
                })()}
              </CardContent>
            </Card>
          )}

          {generatedGames.length > 0 && (
            <Card className="sk-card border-cyan-500/30">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Settings className="h-4 w-4" /> Desdobramento com cobertura matemática
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 p-4 pt-0">
                <p className="text-xs text-muted-foreground">
                  Usa a união das dezenas dos jogos gerados. O fechamento completo só é criado se todas as combinações de cobertura couberem no limite e no orçamento; não gera cobertura parcial como se fosse garantia.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <Label>Força de cobertura</Label>
                    <Input type="number" min={1} max={generatedGames[0]?.numbers.length ?? 1} value={wheelStrength} onChange={(event) => setWheelStrength(Math.max(1, Number(event.target.value) || 1))} />
                  </div>
                  <div>
                    <Label>Máximo de jogos</Label>
                    <Input type="number" min={1} max={5000} value={wheelMaxGames} onChange={(event) => setWheelMaxGames(Math.min(5000, Math.max(1, Number(event.target.value) || 1)))} />
                  </div>
                  <div>
                    <Label>Custo por jogo (R$)</Label>
                    <Input type="number" min={0.01} step={0.01} value={wheelTicketCost} onChange={(event) => setWheelTicketCost(Math.max(0.01, Number(event.target.value) || 0.01))} />
                  </div>
                  <div>
                    <Label>Orçamento (R$)</Label>
                    <Input type="number" min={0} step={0.01} value={wheelBudget} onChange={(event) => setWheelBudget(Math.max(0, Number(event.target.value) || 0))} />
                  </div>
                </div>
                <div className="text-xs text-muted-foreground">
                  Pool atual: {[...new Set(generatedGames.flatMap((game) => game.numbers))].length} dezenas • tamanho de cada jogo: {generatedGames[0]?.numbers.length ?? 0}
                </div>
                <Button onClick={generateFullWheel} disabled={wheelLoading} className="w-full" data-testid="generate-full-wheel-button">
                  {wheelLoading ? "Calculando fechamento..." : "Calcular fechamento completo"}
                </Button>
                {wheelResult && (
                  <div className="rounded-lg border border-border/50 p-3 space-y-2">
                    {wheelResult.generated ? (
                      <>
                        <p className="text-sm font-semibold text-emerald-400">Cobertura completa: {wheelResult.coveragePercent}%</p>
                        <p className="text-xs text-muted-foreground">{wheelResult.generatedGames} jogos • {wheelResult.coveredSubsets}/{wheelResult.totalSubsets} subconjuntos • cada subconjunto aparece {wheelResult.coverageMultiplicity} vez(es).</p>
                        <p className="text-sm font-semibold">Custo estimado: {Number(wheelResult.projectedCost).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</p>
                        <CopyGamesButton games={wheelResult.games} label="Copiar fechamento completo" />
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-semibold text-amber-400">{wheelResult.reason}</p>
                        <p className="text-xs text-muted-foreground">Necessários: {wheelResult.requiredGames || "não calculado"} jogos • custo estimado: {Number(wheelResult.projectedCost || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}. Nenhum jogo parcial foi gerado.</p>
                      </>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Generated Games */}
          <div className="space-y-3">
            <Card className="sk-card">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-accent flex items-center">
                  <Dice6 className="h-5 w-5 mr-2" />
                  Jogos Gerados
                </CardTitle>
                {generatedGames.length > 0 && (
                  <div className="flex gap-2">
                  </div>
                )}
              </CardHeader>
            <CardContent className="space-y-3 p-4">
              {generatedGames.length > 0 ? (
                <>
                {/* Copiar todos de uma vez, um jogo por linha, para importar
                    nas plataformas (formato pedido pelo Alex). */}
                <CopyGamesButton
                  games={generatedGames.map((g) => g.numbers)}
                  label="Copiar todos os jogos"
                  testId="copy-all-games-button"
                />
                {generatedGames.map((game, index) => {
                  const strategyInfo = getStrategyInfo(game.strategy);
                  let gameTrevos: number[] = [];
                  if (selectedLotteryId === "maismilionaria" && game.rawGame?.specialChoice) {
                    try {
                      const parsed = JSON.parse(game.rawGame.specialChoice);
                      gameTrevos = Array.isArray(parsed.trevos) ? parsed.trevos.map(Number) : [];
                    } catch {
                      gameTrevos = [];
                    }
                  }

                  return (
                    <Card key={index} className="bg-white/[0.04] border-border/50">
                      <CardContent className="p-3">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center space-x-2">
                            <span className="text-sm font-medium text-primary">
                              Jogo #{index + 1}
                            </span>
                            <Badge variant="secondary" className={`${strategyInfo.color} text-xs`}>
                              {strategyInfo.emoji} {strategyInfo.name}
                            </Badge>
                          </div>
                          <CopyGamesButton
                            games={[game.numbers]}
                            label="Copiar jogo"
                            variant="icon"
                            testId={`copy-game-${index}-button`}
                          />
                        </div>

                        <div className="flex flex-wrap gap-2 mb-3">
                          {game.numbers.map((number) => (
                            <img
                              key={number}
                              src={`/dezenas/dezena_${number.toString().padStart(2, '0')}.svg`}
                              alt={number.toString().padStart(2, '0')}
                              draggable={false}
                              data-testid={`game-${index}-number-${number}`}
                              className={`w-10 h-10 transition-all ${
                                game.strategy === 'hot' ? '[filter:drop-shadow(0_0_3px_rgba(255,60,60,0.35))]' :
                                game.strategy === 'cold' ? '[filter:drop-shadow(0_0_3px_rgba(0,200,255,0.35))]' :
                                game.strategy === 'shark' ? '[filter:drop-shadow(0_0_3px_rgba(255,200,0,0.35))]' :
                                game.strategy === 'ai' ? '[filter:drop-shadow(0_0_3px_rgba(180,0,255,0.35))]' :
                                '[filter:drop-shadow(0_0_2px_rgba(255,255,255,0.2))]'
                              }`}
                            />
                          ))}
                        </div>
                        {gameTrevos.length > 0 && (
                          <div className="mb-3 flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">Trevos:</span>
                            {gameTrevos.map((trevo) => (
                              <span key={trevo} className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-emerald-400/50 bg-emerald-500/15 text-sm font-bold text-emerald-300">{trevo}</span>
                            ))}
                          </div>
                        )}

                        {game.strategy === 'shark' ? (
                          <div className="space-y-1 mt-1">
                            <div className="text-xs text-yellow-400/80 flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="flex items-center gap-1">
                                <Zap className="h-3 w-3" />
                                Origem: <span className="font-semibold capitalize">{game.sharkOrigem || '—'}</span>
                              </span>
                              {game.sharkScore !== undefined && (
                                <span className="text-muted-foreground">• score {game.sharkScore}</span>
                              )}
                              {game.confidence && (
                                <span className="text-muted-foreground">• confiança {Math.round(game.confidence * 100)}%</span>
                              )}
                            </div>
                            {game.sharkContexto && (
                              <div className="text-xs text-muted-foreground">
                                {game.sharkContexto.totalCandidatos} candidatos → {game.sharkContexto.totalValidados} validados
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-xs text-muted-foreground">
                            Estratégia: {strategyInfo.description}
                            {game.confidence && ` • Confiança: ${Math.round(game.confidence * 100)}%`}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  );
                })}
                </>
              ) : (
                <div className="text-center text-muted-foreground py-12">
                  <Dice6 className="h-16 w-16 mx-auto mb-4 opacity-50" />
                  <p className="text-lg mb-2">Nenhum jogo gerado ainda</p>
                  <p className="text-sm">Configure os parâmetros e clique em "Gerar Jogos"</p>
                </div>
              )}
            </CardContent>
            </Card>

            {/* Shark Learning Memory Panel */}
            {sharkRawGames.length > 0 && (
              <Card className="bg-white/[0.06] backdrop-blur-md border border-cyan-500/30">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-cyan-400 flex items-center text-base">
                      <Brain className="h-5 w-5 mr-2" />
                      Shark Memory &amp; Aprendizado
                    </CardTitle>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-cyan-400 hover:text-cyan-300"
                      onClick={() => setShowMemoriaPanel(v => !v)}
                    >
                      {showMemoriaPanel ? "Ocultar" : "Ver Detalhes"}
                    </Button>
                  </div>
                </CardHeader>
                {showMemoriaPanel && (
                  <CardContent className="space-y-4">
                    {/* Current Weights */}
                    <div>
                      <p className="text-xs text-muted-foreground mb-2 font-semibold uppercase tracking-wider">Pesos Aprendidos</p>
                      <div className="space-y-2">
                        {[
                          { label: "Frequência", value: sharkPesos.frequencia, color: "bg-yellow-400" },
                          { label: "Atraso", value: sharkPesos.atraso, color: "bg-orange-400" },
                          { label: "Repetição", value: sharkPesos.repeticao, color: "bg-cyan-400" },
                        ].map(p => (
                          <div key={p.label} className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground w-24">{p.label}</span>
                            <div className="flex-1 h-2 bg-white/10 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${p.color}`}
                                style={{ width: `${Math.round(p.value * 100)}%` }}
                              />
                            </div>
                            <span className="text-xs text-white w-10 text-right">{Math.round(p.value * 100)}%</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Stats */}
                    {sharkStats && sharkStats.totalComAcertos > 0 && (
                      <div className="grid grid-cols-1 gap-3">
                        {[
                          { icon: BookOpen, label: "Com resultado", value: sharkStats.totalComAcertos },
                          { icon: Award, label: "Média acertos", value: sharkStats.mediaGeral.toFixed(1) },
                          { icon: TrendingUp, label: "Maior acerto", value: sharkStats.melhorAcerto },
                        ].map(s => (
                          <div key={s.label} className="bg-white/5 rounded-lg p-2 text-center">
                            <s.icon className="h-4 w-4 mx-auto mb-1 text-cyan-400" />
                            <p className="text-lg font-bold text-white">{s.value}</p>
                            <p className="text-xs text-muted-foreground">{s.label}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Painel de Desempenho por Estratégia */}
                    {Object.keys(relatorio).length > 0 && (
                      <div>
                        <p className="text-xs text-muted-foreground mb-2 font-semibold uppercase tracking-wider">
                          Desempenho por Estratégia
                        </p>
                        <div className="space-y-1">
                          {Object.entries(relatorio)
                            .sort((a, b) => b[1].media - a[1].media)
                            .map(([estrategia, dados]) => (
                              <div
                                key={estrategia}
                                className="flex items-center justify-between text-xs bg-white/5 rounded px-2 py-1.5"
                              >
                                <span className="text-white/80 capitalize">
                                  {getEmojiEstrategia(estrategia)}{" "}
                                  {estrategia.replace(/_/g, " ")}
                                </span>
                                <span className="text-cyan-300 font-mono tabular-nums">
                                  média {dados.media.toFixed(1)} | 🏆 {dados.melhor} | {dados.jogos}j
                                </span>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}

                    {/* Registrar Resultado */}
                    <div className="border border-white/10 rounded-lg p-3 space-y-2">
                      <p className="text-xs font-semibold text-white flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-green-400" />
                        Registrar Resultado Oficial
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Digite as dezenas sorteadas (separadas por vírgula). O Shark calculará os acertos automaticamente.
                      </p>
                      <div className="flex gap-2">
                        <Input
                          placeholder="Ex: 5,12,23,34,45,58"
                          value={resultInput}
                          onChange={e => setResultInput(e.target.value)}
                          className="h-11 text-sm bg-white/5 border-white/20 flex-1"
                        />
                        <Button
                          size="sm"
                          className="bg-green-500/20 hover:bg-green-500/30 border border-green-500/50 text-green-300 text-xs whitespace-nowrap"
                          disabled={!resultInput.trim()}
                          onClick={() => {
                            const dezenas = resultInput.split(/[,\s]+/).map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n) && n > 0);
                            if (dezenas.length === 0) {
                              toast({ title: "Formato inválido", description: "Digite as dezenas separadas por vírgula.", variant: "destructive" });
                              return;
                            }
                            const lotteryId = form.getValues('lotteryId');
                            const res = registrarResultadoOficial(dezenas, lotteryId);
                            const novosP = ajustarPesos();
                            setSharkPesos(novosP);
                            setSharkStats(estatisticasGerais());
                            setRelatorio(gerarRelatorio());
                            setResultInput("");
                            toast({ title: "Resultado registrado!", description: `${res.registrados} jogo(s) avaliado(s). Melhor: ${res.melhorAcerto} acerto(s). Pesos ajustados!` });
                          }}
                        >
                          Registrar
                        </Button>
                      </div>
                    </div>

                    {/* Reset */}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-red-400 hover:text-red-300 hover:bg-red-500/10 w-full text-xs"
                      onClick={() => {
                        if (window.confirm("Apagar toda a memória do Shark? Essa ação não pode ser desfeita.")) {
                          resetarMemoria();
                          setSharkPesos({ frequencia: 0.5, atraso: 0.3, repeticao: 0.2 });
                          setSharkStats(estatisticasGerais());
                          toast({ title: "Memória resetada", description: "O Shark voltará aos pesos padrão." });
                        }
                      }}
                    >
                      <RotateCcw className="h-3 w-3 mr-1" />
                      Resetar memória do Shark
                    </Button>
                  </CardContent>
                )}
              </Card>
            )}

            {/* Betting Platform Integration */}
            {generatedGames.length > 0 && selectedLotteryId && (
              <BettingPlatformIntegration
                lotteryId={selectedLotteryId}
                games={generatedGames.map(g => ({ numbers: g.numbers }))}
              />
            )}
          </div>
        </div>

        {/* Quick Actions */}
        {generatedGames.length > 0 && (
          <div className="text-center mt-4">
            <div className="inline-flex gap-3">
              <Button
                onClick={() => setLocation('/heat-map')}
                variant="outline"
                className="border-primary text-primary hover:bg-black/20"
                data-testid="view-heatmap-button"
              >
                <Flame className="h-4 w-4 mr-2" />
                Ver Mapa de Calor
              </Button>

              <Button
                onClick={() => setLocation('/results')}
                data-testid="view-results-button"
              >
                <Target className="h-4 w-4 mr-2" />
                Verificar Resultados
              </Button>
            </div>
          </div>
        )}
      </main>

      {/* Developer Footer */}
      <footer className="text-center py-3 mt-4 border-t border-border/20">
        <p className="text-xs text-muted-foreground">
          powered by <span className="text-accent font-semibold">Shark062</span>
        </p>
      </footer>
    </div>
  );
}