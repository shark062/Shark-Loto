import { Award, Crosshair } from "lucide-react";
import type { GameObjective } from "@workspace/lottery-engine";

interface ObjectiveSelectorProps {
  value: GameObjective;
  onChange: (objective: GameObjective) => void;
  /** Versão enxuta (sem descrições longas), ex.: card de backtest. */
  compact?: boolean;
}

const OPTIONS: Array<{
  value: GameObjective;
  title: string;
  description: string;
  icon: typeof Award;
}> = [
  {
    value: "faixas",
    title: "Faixas",
    description: "Mirar as faixas de prêmio",
    icon: Award,
  },
  {
    value: "cravar",
    title: "Cravar",
    description: "Mirar o prêmio máximo com dezenas extras",
    icon: Crosshair,
  },
];

/**
 * Seletor de objetivo do jogo (faixas × cravar). Só muda o objetivo:
 * nunca preenche nem altera os campos de dezenas/jogos.
 */
export default function ObjectiveSelector({
  value,
  onChange,
  compact = false,
}: ObjectiveSelectorProps) {
  return (
    <div
      role="group"
      aria-label="Objetivo do jogo"
      className="grid grid-cols-1 gap-2 sm:grid-cols-2"
    >
      {OPTIONS.map((option) => {
        const selected = value === option.value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            data-testid={`objective-${option.value}`}
            onClick={() => onChange(option.value)}
            className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
              selected
                ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary"
                : "border-border bg-transparent text-muted-foreground hover:border-primary/50 hover:text-foreground"
            }`}
          >
            <span
              className={`mt-0.5 shrink-0 rounded-full p-1.5 ${
                selected ? "bg-primary/20 text-primary" : "bg-muted text-muted-foreground"
              }`}
            >
              <Icon className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-2 font-semibold text-foreground">
                {option.title}
                {selected && (
                  <span className="text-xs font-normal text-primary">selecionado</span>
                )}
              </span>
              {!compact && (
                <span className="mt-0.5 block text-sm text-muted-foreground">
                  {option.description}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
