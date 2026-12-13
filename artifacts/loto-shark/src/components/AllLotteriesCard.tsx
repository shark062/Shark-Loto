import { useLotteryTypes, useNextDrawInfo, useAlternativeDrawInfo } from "@/hooks/useLotteryData";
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
  megasena:   { prizeColor: "#00e67a", glowColor: "rgba(0,230,122,0.35)"  },
  lotofacil:  { prizeColor: "#a855f7", glowColor: "rgba(168,85,247,0.35)" },
  quina:      { prizeColor: "#fbbf24", glowColor: "rgba(251,191,36,0.3)"  },
  lotomania:  { prizeColor: "#f472b6", glowColor: "rgba(244,114,182,0.3)" },
  duplasena:  { prizeColor: "#fb923c", glowColor: "rgba(251,146,60,0.3)"  },
  timemania:  { prizeColor: "#f87171", glowColor: "rgba(248,113,113,0.3)" },
  diadesorte: { prizeColor: "#4ade80", glowColor: "rgba(74,222,128,0.3)"  },
  supersete:  { prizeColor: "#ff6b6b", glowColor: "rgba(255,107,107,0.3)"},
  // Modalidades alternativas: identidade cromática própria, mantendo o card compartilhado.
  super6:      { prizeColor: "#38bdf8", glowColor: "rgba(56,189,248,0.35)" },
  super5:      { prizeColor: "#fb923c", glowColor: "rgba(251,146,60,0.35)" },
  lotinha:     { prizeColor: "#a3e635", glowColor: "rgba(163,230,53,0.32)" },
  chispaloto:  { prizeColor: "#e879f9", glowColor: "rgba(232,121,249,0.35)" },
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
function SingleLotteryCard({ lottery, reserve, isAlternative = false }: { lottery: LotteryType; reserve?: string | null; isAlternative?: boolean }) {
  const { data: nextDraw, isLoading: nextDrawLoading } = useNextDrawInfo(isAlternative ? undefined : lottery.id);
  const { data: alternativeInfo, isLoading: alternativeLoading } = useAlternativeDrawInfo(isAlternative ? lottery.id : undefined);
  const isLoading = isAlternative ? alternativeLoading : nextDrawLoading;
  const cfg = getCfg(lottery.id);

  const drawDate = (() => {
    if (isAlternative) return alternativeInfo?.drawDate ?? undefined;
    const apiDate   = nextDraw?.drawDate;
    const localDate = getLocalDrawDate(lottery.id) ?? undefined;
    if (apiDate && new Date(apiDate) > new Date()) return apiDate;
    return localDate;
  })();

  const timeLeft = useCountdown(drawDate);
  const prize    = formatPrize(nextDraw?.estimatedPrize);
  const hasPrize = prize !== "—";
  const isLive   = !isAlternative && !!(nextDraw as any)?.isLive;
  const displayedPrize = isAlternative ? alternativeInfo?.prizeDisplay ?? null : hasPrize ? prize : null;

  const hasCountdown =
    timeLeft &&
    (timeLeft.days > 0 || timeLeft.hours > 0 || timeLeft.minutes > 0 || timeLeft.seconds > 0);

  if (isLoading) return <SkeletonCard />;

  return (
    <HomeLotteryCard
      testId={`lottery-card-${lottery.id}`}
      icon={<LotteryIcon lotteryId={lottery.id} size={48} />}
      watermark={<LotteryIcon lotteryId={lottery.id} size={72} />}
      title={lottery.displayName}
      titleTestId={`lottery-name-${lottery.id}`}
      subtitle={isAlternative
        ? alternativeInfo?.minNumbers != null && alternativeInfo.maxNumbers != null && alternativeInfo.totalNumbers != null
          ? <>{alternativeInfo.minNumbers}–{alternativeInfo.maxNumbers} números&nbsp;·&nbsp;{alternativeInfo.totalNumbers} disponíveis</>
          : "Modalidade alternativa"
        : <>{lottery.minNumbers}–{lottery.maxNumbers} números&nbsp;·&nbsp;{lottery.totalNumbers} disponíveis</>}
      badge={isLive ? (
        <div className="flex items-center gap-1 rounded-full px-2.5 py-1 shrink-0 bg-red-500/20 border border-red-500/50">
          <Radio className="h-3 w-3 animate-pulse text-red-400" />
          <span className="text-red-400" style={{ fontSize: "0.6rem", fontWeight: 700, letterSpacing: "0.08em" }}>LIVE</span>
        </div>
      ) : (
        // Mesmo badge "PRÓXIMO" verde do card da Mega da Virada (foto do Alex)
        <div
          className="flex items-center gap-1 rounded-full px-2.5 py-1 shrink-0"
          style={{
            background: "linear-gradient(150deg, rgba(6,60,40,0.85), rgba(4,32,24,0.9))",
            border: "1px solid #34d399",
            boxShadow: "0 0 16px rgba(52,211,153,0.45), inset 0 1px 0 rgba(255,255,255,0.25)",
          }}
        >
          <Sparkles className="h-3.5 w-3.5" style={{ color: "#34d399" }} />
          <span style={{ color: "#34d399", fontSize: "0.66rem", fontWeight: 800, letterSpacing: "0.08em" }}>PRÓXIMO</span>
        </div>
      )}
      prizeLabel={isAlternative ? "Prêmio máximo por modalidade" : <>Prêmio Estimado{hasPrize ? " (dados da Caixa)" : ""}</>}
      prizeValue={displayedPrize}
      prizeFallback={isAlternative ? "Cotação indisponível" : "Consulte a Caixa"}
      prizeColor={cfg.prizeColor}
      glowColor={cfg.glowColor}
      prizeNote={isAlternative && alternativeInfo
        ? alternativeInfo.minimumBet != null
          ? <>Aposta desde {formatPrize(alternativeInfo.minimumBet)} · limite por modalidade/cliente</>
          : "Limite por modalidade/cliente"
        : reserve ? <>Reserva acumulada: {reserve} (dados da Caixa)</> : undefined
      }
      prizeTestId={`lottery-prize-${lottery.id}`}
      isLive={isLive}
      footerLeft={isAlternative ? alternativeInfo ? (
        <div className="flex items-center gap-2 text-[10.5px] leading-snug min-w-0" style={{ color: "rgba(244,247,255,0.92)" }}>
          <Calendar className="h-4 w-4 shrink-0" style={{ color: "rgba(226,232,255,0.85)" }} />
          <span className="min-w-0">
            Concurso #{alternativeInfo.contestNumber}
            <br />
            {drawDate ? new Date(drawDate).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "Data não confirmada"}
            {alternativeInfo.drawTime ? ` · ${alternativeInfo.drawTime}` : ""}
          </span>
        </div>
      ) : (
        <span className="text-[10.5px] leading-snug" style={{ color: "rgba(244,247,255,0.75)" }}>Concurso indisponível na fonte</span>
      ) : drawDate ? (
        <div className="flex items-center gap-2 text-[10.5px] leading-snug min-w-0" style={{ color: "rgba(244,247,255,0.92)" }}>
          <Calendar className="h-4 w-4 shrink-0" style={{ color: "rgba(226,232,255,0.85)" }} />
          <span className="min-w-0">
            {nextDraw?.contestNumber ? `Concurso #${nextDraw.contestNumber} · ` : ""}
            {nextDraw?.contestNumber ? "Sorteio" : "Sorteio previsto"}
            <br />
            {new Date(drawDate).toLocaleDateString("pt-BR", {
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
            })}
          </span>
        </div>
      ) : undefined}
      footerRight={isAlternative && !drawDate ? (
        <span className="font-bold text-[11px] text-amber-400">Contagem indisponível</span>
      ) : isLive ? (
        <span className="animate-pulse font-bold text-xs text-red-400">
          ● Sorteando agora
        </span>
      ) : (
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <Clock className="h-4 w-4 shrink-0" style={{ color: "rgba(226,232,255,0.85)" }} />
          <span className="font-extrabold tabular-nums text-[12px] tracking-wide text-amber-400">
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
        { icon: <Zap className="h-[19px] w-[19px]" />, label: "Gerar", path: `/generator?lottery=${lottery.id}`, testId: `quick-generate-${lottery.id}` },
        { icon: <Target className="h-[19px] w-[19px]" />, label: "Mapa", path: `/heat-map?lottery=${lottery.id}`, testId: `quick-heatmap-${lottery.id}` },
        { icon: <ShoppingCart className="h-[19px] w-[19px]" />, label: "Carrinho", path: `/manual-picker?lottery=${lottery.id}`, testId: `quick-cart-${lottery.id}` },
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
  // ALL_LOTTERY_RULES já inclui as quatro modalidades alternativas.
  // Nesta seção elas são renderizadas abaixo, em uma lista separada; filtra-as
  // aqui para impedir cards duplicados.
  const alternativeIds = new Set(["super6", "super5", "lotinha", "chispaloto"]);
  const standardLotteryTypes = (lotteryTypes ?? []).filter((lottery) => !alternativeIds.has(lottery.id));

  const reserveByLottery = new Map(
    (latestAll?.lotteries ?? [])
      .filter((l) => l.available && !l.stale && l.specialPrizeReserve)
      .map((l) => [l.lotteryId, l.specialPrizeReserve as string]),
  );

  if (lotteriesLoading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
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

  const alternativeLotteries: LotteryType[] = [
    { id: "super6", name: "super6", displayName: "Super 6", emoji: "🎯", minNumbers: 0, maxNumbers: 0, totalNumbers: 0, drawDays: [], drawTime: "", isActive: true },
    { id: "super5", name: "super5", displayName: "Super 5", emoji: "⭐", minNumbers: 0, maxNumbers: 0, totalNumbers: 0, drawDays: [], drawTime: "", isActive: true },
    { id: "lotinha", name: "lotinha", displayName: "Lotinha", emoji: "🍀", minNumbers: 0, maxNumbers: 0, totalNumbers: 0, drawDays: [], drawTime: "", isActive: true },
    { id: "chispaloto", name: "chispaloto", displayName: "Chispaloto", emoji: "✨", minNumbers: 0, maxNumbers: 0, totalNumbers: 0, drawDays: [], drawTime: "", isActive: true },
  ];

  return (
    <div>
      {/* Cabeçalho da seção */}
      <div className="sk-topbar mb-5">
        <div className="sk-topbar__main">
          <Trophy className="h-7 w-7 shrink-0 text-amber-400" style={{ filter: "drop-shadow(0 0 10px rgba(251,191,36,0.65))" }} />
          <div className="min-w-0">
            <h2 className="text-base font-bold text-white truncate leading-tight">Todas as Modalidades</h2>
            <p className="mt-0.5 text-xs truncate" style={{ color: "rgba(203,213,255,0.75)" }}>
              Próximos sorteios · IA integrada
            </p>
          </div>
        </div>
        <span className="sk-topbar__selector">
          {standardLotteryTypes.length + alternativeLotteries.length} modalidades
        </span>
      </div>

      {/* Grid responsivo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {standardLotteryTypes.map((lottery) => (
          <SingleLotteryCard key={lottery.id} lottery={lottery} reserve={reserveByLottery.get(lottery.id) ?? null} />
        ))}
        {alternativeLotteries.map((lottery) => (
          <SingleLotteryCard key={lottery.id} lottery={lottery} isAlternative />
        ))}
      </div>
    </div>
  );
}
