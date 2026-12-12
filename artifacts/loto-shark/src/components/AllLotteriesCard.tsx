import { useLotteryTypes, useNextDrawInfo } from "@/hooks/useLotteryData";
import { getLocalDrawDate } from "@/lib/caixaApi";
import { Trophy, Clock, Zap, Target, ShoppingCart, Radio, Calendar, Sparkles } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/queryClient";
import type { LatestAllResponse } from "@/lib/liveResults";
import { countdownLabel } from "@/lib/specialContests";
import type { LotteryType } from "@/types/lottery";
import HomeLotteryCard, { useCountdown, formatCountdown } from "@/components/HomeLotteryCard";
import LotteryIcon from "@/components/LotteryIcon";

// ─── Prize formatter ─────────────────────────────────────────────────────────
function formatPrize(value: string | number | undefined): string {
  if (value === undefined || value === null) return "—";
  if (typeof value === "string" && value.startsWith("R$")) return value;
  const num = typeof value === "number" ? value : parseFloat(String(value).replace(/[^0-9.]/g, ""));
  if (isNaN(num) || num === 0) return "—";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency", currency: "BRL", minimumFractionDigits: 2,
  }).format(num);
}

// ─── Lottery visual config ───────────────────────────────────────────────────
const LOTTERY_CONFIG: Record<string, {
  prizeColor: string;
  glowColor: string;
}> = {
  megasena:   { prizeColor: "#34d399", glowColor: "rgba(52,211,153,0.3)"  },
  lotofacil:  { prizeColor: "#c084fc", glowColor: "rgba(192,132,252,0.3)" },
  quina:      { prizeColor: "#fbbf24", glowColor: "rgba(251,191,36,0.3)"  },
  lotomania:  { prizeColor: "#f472b6", glowColor: "rgba(244,114,182,0.3)" },
  duplasena:  { prizeColor: "#fb923c", glowColor: "rgba(251,146,60,0.3)"  },
  timemania:  { prizeColor: "#f87171", glowColor: "rgba(248,113,113,0.3)" },
  diadesorte: { prizeColor: "#4ade80", glowColor: "rgba(74,222,128,0.3)"  },
  supersete:  { prizeColor: "#ff6b6b", glowColor: "rgba(255,107,107,0.3)"},
};

function getCfg(id: string) {
  return LOTTERY_CONFIG[id] ?? {
prizeColor: "#a78bfa", glowColor: "rgba(167,139,250,0.3)",
  };
}

// ─── Skeleton card ───────────────────────────────────────────────────────────
function SkeletonCard() {
  return (
    <div className="sk-skeleton p-5 flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <div className="sk-avatar sk-skeleton__bar" style={{ fontSize: 0 }} />
        <div className="flex-1 space-y-2">
          <div className="h-4 sk-skeleton__bar rounded w-28" />
          <div className="h-3 sk-skeleton__bar rounded w-36" />
        </div>
      </div>
      <div className="h-16 sk-skeleton__bar rounded-xl w-full" />
      <div className="h-3 sk-skeleton__bar rounded w-32" />
      <div className="flex gap-2">
        <div className="h-11 sk-skeleton__bar rounded-xl flex-1" />
        <div className="h-11 sk-skeleton__bar rounded-xl flex-1" />
        <div className="h-11 sk-skeleton__bar rounded-xl flex-1" />
      </div>
    </div>
  );
}

// ─── Single lottery card ─────────────────────────────────────────────────────
// Usa o card visual compartilhado da Home (HomeLotteryCard) — o mesmo que os
// concursos especiais usam, parametrizado. Padrão único, sem divergência.
function SingleLotteryCard({ lottery, reserve }: { lottery: LotteryType; reserve?: string | null }) {
  const { data: nextDraw, isLoading } = useNextDrawInfo(lottery.id);
  const cfg = getCfg(lottery.id);

  const drawDate = (() => {
    const apiDate   = nextDraw?.drawDate;
    const localDate = getLocalDrawDate(lottery.id) ?? undefined;
    if (apiDate && new Date(apiDate) > new Date()) return apiDate;
    return localDate;
  })();

  const timeLeft = useCountdown(drawDate);
  const prize    = formatPrize(nextDraw?.estimatedPrize);
  const hasPrize = prize !== "—";
  const isLive   = !!(nextDraw as any)?.isLive;

  const hasCountdown =
    timeLeft &&
    (timeLeft.days > 0 || timeLeft.hours > 0 || timeLeft.minutes > 0 || timeLeft.seconds > 0);

  if (isLoading) return <SkeletonCard />;

  return (
    <HomeLotteryCard
      testId={`lottery-card-${lottery.id}`}
      icon={<LotteryIcon lotteryId={lottery.id} />}
      title={lottery.displayName}
      titleTestId={`lottery-name-${lottery.id}`}
      subtitle={<>{lottery.minNumbers}–{lottery.maxNumbers} números&nbsp;·&nbsp;{lottery.totalNumbers} disponíveis</>}
      badge={isLive ? (
        <div className="flex items-center gap-1 rounded-full px-2.5 py-1 shrink-0 bg-red-500/20 border border-red-500/50">
          <Radio className="h-3 w-3 animate-pulse text-red-400" />
          <span className="text-red-400" style={{ fontSize: "0.6rem", fontWeight: 700, letterSpacing: "0.08em" }}>LIVE</span>
        </div>
      ) : (
        // Mesmo badge "PRÓXIMO" verde do card da Mega da Virada (foto do Alex)
        <div
          className="flex items-center gap-1 rounded-full px-2.5 py-1 shrink-0"
          style={{ background: "#34d39933", border: "1px solid #34d39980" }}
        >
          <Sparkles className="h-3 w-3" style={{ color: "#34d399" }} />
          <span style={{ color: "#34d399", fontSize: "0.6rem", fontWeight: 700, letterSpacing: "0.08em" }}>PRÓXIMO</span>
        </div>
      )}
      prizeLabel={<>Prêmio Estimado{hasPrize ? " (dados da Caixa)" : ""}</>}
      prizeValue={hasPrize ? prize : null}
      prizeFallback="Consulte a Caixa"
      prizeColor={cfg.prizeColor}
      glowColor={cfg.glowColor}
      prizeNote={
        reserve ? (
          <>Reserva acumulada: {reserve} (dados da Caixa)</>
        ) : undefined
      }
      prizeTestId={`lottery-prize-${lottery.id}`}
      isLive={isLive}
      footerLeft={drawDate ? (
        <div className="flex items-center gap-1.5 text-[13px] leading-snug text-muted-foreground">
          <Calendar className="h-4 w-4 shrink-0" />
          <span>
            {nextDraw?.contestNumber ? `Concurso #${nextDraw.contestNumber} · ` : ""}
            {nextDraw?.contestNumber ? "Sorteio " : "Sorteio previsto "}
            {new Date(drawDate).toLocaleDateString("pt-BR", {
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
            })}
          </span>
        </div>
      ) : undefined}
      footerRight={isLive ? (
        <span className="animate-pulse font-bold text-xs text-red-400">
          ● Sorteando agora
        </span>
      ) : (
        <div className="flex items-center gap-1.5">
          <Clock className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="font-mono font-bold tabular-nums text-sm text-amber-400">
            {hasCountdown && timeLeft
              ? formatCountdown(timeLeft)
              : countdownLabel(
                  drawDate
                    ? Math.ceil((new Date(drawDate).getTime() - Date.now()) / 86400000)
                    : 0,
                )}
          </span>
        </div>
      )}
      actions={[
        { icon: <Zap className="h-4 w-4" />, label: "Gerar", path: `/generator?lottery=${lottery.id}`, testId: `quick-generate-${lottery.id}` },
        { icon: <Target className="h-4 w-4" />, label: "Mapa", path: `/heat-map?lottery=${lottery.id}`, testId: `quick-heatmap-${lottery.id}` },
        { icon: <ShoppingCart className="h-4 w-4" />, label: "Carrinho", path: `/manual-picker?lottery=${lottery.id}`, testId: `quick-cart-${lottery.id}` },
      ]}
    />
  );
}

// ─── Main export ─────────────────────────────────────────────────────────────
export default function AllLotteriesCard() {
  const { data: lotteryTypes, isLoading: lotteriesLoading } = useLotteryTypes();
  // Mesma fonte em tempo real do card especial (dados da Caixa), mesma
  // queryKey — cache compartilhado. Traz a reserva acumulada do especial
  // anual de cada modalidade, exibida como informação secundária no mesmo
  // padrão da Mega da Virada; fonte stale/indisponível nunca exibe reserva.
  const { data: latestAll } = useQuery({
    queryKey: ["/api/lotteries/latest-all"],
    queryFn: async (): Promise<LatestAllResponse> => {
      const r = await apiFetch("/api/lotteries/latest-all");
      if (!r.ok) return { lotteries: [], fetchedAt: new Date().toISOString(), inWindow: false };
      return r.json();
    },
    staleTime: 60_000,
    refetchInterval: 300_000,
  });
  const reserveByLottery = new Map(
    (latestAll?.lotteries ?? [])
      .filter((l) => l.available && !l.stale && l.specialPrizeReserve)
      .map((l) => [l.lotteryId, l.specialPrizeReserve as string]),
  );

  if (lotteriesLoading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {[...Array(6)].map((_, i) => <SkeletonCard key={i} />)}
      </div>
    );
  }

  if (!lotteryTypes || lotteryTypes.length === 0) {
    return (
      <div className="sk-card p-8 text-center">
        <Trophy className="h-8 w-8 mx-auto mb-3 text-muted-foreground" />
        <p className="text-sm mb-4 text-muted-foreground">Não foi possível carregar as modalidades</p>
        <button
          className="sk-btn-outline"
          onClick={() => window.location.reload()}
        >
          Tentar Novamente
        </button>
      </div>
    );
  }

  return (
    <div>
      {/* Cabeçalho da seção */}
      <div className="flex items-center justify-between gap-2 mb-4 px-1">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="sk-section-header__icon shrink-0">
            <Trophy className="h-4 w-4 text-amber-400" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-foreground truncate">Todas as Modalidades</h2>
            <p className="mt-0.5 text-xs text-muted-foreground truncate">
              Próximos sorteios · IA integrada
            </p>
          </div>
        </div>
        <span className="sk-section-header__badge shrink-0">
          {lotteryTypes.length} modalidades
        </span>
      </div>

      {/* Grid responsivo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {lotteryTypes.map((lottery) => (
          <SingleLotteryCard key={lottery.id} lottery={lottery} reserve={reserveByLottery.get(lottery.id) ?? null} />
        ))}
      </div>
    </div>
  );
}
