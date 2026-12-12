import { apiFetch } from "@/lib/queryClient";
import { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import AllLotteriesCard from "@/components/AllLotteriesCard";
import SpecialContestsCard from "@/components/SpecialContestsCard";
import HeatMapGrid from "@/components/HeatMapGrid";
import CelebrationAnimation from "@/components/CelebrationAnimation";
import CyberpunkEffects, { useCyberpunkEffects } from "@/components/CyberpunkEffects";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { useLotteryTypes, useNextDrawInfo, useNumberFrequencies, useUserStats } from "@/hooks/useLotteryData";
import { useAuth } from "@/hooks/useAuth";

import { useSharkAI } from "@/lib/sharkAI";
import { useSharkGamification } from "@/lib/gamification";
import { useSecureStorage } from "@/lib/secureStorage";
import { 
  Calendar, 
  TrendingUp, 
  Sparkles, 
  History,
  Brain,
  Trophy,
  Zap,
  Target,
  DollarSign,
  BarChart3,
  Activity,
  Star,
  Shield,
  Gamepad2,

  Coins,
  Award,
  Wifi,
  WifiOff
} from "lucide-react";

// Componente de efeito typewriter para mensagens da IA Shark
function TypewriterText({ text, speed = 80, className = "" }: { text: string; speed?: number; className?: string }) {
  const [displayText, setDisplayText] = useState("");
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isTyping, setIsTyping] = useState(false);
  const [previousText, setPreviousText] = useState("");
  const [skipAnimation] = useState(() => {
    // Skip animation on slow devices or mobile
    return ((navigator as any).deviceMemory ?? 8) < 4 || /Mobi|Android/.test(navigator.userAgent);
  });

  // Reset quando o texto mudar
  useEffect(() => {
    if (text && text !== previousText) {
      setPreviousText(text);
      if (skipAnimation) {
        setDisplayText(text);
        setIsTyping(false);
      } else {
        setDisplayText("");
        setCurrentIndex(0);
        setIsTyping(true);
      }
    }
  }, [text, previousText, skipAnimation]);

  // Efeito de digitação
  useEffect(() => {
    if (!isTyping || !text) return undefined;

    if (currentIndex < text.length) {
      const timer = setTimeout(() => {
        setDisplayText(text.slice(0, currentIndex + 1));
        setCurrentIndex(prev => prev + 1);
      }, speed);

      return () => clearTimeout(timer);
    }
    // Terminou de digitar
    setIsTyping(false);
    return undefined;
  }, [currentIndex, text, speed, isTyping]);

  return (
    <span className={className}>
      {displayText}
      {isTyping && <span className="animate-pulse text-neon-pink ml-1">|</span>}
    </span>
  );
}

export default function Home() {
  const { user } = useAuth();
  const [showCelebration, setShowCelebration] = useState(false);
  const [celebrationPrize, setCelebrationPrize] = useState<string>();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [sharkAIMessage, setSharkAIMessage] = useState<string>("");
  const [showSharkMode, setShowSharkMode] = useState(false);

  // Hooks das funcionalidades avançadas
  const cyberpunkEffects = useCyberpunkEffects();
  const sharkAI = useSharkAI();
  const gamification = useSharkGamification();
  const secureStorage = useSecureStorage();

  // Data queries
  const { data: lotteryTypes, isLoading: lotteriesLoading } = useLotteryTypes();
  const { data: userStats, isLoading: statsLoading } = useUserStats();

  // Get next draw info for main lotteries
  const megasenaNextDraw = useNextDrawInfo('megasena');
  const lotofacilNextDraw = useNextDrawInfo('lotofacil');
  const quinaNextDraw = useNextDrawInfo('quina');

  // Get frequency data for Mega-Sena heat map preview
  const { data: megasenaFrequencies, isLoading: frequenciesLoading } = useNumberFrequencies('megasena');

  // User games and recent results
  const { data: recentGames, isLoading: gamesLoading } = useQuery<{
    id: number;
    lotteryId?: string;
    selectedNumbers: number[];
    status?: string;
    prizeWon?: string;
    hits?: number;
    createdAt?: string;
  }[]>({
    queryKey: ["/api/games"],
    queryFn: async () => {
      const res = await apiFetch('/api/games?limit=10');
      if (!res.ok) throw new Error('Falha ao buscar jogos');
      return res.json();
    },
    staleTime: 30 * 1000,
    refetchInterval: 30000,
  });

  // Recent winners/celebrations
  const { data: recentWinners } = useQuery({
    queryKey: ["/api/users/stats"],
    select: (data) => {
      // Transform stats into recent winners format
      return recentGames?.filter(game => parseFloat(game.prizeWon || "0") > 0).slice(0, 3) || [];
    },
    enabled: !!recentGames,
  });

  // Comemoração de premiação: uma única vez por prêmio. O servidor diz
  // quais prêmios ainda não foram comemorados (registro por usuário/jogo,
  // vale em qualquer aparelho); ao exibir, marcamos como vistos na hora —
  // fechar e reabrir o app não mostra de novo. Vários prêmios novos são
  // comemorados agrupados numa exibição só.
  const { data: pendingCelebrations } = useQuery<{
    id: number;
    lotteryId: string;
    prizeWon: string;
    contestNumber?: number;
    hits?: number;
  }[]>({
    queryKey: ["/api/games/celebrations/pending"],
    queryFn: async () => {
      const res = await apiFetch('/api/games/celebrations/pending');
      if (!res.ok) throw new Error('Falha ao buscar comemorações pendentes');
      return res.json();
    },
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const celebratedIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    if (!pendingCelebrations || pendingCelebrations.length === 0 || showCelebration) return;
    const fresh = pendingCelebrations.filter(g => !celebratedIdsRef.current.has(g.id));
    if (fresh.length === 0) return;
    fresh.forEach(g => celebratedIdsRef.current.add(g.id));

    const total = fresh.reduce((sum, g) => sum + (parseFloat(g.prizeWon || "0") || 0), 0);
    setCelebrationPrize(
      `R$ ${total.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    );
    setShowCelebration(true);

    // Marca como vista no servidor imediatamente ao visualizar. Se a
    // chamada falhar, a comemoração volta no próximo acesso (nunca se
    // perde um prêmio sem comemorar).
    void apiFetch('/api/games/celebrations/seen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameIds: fresh.map(g => g.id) }),
    }).catch(() => {
      fresh.forEach(g => celebratedIdsRef.current.delete(g.id));
    });
  }, [pendingCelebrations, showCelebration]);

  // IA Shark analisando dados ao carregar
  useEffect(() => {
    if (megasenaFrequencies && (megasenaFrequencies as any[]).length > 0) {
      const randomNumbers = [1, 15, 23, 35, 44, 58];
      const analysis = sharkAI.analyzeNumbers(randomNumbers, 'megasena', megasenaFrequencies as any);
      setSharkAIMessage(analysis.message);
      gamification.onAnalysisPerformed('megasena', 0.75);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [megasenaFrequencies]);

  // Inicialização da IA Shark com dados de fallback
  useEffect(() => {
    if (!megasenaFrequencies || (megasenaFrequencies as any[]).length === 0) {
      const fallbackAnalysis = sharkAI.analyzeNumbers([1, 15, 23, 35, 44, 58], 'megasena');
      setSharkAIMessage(fallbackAnalysis.message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [megasenaFrequencies]);

  // Funções para controlar as funcionalidades
  const activateSharkMode = () => {
    setShowSharkMode(true);
    cyberpunkEffects.activateSharkMode();

    // IA Shark em modo agressivo
    const aggressiveAnalysis = sharkAI.analyzeStrategy('aggressive', recentGames || []);
    setSharkAIMessage(aggressiveAnalysis.message);

    setTimeout(() => setShowSharkMode(false), 5000);
  };

  const performQuickAnalysis = () => {
    gamification.onAnalysisPerformed('megasena', Math.random());
    cyberpunkEffects.triggerGlitch(1000);

    const numbers = Array.from({length: 6}, () => Math.floor(Math.random() * 60) + 1);
    const analysis = sharkAI.analyzeNumbers(numbers, 'megasena', megasenaFrequencies);
    setSharkAIMessage(analysis.message);
  };

  const mainLotteries = [
    {
      id: 'megasena',
      name: 'megasena',
      displayName: 'MEGA-SENA',
      color: 'green',
      icon: '💎',
      nextDraw: megasenaNextDraw.data
    },
    {
      id: 'lotofacil',
      name: 'lotofacil', 
      displayName: 'LOTOFÁCIL',
      color: 'purple',
      icon: '⭐',
      nextDraw: lotofacilNextDraw.data
    },
    {
      id: 'quina',
      name: 'quina',
      displayName: 'QUINA', 
      color: 'pink',
      icon: '🪙',
      nextDraw: quinaNextDraw.data
    }
  ];

  const allLotteries = [
    { id: 'megasena', name: 'Mega-Sena', icon: '💎', color: 'from-neon-green to-primary' },
    { id: 'lotofacil', name: 'Lotofácil', icon: '⭐', color: 'from-neon-purple to-secondary' },
    { id: 'quina', name: 'Quina', icon: '🪙', color: 'from-neon-pink to-destructive' },
    { id: 'lotomania', name: 'Lotomania', icon: '♾️', color: 'from-primary to-neon-cyan' },
    { id: 'duplasena', name: 'Dupla Sena', icon: '👑', color: 'from-accent to-neon-gold' },
    { id: 'supersete', name: 'Super Sete', icon: '🚀', color: 'from-secondary to-neon-purple' },
    { id: 'milionaria', name: '+Milionária', icon: '➕', color: 'from-neon-gold to-accent' },
    { id: 'timemania', name: 'Timemania', icon: '🎁', color: 'from-destructive to-neon-pink' },
    { id: 'diadesore', name: 'Dia de Sorte', icon: '🌟', color: 'from-neon-cyan to-primary' },
    { id: 'loteca', name: 'Loteca', icon: '⚽', color: 'from-neon-green to-primary' },
  ];

  const shouldUseCyberpunk = !(/Mobi|Android/.test(navigator.userAgent));

  return (
    <div className="min-h-screen bg-transparent text-foreground relative">
      {shouldUseCyberpunk && <CyberpunkEffects />}


      <main className={`container mx-auto px-4 pt-3 pb-24 relative z-40 ${isMenuOpen ? 'hidden' : ''}`}>

        {/* All Lotteries - Complete Dashboard */}
        <section className="mb-2">
          <AllLotteriesCard />
        </section>

        {/* Concursos especiais anuais da Caixa */}
        <section className="mt-6 mb-2">
          <SpecialContestsCard />
        </section>
      </main>

      {/* Developer Footer */}
      <footer className="text-center py-4 mt-8 border-t border-border/20">
        <p className="text-xs text-muted-foreground">
          powered by <span className="text-accent font-semibold">Shark062</span>
        </p>
      </footer>

      {/* Celebration Animation */}
      <CelebrationAnimation 
        isVisible={showCelebration}
        prizeAmount={celebrationPrize}
        onComplete={() => setShowCelebration(false)}
      />
    </div>
  );
}