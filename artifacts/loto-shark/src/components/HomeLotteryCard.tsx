import { useState, useEffect, type CSSProperties, type ReactNode } from "react";
import { useLocation } from "wouter";
import { Calendar } from "lucide-react";

/**
 * Card visual ÚNICO da dashboard inicial (Home) — usado tanto pelos cards de
 * modalidade (AllLotteriesCard) quanto pelos concursos especiais
 * (SpecialContestsCard), parametrizado.
 *
 * Aparência exata da imagem de demonstração aprovada pelo Alex (2026-12-12):
 * vidro escuro translúcido (glassmorphism) com reflexo diagonal, bordas
 * arredondadas com glow neon na cor da modalidade e cantos com luz mais
 * intensa; ícone trevo oficial 4D grande com glow; nome + subtítulo; badge
 * PRÓXIMO verde com raio; caixa interna de prêmio com borda sutil, marca
 * d'água do trevo à direita, calendário + rótulo, valor grande na cor da
 * modalidade e linha de reserva; faixa inferior com concurso/data, divisor
 * vertical e contagem regressiva amarela; rodapé Gerar/Mapa/Carrinho com
 * fundo levemente mais claro. Nada de card com cara diferente.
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
  /** Marca d'água do trevo à direita da caixa de prêmio. */
  watermark?: ReactNode;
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
  watermark,
  footerLeft,
  footerRight,
  actions,
  isLive,
}: HomeLotteryCardProps) {
  const [, setLocation] = useLocation();
  const hasPrize = prizeValue !== null;

  return (
    <div
      className={`sk-card sk-home-card transition-all duration-200${isLive ? " sk-card--live" : ""}`}
      data-testid={testId}
      style={
        {
          "--sk-accent": prizeColor,
          "--sk-glow": glowColor,
        } as CSSProperties
      }
    >
      <div className="sk-home-card__content">
        {/* ── Topo: identidade ──────────────────────────────────────── */}
        <div className="px-3.5 pt-3 pb-2.5">
          <div className="flex items-center gap-2.5 mb-2.5">
            {/* Ícone trevo oficial 4D grande, com glow */}
            <div className="sk-avatar sk-home-card__avatar">
              {icon}
            </div>

            {/* Nome + subtítulo */}
            <div className="flex-1 min-w-0">
              <h3
                className="sk-home-card__title"
                data-testid={titleTestId}
              >
                {title}
              </h3>
              <p className="sk-home-card__subtitle">
                {subtitle}
              </p>
            </div>

            {badge}
          </div>

          {/* ── Prêmio ──────────────────────────────────────────────── */}
          <div className="sk-home-card__prize rounded-[13px] px-3 py-2.5 mb-2">
            {watermark ? (
              <div className="sk-home-card__watermark" aria-hidden="true">
                {watermark}
              </div>
            ) : null}
            <p className="sk-home-card__prize-label">
              <Calendar className="h-3.5 w-3.5 shrink-0" />
              <span>{prizeLabel}</span>
            </p>
            <p
              className="sk-home-card__prize-value"
              style={{
                color: hasPrize ? prizeColor : "rgba(226,232,255,0.55)",
                fontSize: hasPrize ? "clamp(1.32rem, 6.3vw, 1.78rem)" : "1rem",
                textShadow: hasPrize ? `0 0 26px ${glowColor}` : "none",
              }}
              data-testid={prizeTestId}
            >
              {hasPrize ? prizeValue : prizeFallback}
            </p>
            {/* Linha secundária sempre presente (reserva ou espaço reservado):
                todos os cards — especiais e normais — com a mesma altura e o
                mesmo conjunto de informações, sem inventar valor. */}
            <p className="sk-home-card__prize-note">
              {prizeNote ?? "\u00A0"}
            </p>
          </div>

          {/* ── Concurso/data + Countdown ───────────────────────────── */}
          <div className="sk-home-card__strip">
            <div className="min-w-0 flex-1">{footerLeft ?? null}</div>
            <div className="sk-home-card__divider" aria-hidden="true" />
            <div className="shrink-0">{footerRight ?? null}</div>
          </div>
        </div>

        {/* ── Ações ─────────────────────────────────────────────────── */}
        <div className="sk-home-card__actions flex overflow-hidden">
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
    </div>
  );
}
