import { NeonCard } from "@/components/NeonCard";
import { NumberBall } from "@/components/NumberBall";
import { useUserGames } from "@/hooks/use-lottery";
import { apiFetch } from "@/lib/queryClient";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Trophy, Zap, Activity, Brain } from "lucide-react";
import { Link } from "wouter";
import { motion } from "framer-motion";

type LatestAllPayload = {
  lotteries?: Array<{
    lotteryId: string;
    contestNumber: number | null;
    drawnNumbers: number[];
    drawDate: string | null;
    estimatedPrize: string;
    available: boolean;
    stale: boolean;
  }>;
};

type LearningPayload = {
  states?: Array<{ gamesScored?: number }>;
};

function formatValidDrawDate(value: string | null | undefined): string {
  if (!value) return "--/--/----";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "--/--/----";
  return parsed.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

export default function Dashboard() {
  const latestQuery = useQuery({
    queryKey: ["/api/lotteries/latest-all"],
    queryFn: async () => {
      const response = await apiFetch("/api/lotteries/latest-all");
      if (!response.ok) throw new Error(`API respondeu HTTP ${response.status}`);
      return response.json() as Promise<LatestAllPayload>;
    },
    staleTime: 30_000,
  });
  const learningQuery = useQuery({
    queryKey: ["/api/analysis/learning"],
    queryFn: async () => {
      const response = await apiFetch("/api/analysis/learning");
      if (!response.ok) throw new Error(`API respondeu HTTP ${response.status}`);
      return response.json() as Promise<LearningPayload>;
    },
    staleTime: 60_000,
  });
  const gamesQuery = useUserGames();

  const latestMega = latestQuery.data?.lotteries?.find(
    (lottery) => lottery.lotteryId === "megasena" || lottery.lotteryId === "mega-sena",
  );
  const totalGames = gamesQuery.data?.length ?? 0;
  const pendingGames = gamesQuery.data?.filter((game) => game.status === "pending").length ?? 0;
  const scoredGames = learningQuery.data?.states?.reduce(
    (sum, state) => sum + (state.gamesScored ?? 0), 0,
  ) ?? 0;

  return (
    <div className="container space-y-8 animate-in fade-in duration-700">
      <section className="sk-card relative overflow-hidden p-4 sm:p-8">
        <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-20" />
        <div className="relative z-10 flex flex-col md:flex-row justify-between items-start md:items-end gap-6">
          <div className="max-w-2xl">
            <h2 className="text-4xl md:text-6xl font-display font-black text-foreground mb-4 leading-tight">
              ANALISE O <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary via-white to-secondary animate-pulse">
                HISTÓRICO
              </span>
            </h2>
            <p className="text-lg text-muted-foreground font-ui max-w-md">
              Análise estatística dos sorteios passados. Nenhuma análise muda a
              probabilidade de cada combinação — cada sorteio é independente.
            </p>
          </div>
          <Link href="/generator" className="cyber-button px-8 py-4 bg-primary text-black font-bold rounded-xl font-display uppercase tracking-widest hover:shadow-[0_0_30px_rgba(0,255,255,0.4)]">
            Start Engine
          </Link>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6">
        <NeonCard glowColor="secondary">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm text-muted-foreground font-ui uppercase tracking-wider">Próximo prêmio — Mega-Sena</p>
              <h3 className="section-title font-display font-bold text-foreground mt-1">
                {latestQuery.isLoading ? "Consultando…" : latestMega?.available ? latestMega.estimatedPrize : "Indisponível"}
              </h3>
            </div>
            <div className="p-3 bg-secondary/10 rounded-xl text-secondary"><Trophy className="w-6 h-6" /></div>
          </div>
          <div className="mt-4 pt-4 border-t border-white/5">
            <p className="text-xs text-secondary/80 font-mono">
              {latestMega?.contestNumber ? `ÚLTIMO CONCURSO #${latestMega.contestNumber}` : "CONCURSO NÃO DISPONÍVEL"}
              {latestMega?.stale ? " · DADO EM CACHE" : ""}
            </p>
            {latestQuery.isError && <p className="text-xs text-destructive mt-2">{latestQuery.error.message}</p>}
          </div>
        </NeonCard>

        <NeonCard glowColor="primary">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm text-muted-foreground font-ui uppercase tracking-wider">Aprendizado do motor</p>
              <h3 className="section-title font-display font-bold text-foreground mt-1">
                {learningQuery.isLoading ? "Consultando…" : learningQuery.isError ? "Indisponível" : `${scoredGames} jogos avaliados`}
              </h3>
            </div>
            <div className="p-3 bg-primary/10 rounded-xl text-primary"><Brain className="w-6 h-6" /></div>
          </div>
          <div className="mt-4 pt-4 border-t border-white/5">
            <p className="text-xs text-muted-foreground font-mono">
              {scoredGames > 0 ? "CONTAGEM RETORNADA PELA API" : "SEM JOGOS AVALIADOS — ÍNDICE DE PRECISÃO NÃO DISPONÍVEL"}
            </p>
            {learningQuery.isError && <p className="text-xs text-destructive mt-2">{learningQuery.error.message}</p>}
          </div>
        </NeonCard>

        <NeonCard glowColor="accent">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm text-muted-foreground font-ui uppercase tracking-wider">Jogos ativos</p>
              <h3 className="section-title font-display font-bold text-foreground mt-1">
                {gamesQuery.isLoading ? "Consultando…" : gamesQuery.isError ? "Faça login" : pendingGames}
              </h3>
            </div>
            <div className="p-3 bg-accent/10 rounded-xl text-accent"><Zap className="w-6 h-6" /></div>
          </div>
          <div className="mt-4 pt-4 border-t border-white/5">
            <p className="text-xs text-accent/80 font-mono">
              {gamesQuery.isError ? "HISTÓRICO PESSOAL EXIGE SESSÃO" : `TOTAL NO HISTÓRICO: ${totalGames}`}
            </p>
          </div>
        </NeonCard>
      </div>

      <div className="grid grid-cols-1 gap-8">
        <NeonCard className="min-h-[300px]" glowColor="none">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-xl font-display font-bold text-foreground">ÚLTIMO SORTEIO — MEGA-SENA</h3>
            <span className="text-xs font-mono text-muted-foreground bg-white/5 px-2 py-1 rounded">
              {formatValidDrawDate(latestMega?.drawDate)}
            </span>
          </div>
          {latestMega?.available && latestMega.drawnNumbers.length > 0 ? (
            <div className="space-y-6">
              <div className="flex flex-wrap gap-3 justify-center py-8">
                {latestMega.drawnNumbers.map((num) => <NumberBall key={num} number={num} size="lg" variant="cold" />)}
              </div>
              <p className="text-center text-xs text-muted-foreground">
                Concurso {latestMega.contestNumber ?? "não informado"} · {latestMega.stale ? "fonte em cache" : "dados disponíveis"}
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-48 text-muted-foreground">
              <Activity className="w-8 h-8 mb-2" />
              {latestQuery.isLoading ? "Consultando resultados…" : "Resultado indisponível no momento"}
            </div>
          )}
        </NeonCard>

        <NeonCard glowColor="none" className="relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-transparent z-10" />
          <div className="absolute inset-0 opacity-20 bg-[url('https://images.unsplash.com/photo-1515630278258-407f66498911?q=80&w=1000&auto=format&fit=crop')] bg-cover bg-center mix-blend-overlay" />
          <div className="relative z-20 h-full flex flex-col justify-end">
            <h3 className="text-2xl font-display font-bold text-foreground mb-2">ANÁLISE ESTATÍSTICA</h3>
            <p className="text-muted-foreground mb-6">
              Consulte resultados históricos e ferramentas de análise. Indicadores de desempenho só são exibidos quando há dados reais disponíveis.
            </p>
            <Link href="/generator" className="flex items-center gap-2 text-primary hover:text-foreground transition-colors group">
              <span className="font-ui font-bold tracking-wider">ABRIR GERADOR</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </Link>
          </div>
        </NeonCard>
      </div>
    </div>
  );
}
