// Status de sorteio ao vivo — fonte única para todo o app (Results, auto-check).
// Usa o endpoint /api/lotteries/live-status do servidor (relógio + calendário
// + verificação contra os dados da Caixa). O polling é curto DURANTE a janela
// de sorteio (19:50–22:00 no dia de sorteio) e normal fora dela, e a chave da
// query é a mesma em todos os lugares — o React Query deduplica as chamadas.
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/queryClient";

export interface LiveStatus {
  isLive: boolean;
  inWindow: boolean;
  windowLotteries: string[];
  activeLotteries: string[];
  nextDrawAt: string | null;
  checkedAt: string | null;
}

const FALLBACK: LiveStatus = {
  isLive: false,
  inWindow: false,
  windowLotteries: [],
  activeLotteries: [],
  nextDrawAt: null,
  checkedAt: null,
};

export const LIVE_POLL_MS = 15_000; // durante a janela de sorteio
export const IDLE_POLL_MS = 60_000; // fora da janela

export function useLiveStatus() {
  const { data, isFetching } = useQuery({
    queryKey: ["/api/lotteries/live-status"],
    queryFn: async (): Promise<LiveStatus> => {
      const r = await apiFetch('/api/lotteries/live-status');
      if (!r.ok) return FALLBACK;
      const j = await r.json();
      return {
        isLive: !!j.isLive,
        inWindow: !!j.inWindow,
        windowLotteries: Array.isArray(j.windowLotteries) ? j.windowLotteries : [],
        activeLotteries: Array.isArray(j.activeLotteries) ? j.activeLotteries : [],
        nextDrawAt: j.nextDrawAt ?? null,
        checkedAt: j.checkedAt ?? null,
      };
    },
    // O intervalo reage ao último dado: curto na janela, normal fora dela.
    refetchInterval: (query) => {
      const d = query.state.data as LiveStatus | undefined;
      return d?.inWindow ? LIVE_POLL_MS : IDLE_POLL_MS;
    },
    staleTime: 10_000,
    refetchOnWindowFocus: true,
  });

  return {
    ...(data ?? FALLBACK),
    isFetching,
  };
}
