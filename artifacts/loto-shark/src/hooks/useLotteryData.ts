import { useQuery } from "@tanstack/react-query";
import type { LotteryType, LotteryDraw, NextDrawInfo, NumberFrequency, UserStats } from "@/types/lottery";
import {
  getLotteryDraws,
  getNextDraw,
  getPrizes,
  getFrequencies,
} from "@/lib/caixaApi";
import { apiFetch } from "@/lib/queryClient";
import { ALL_LOTTERY_RULES } from "@workspace/lottery-engine";

export interface AlternativeDrawInfo {
  lotteryId: string;
  displayName: string;
  contestNumber: string;
  drawDate: string | null;
  drawTime: string | null;
  prizeDisplay: string;
  maxPrize: number;
  quotes: Array<{ markedNumbers: number; prizeForBaseBet: number; prizeFormatted: string }>;
  minimumBet: number | null;
  minNumbers: number | null;
  maxNumbers: number | null;
  totalNumbers: number | null;
  sourceUrl: string;
  fetchedAt: string;
  stale: boolean;
}

export function useAlternativeDrawInfo(lotteryId?: string) {
  return useQuery<AlternativeDrawInfo>({
    queryKey: ["/api/lotteries/alternativas", lotteryId],
    queryFn: async () => {
      const response = await apiFetch(`/api/lotteries/alternativas/${lotteryId}/info`);
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.message || "Informações da modalidade indisponíveis.");
      }
      return response.json();
    },
    enabled: !!lotteryId,
    staleTime: 60_000,
    refetchInterval: 5 * 60 * 1000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

export interface TrevoFrequency {
  number: number;
  frequency: number;
  recentFrequency: number;
  delay: number;
  percentage: number;
  rank: number;
  temperature: "hot" | "warm" | "cold";
}

export function useTrevoFrequencies(lotteryId?: string) {
  return useQuery<{ drawsAnalyzed: number; insufficient: boolean; frequencies: TrevoFrequency[]; note: string }>({
    queryKey: ["lotteries/trevos/frequency", lotteryId],
    queryFn: async () => {
      const response = await apiFetch(`/api/lotteries/${lotteryId}/trevos/frequency`);
      if (!response.ok) throw new Error(`Histórico de trevos indisponível (${response.status})`);
      return response.json();
    },
    enabled: lotteryId === "maismilionaria",
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useLotteryTypes() {
  return useQuery<LotteryType[]>({
    queryKey: ["caixa/lotteries"],
    queryFn: () => Promise.resolve(ALL_LOTTERY_RULES.map((rule) => ({ ...rule, name: rule.displayName })) as LotteryType[]),
    staleTime: Infinity,
  });
}

export function useLotteryDraws(lotteryId?: string, _limit = 10) {
  return useQuery<LotteryDraw[]>({
    queryKey: ["caixa/draws", lotteryId],
    queryFn: () => getLotteryDraws(lotteryId!),
    enabled: !!lotteryId,
    staleTime: 2 * 60 * 1000,
  });
}

export function useNextDrawInfo(lotteryId?: string) {
  return useQuery<NextDrawInfo>({
    queryKey: ["caixa/next-draw", lotteryId],
    queryFn: () => getNextDraw(lotteryId!) as Promise<NextDrawInfo>,
    enabled: !!lotteryId,
    staleTime: 5 * 60 * 1000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });
}

export function useNumberFrequencies(lotteryId?: string) {
  return useQuery<NumberFrequency[]>({
    queryKey: ["caixa/frequencies", lotteryId],
    queryFn: async () => {
      const result = await getFrequencies(lotteryId!, 30);
      return result.frequencies as NumberFrequency[];
    },
    enabled: !!lotteryId,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useFrequencyAnalysis(lotteryId?: string) {
  return useQuery<{ frequencies: NumberFrequency[]; meta: any }>({
    queryKey: ["caixa/frequencies", lotteryId],
    queryFn: () => getFrequencies(lotteryId!, 30) as Promise<{ frequencies: NumberFrequency[]; meta: any }>,
    enabled: !!lotteryId,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

/**
 * Mapa de calor novo (Fase 4): GET /api/analysis/:type/heatmap.
 * Devolve células com desvio normalizado (z), janela recente ponderada e
 * atraso — mais stale/source/fallbackDate para avisar quando o dado é
 * fallback desatualizado. O array `draws` vem junto para o cache offline.
 */
export function useHeatmap(lotteryId?: string, historyWindow: 10 | 20 | 30 | 50 | 100 = 30) {
  return useQuery<import("@/types/lottery").HeatmapData>({
    queryKey: ["analysis/heatmap", lotteryId, historyWindow],
    queryFn: async () => {
      const res = await apiFetch(`/api/analysis/${lotteryId}/heatmap?window=${historyWindow}`);
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(text || `Mapa de calor indisponível (${res.status})`);
      }
      return res.json();
    },
    enabled: !!lotteryId,
    staleTime: 60 * 1000,
    refetchInterval: 60 * 1000,
    refetchOnWindowFocus: true,
  });
}

export function useUserStats() {
  return useQuery<UserStats>({
    queryKey: ["/api/users/stats"],
    queryFn: async () => {
      // Rota protegida (2.2): apiFetch anexa o JWT; sem login retorna zeros.
      const res = await apiFetch("/api/users/stats");
      if (!res.ok) return { totalGames: 0, totalChecked: 0, wins: 0, winRate: 0, totalPrize: 0 };
      return res.json();
    },
    staleTime: 2 * 60 * 1000,
  });
}

export interface LotteryPrizeTier {
  tier: number;
  name: string;
  winners: number;
  prizeAmount: number;
  prizeFormatted: string;
  isAccumulated: boolean;
}

export interface LotteryPrizes {
  lotteryId: string;
  contestNumber: number;
  nextContest: number;
  drawDate: string | null;
  accumulated: boolean;
  estimatedPrize: number;
  estimatedPrizeFormatted: string;
  prizes: LotteryPrizeTier[];
}

export function useLotteryPrizes(lotteryId?: string) {
  return useQuery<LotteryPrizes>({
    queryKey: ["caixa/prizes", lotteryId],
    queryFn: () => getPrizes(lotteryId!) as Promise<LotteryPrizes>,
    enabled: !!lotteryId,
    staleTime: 5 * 60 * 1000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    retry: 1,
  });
}
