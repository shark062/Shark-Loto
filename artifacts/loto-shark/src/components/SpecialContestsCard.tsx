import { useQuery } from "@tanstack/react-query";
import { Calendar, Clock, Target, ShoppingCart, Sparkles, Zap } from "lucide-react";
import { apiFetch } from "@/lib/queryClient";
import type { LatestAllResponse } from "@/lib/liveResults";
import {
  activeSpecialContests,
  countdownLabel,
  type UpcomingSpecial,
} from "@/lib/specialContests";
import LotteryIcon from "@/components/LotteryIcon";
import HomeLotteryCard, {
  useCountdown,
  formatCountdown,
} from "@/components/HomeLotteryCard";

/**
 * Seção "Concursos especiais" da Home: os especiais anuais da Caixa (Mega da
 * Virada, Lotofácil da Independência, Quina de São João e Dupla de Páscoa)
 * aparecem SOMENTE na temporada deles — janela de 45 dias antes do sorteio
 * até o dia seguinte. Fora de qualquer janela, a seção não existe na
 * dashboard. Dentro da janela, os dados são cruzados com a fonte de
 * resultados em tempo real (dados da Caixa): quando ela confirma o especial
 * como próximo concurso, o card mostra prêmio/data/número reais dela; sem
 * confirmação, vale a regra anual e o prêmio fica "a definir".
 *
 * O card é o MESMO componente visual dos cards de modalidade da Home
 * (HomeLotteryCard, compartilhado com AllLotteriesCard), parametrizado:
 * ícone em quadrado arredondado, nome + subtítulo, caixa de prêmio com
 * borda na cor da modalidade base, linha concurso/data + contagem
 * regressiva no mesmo formato e rodapé Gerar/Mapa/Carrinho. Nada de card
 * novo com cara diferente.
 */
function SpecialCard({ special }: { special: UpcomingSpecial }) {
  const {
    contest,
    drawDate,
    daysUntil,
    prizeEstimate,
    reserveEstimate,
    drawTime,
    contestNumber,
    isNext,
  } = special;

  // Contagem regressiva no mesmo formato dos cards normais (02d 01h 50m 03s),
  // mirando o horário oficial do sorteio quando conhecido (Mega da Virada
  // 2026: 01/01/2027 às 11h); senão, o horário típico (20:50).
  const drawDateTime = new Date(drawDate);
  const [drawHour, drawMinute] = (drawTime ?? "20:50").split(":").map(Number);
  drawDateTime.setHours(drawHour, drawMinute, 0, 0);
  const timeLeft = useCountdown(drawDateTime.toISOString());
  const hasCountdown =
    daysUntil >= 0 &&
    timeLeft &&
    (timeLeft.days > 0 || timeLeft.hours > 0 || timeLeft.minutes > 0 || timeLeft.seconds > 0);

  // Valor principal é sempre a estimativa oficial do especial; a reserva
  // acumulada é só informação secundária pequena sob o valor.
  const prizeLabel = "Prêmio Estimado";

  return (
    <HomeLotteryCard
      testId={`special-${contest.id}`}
      icon={<LotteryIcon lotteryId={contest.id === "mega-da-virada" ? "mega-da-virada" : contest.lotteryId} size={48} />}
      watermark={<LotteryIcon lotteryId={contest.id === "mega-da-virada" ? "mega-da-virada" : contest.lotteryId} size={72} />}
      title={contest.name}
      subtitle={
        <>
          
          {contest.baseName}&nbsp;·&nbsp;
          {drawDate.getDate()}
          {drawDate.getDate() === 1 ? "º" : ""} de{" "}
          {drawDate.toLocaleDateString("pt-BR", { month: "long" })}
        </>
      }
      badge={isNext ? (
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
      ) : undefined}
      prizeLabel={
        <>
          {prizeLabel}
          {prizeEstimate ? " (dados da Caixa)" : ""}
        </>
      }
      prizeValue={prizeEstimate}
      prizeFallback="a definir"
      prizeNote={
        reserveEstimate ? (
          <>Reserva acumulada: {reserveEstimate} (dados da Caixa)</>
        ) : undefined
      }
      prizeColor={contest.color}
      glowColor={`${contest.color}4d`}
      prizeTestId={`special-prize-${contest.id}`}
      footerLeft={
        <div className="flex items-center gap-2 text-[10.5px] leading-snug min-w-0" style={{ color: "rgba(244,247,255,0.92)" }}>
          <Calendar className="h-4 w-4 shrink-0" style={{ color: "rgba(226,232,255,0.85)" }} />
          <span className="min-w-0">
            {contestNumber ? `Concurso #${contestNumber} · ` : ""}
            {contestNumber ? "Sorteio" : "Sorteio previsto"}
            <br />
            {drawDate.toLocaleDateString("pt-BR", {
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
            })}
          </span>
        </div>
      }
      footerRight={
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <Clock className="h-4 w-4 shrink-0" style={{ color: "rgba(226,232,255,0.85)" }} />
          <span className="font-extrabold tabular-nums text-[12px] tracking-wide text-amber-400">
            {hasCountdown && timeLeft ? formatCountdown(timeLeft) : countdownLabel(daysUntil)}
          </span>
        </div>
      }
      actions={[
        { icon: <Zap className="h-[19px] w-[19px]" />, label: "Gerar", path: `/generator?lottery=${contest.lotteryId}`, testId: `special-generate-${contest.id}` },
        { icon: <Target className="h-[19px] w-[19px]" />, label: "Mapa", path: `/heat-map?lottery=${contest.lotteryId}`, testId: `special-heatmap-${contest.id}` },
        { icon: <ShoppingCart className="h-[19px] w-[19px]" />, label: "Carrinho", path: `/manual-picker?lottery=${contest.lotteryId}`, testId: `special-cart-${contest.id}` },
      ]}
    />
  );
}

export default function SpecialContestsCard() {
  // Mesma fonte/painel em tempo real dos resultados (dados da Caixa).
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

  const specials = activeSpecialContests(new Date(), latestAll?.lotteries);
  if (specials.length === 0) return null;

  return (
    <div>
      {/* Cabeçalho da seção — mesmo padrão de "Todas as Modalidades" */}
      <div className="flex items-center justify-between gap-2 mb-4 px-1">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="sk-section-header__icon shrink-0">
            <Sparkles className="h-4 w-4 text-amber-400" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-foreground truncate">Concursos especiais</h2>
            <p className="mt-0.5 text-xs text-muted-foreground truncate">
              Edições anuais da Caixa · prêmio não acumula
            </p>
          </div>
        </div>
        <span className="sk-section-header__badge shrink-0">
          {specials.length} {specials.length === 1 ? "especial" : "especiais"} em temporada
        </span>
      </div>

      {/* Grid responsivo — mesmo do grid de modalidades */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {specials.map((special) => (
          <SpecialCard key={special.contest.id} special={special} />
        ))}
      </div>

      <p className="mt-3 px-1 text-[11px] text-muted-foreground">
        Datas previstas pela época típica de cada especial — a Caixa confirma a data oficial
        perto do sorteio.
      </p>
    </div>
  );
}
