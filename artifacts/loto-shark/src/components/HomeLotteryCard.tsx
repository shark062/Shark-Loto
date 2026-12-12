import { useState, useEffect, type ReactNode } from "react";
import { useLocation } from "wouter";

/**
 * Card visual ÚNICO da dashboard inicial (Home) — usado tanto pelos cards de
 * modalidade (AllLotteriesCard) quanto pelos concursos especiais
 * (SpecialContestsCard), parametrizado. É o padrão que o Alex definiu:
 * card escuro arredondado (sk-card), ícone em quadrado arredondado
 * (sk-avatar) à esquerda, nome em destaque + subtítulo, caixa interna de
 * prêmio com borda na cor da modalidade (rótulo pequeno + valor grande
 * colorido), linha concurso/data + contagem regressiva amarela e rodapé
 * com as três ações Gerar/Mapa/Carrinho. Nada de card com cara diferente.
 */

// ─── Countdown hook (compartilhado) ──────────────────────────────────────────
export function useCountdown(drawDate?: string) {
  const [timeLeft, setTimeLeft] = useState<{
    days: number; hours: number; minutes: number; seconds: number;
  } | null>(null);

  useEffect(() => {
    if (!drawDate) return;
    const target = new Date(drawDate).getTime();
    const tick = () => {
      const diff = Math.max(0, target - Date.now());
      setTimeLeft({
        days:    Math.floor(diff / 86400000),
        hours:   Math.floor((diff % 86400000) / 3600000),
        minutes: Math.floor((diff % 3600000) / 60000),
        seconds: Math.floor((diff % 60000) / 1000),
      });
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [drawDate]);

  return timeLeft;
}

export function formatCountdown(timeLeft: {
  days: number; hours: number; minutes: number; seconds: number;
}): string {
  return `${String(timeLeft.days).padStart(2, "0")}d\u00A0${String(timeLeft.hours).padStart(2, "0")}h\u00A0${String(timeLeft.minutes).padStart(2, "0")}m\u00A0${String(timeLeft.seconds).padStart(2, "0")}s`;
}

export interface HomeLotteryCardAction {
  icon: ReactNode;
  label: string;
  path: string;
  testId: string;
}

export interface HomeLotteryCardProps {
  testId: string;
  icon: ReactNode;
  title: string;
  titleTestId?: string;
  subtitle: ReactNode;
  /** Badge no canto superior direito (ex.: AO VIVO, PRÓXIMO). */
  badge?: ReactNode;
  /** Rótulo da caixa de prêmio (ex.: "Prêmio Estimado", "Reserva acumulada"). */
  prizeLabel: ReactNode;
  /** Valor formatado do prêmio; null = sem valor (exibe prizeFallback). */
  prizeValue: string | null;
  prizeFallback: string;
  prizeColor: string;
  glowColor: string;
  prizeTestId?: string;
  /** Informação secundária pequena sob o valor (ex.: reserva acumulada). */
  prizeNote?: ReactNode;
  /** Linha inferior esquerda (concurso/data). */
  footerLeft?: ReactNode;
  /** Linha inferior direita (contagem regressiva / ao vivo). */
  footerRight?: ReactNode;
  actions: HomeLotteryCardAction[];
  isLive?: boolean;
}

export default function HomeLotteryCard({
  testId,
  icon,
  title,
  titleTestId,
  subtitle,
  badge,
  prizeLabel,
  prizeValue,
  prizeFallback,
  prizeColor,
  glowColor,
  prizeTestId,
  prizeNote,
  footerLeft,
  footerRight,
  actions,
  isLive,
}: HomeLotteryCardProps) {
  const [, setLocation] = useLocation();
  const hasPrize = prizeValue !== null;

  return (
    <div
      className={`sk-card transition-all duration-200${isLive ? " sk-card--live" : ""}`}
      data-testid={testId}
    >
      {/* ── Topo: identidade ──────────────────────────────────────────── */}
      <div className="p-4 pb-3">
        <div className="flex items-center gap-3 mb-3">
          {/* Ícone da modalidade */}
          <div className="sk-avatar">
            {icon}
          </div>

          {/* Nome + subtítulo */}
          <div className="flex-1 min-w-0">
            <h3
              className="text-base font-bold leading-tight truncate text-foreground"
              data-testid={titleTestId}
            >
              {title}
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {subtitle}
            </p>
          </div>

          {badge}
        </div>

        {/* ── Prêmio ────────────────────────────────────────────────── */}
        <div
          className="rounded-xl px-4 py-3 mb-3"
          style={{
            background: hasPrize ? "color-mix(in srgb, var(--card) 70%, transparent)" : "color-mix(in srgb, var(--foreground) 5%, transparent)",
            border: hasPrize ? `1px solid ${glowColor}` : "1px solid color-mix(in srgb, var(--foreground) 8%, transparent)",
          }}
        >
          <p className="text-muted-foreground" style={{ fontSize: "0.65rem", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: "4px", fontWeight: 500 }}>
            {prizeLabel}
          </p>
          <p
            className="font-black tracking-tight leading-none"
            style={{
              color: hasPrize ? prizeColor : "var(--muted-foreground)",
              fontSize: hasPrize ? "1.35rem" : "0.95rem",
              textShadow: hasPrize ? `0 0 20px ${glowColor}` : "none",
            }}
            data-testid={prizeTestId}
          >
            {hasPrize ? prizeValue : prizeFallback}
          </p>
          {/* Linha secundária sempre presente (reserva ou espaço reservado):
              todos os cards — especiais e normais — com a mesma altura e o
              mesmo conjunto de informações, sem inventar valor. */}
          <p className="text-muted-foreground" style={{ fontSize: "0.75rem", marginTop: "6px" }}>
            {prizeNote ?? "\u00A0"}
          </p>
        </div>

        {/* ── Concurso/data + Countdown ─────────────────────────────── */}
        <div className="flex items-center justify-between gap-2 min-h-[20px]">
          <div className="min-w-0 flex-1">{footerLeft ?? null}</div>
          <div className="shrink-0">{footerRight ?? null}</div>
        </div>
      </div>

      {/* ── Ações ─────────────────────────────────────────────────────── */}
      <div
        className="flex overflow-hidden"
        style={{ borderTop: "1px solid color-mix(in srgb, var(--foreground) 8%, transparent)", marginTop: "4px" }}
      >
        {actions.map(({ icon, label, path, testId: actionTestId }) => (
          <button
            key={label}
            className="sk-action-btn"
            onClick={() => setLocation(path)}
            data-testid={actionTestId}
          >
            {icon}
            <span>{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
