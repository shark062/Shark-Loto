import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Flame } from "lucide-react";
import { getLotteryRule } from "@workspace/lottery-engine";
import type { HeatmapCell } from "@/types/lottery";

/**
 * Mapa de calor — refatorado (Fase 4).
 *
 * Fonte dos dados: o motor estatístico (via GET /api/analysis/:type/heatmap
 * ou análise offline em cache). Cada célula carrega:
 * - cor pela escala NORMALIZADA (z-score: desvio em relação ao esperado,
 *   não só contagem bruta);
 * - janela recente ponderada (recentWeighted) e atraso (delay);
 * - anel âmbar nas dezenas atrasadas (visíveis de forma distinta das quentes);
 * - tooltip com todos os valores.
 * Grade correta por modalidade, vinda da regra do motor (Lotofácil 5×5,
 * Lotomania 10×10, Mega-Sena 10×6 etc.).
 */
interface HeatMapGridProps {
  cells: HeatmapCell[];
  maxNumbers: number;
  lotteryId?: string;
  isLoading?: boolean;
  onNumberClick?: (number: number) => void;
}

function heatStyle(cell: HeatmapCell | undefined): { background: string; border: string } {
  if (!cell) return { background: "color-mix(in srgb, var(--foreground) 6%, transparent)", border: "color-mix(in srgb, var(--foreground) 12%, transparent)" };
  // Escala divergente pelo z normalizado: -2σ (frio) → 0 (neutro) → +2σ (quente).
  // Cores via tokens --color-heat-* (index.css); a intensidade varia com o z.
  const h = cell.heat; // 0..1
  if (h >= 0.62) {
    const a = Math.round(Math.min(0.55 + (h - 0.62) * 1.0, 0.95) * 100);
    return { background: `color-mix(in srgb, var(--color-heat-hot) ${a}%, transparent)`, border: "var(--color-heat-hot-border)" };
  }
  if (h <= 0.38) {
    const a = Math.round(Math.min(0.55 + (0.38 - h) * 1.0, 0.95) * 100);
    return { background: `color-mix(in srgb, var(--color-heat-cold) ${a}%, transparent)`, border: "var(--color-heat-cold-border)" };
  }
  return { background: "color-mix(in srgb, var(--color-heat-overdue) 55%, transparent)", border: "var(--color-heat-overdue-border)" };
}

function cellTitle(cell: HeatmapCell | undefined, number: number): string {
  if (!cell) return `Número ${number.toString().padStart(2, "0")} — sem dados`;
  const dev = (cell.deviation * 100).toFixed(0);
  const sign = cell.deviation >= 0 ? "+" : "";
  return (
    `Número ${number.toString().padStart(2, "0")} — ${cell.frequency}x em ${cell.expected.toFixed(1)} esperados ` +
    `(desvio ${sign}${dev}%, z ${cell.z >= 0 ? "+" : ""}${cell.z.toFixed(1)}) • ` +
    `recente ponderado ${cell.recentWeighted} • atraso ${cell.delay} concurso(s)` +
    `${cell.overdue ? " • ATRASADA" : ""} • ${cell.temperature === "hot" ? "Quente" : cell.temperature === "warm" ? "Morna" : "Fria"}`
  );
}

export default function HeatMapGrid({
  cells,
  maxNumbers,
  lotteryId = "",
  isLoading,
  onNumberClick,
}: HeatMapGridProps) {
  const rule = getLotteryRule(lotteryId);
  const cols = rule?.gridCols ?? (maxNumbers <= 25 ? 5 : 10);
  const startNum = rule?.startNumber ?? 1;
  const byNumber = new Map(cells.map((c) => [c.number, c]));

  const hotCount = cells.filter((c) => c.temperature === "hot").length;
  const warmCount = cells.filter((c) => c.temperature === "warm").length;
  const coldCount = cells.filter((c) => c.temperature === "cold").length;
  const overdueCount = cells.filter((c) => c.overdue).length;

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-primary flex items-center">
            <Flame className="h-5 w-5 mr-2 text-destructive" />
            Carregando Mapa de Calor...
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div
            className="number-grid mb-4 mx-auto w-full"
            style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: "clamp(2px, 1vw, 6px)", maxWidth: "min(100%, 520px)" }}
          >
            {[...Array(maxNumbers || 25)].map((_, i) => (
              <div key={i} className="aspect-square bg-white/[0.07] rounded-lg animate-pulse" />
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full min-w-0 overflow-hidden" data-testid="heat-map-grid">
      <CardHeader>
        <CardTitle className="text-primary flex items-center gap-2">
          <Flame className="h-5 w-5 text-destructive" />
          Mapa de Calor dos Números
        </CardTitle>
        <p className="break-words text-xs font-normal leading-relaxed text-muted-foreground">
          Cor = desvio normalizado em relação ao esperado (z-score), não só contagem bruta.
          Anel âmbar = dezena atrasada. Passe o mouse (ou toque e segure) para ver os valores.
        </p>
      </CardHeader>
      <CardContent>
        <div
          className="number-grid mb-4 sm:mb-6 mx-auto w-full"
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gap: "clamp(2px, 1vw, 6px)",
            width: "100%",
            maxWidth: "min(100%, 680px)",
          }}
        >
          {Array.from({ length: maxNumbers }, (_, i) => {
            const number = i + startNum;
            const cell = byNumber.get(number);
            const style = heatStyle(cell);

            return (
              <button
                key={number}
                onClick={() => onNumberClick?.(number)}
                className="aspect-square relative rounded-full p-0 overflow-hidden shadow-sm hover:scale-105 transition-all duration-200 cursor-pointer"
                style={{
                  background: style.background,
                  border: `2px solid ${cell?.overdue ? "var(--color-heat-overdue)" : style.border}`,
                  boxShadow: cell?.overdue ? "0 0 0 2px color-mix(in srgb, var(--color-heat-overdue) 35%, transparent)" : undefined,
                }}
                title={cellTitle(cell, number)}
                data-testid={`number-${number}`}
                data-temperature={cell?.temperature || "cold"}
                data-overdue={cell?.overdue ? "true" : "false"}
              >
                <img
                  src={`/dezenas/dezena_${number.toString().padStart(2, "0")}.svg`}
                  alt={number.toString().padStart(2, "0")}
                  className="w-full h-full block"
                  draggable={false}
                />
                {cell && (
                  <span className="absolute bottom-0 inset-x-0 text-center text-[clamp(5px,1.4vw,9px)] leading-[1.1] font-bold text-white bg-black/55">
                    {cell.z >= 0 ? `+${cell.z.toFixed(1)}` : cell.z.toFixed(1)}σ
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap justify-center gap-x-3 gap-y-2 text-xs sm:text-sm">
          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-5 h-5 rounded-md bg-red-500/80 border border-red-400 text-[10px]">🔥</span>
            <span className="text-muted-foreground">Quentes ({hotCount})</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-5 h-5 rounded-md bg-yellow-500/80 border border-yellow-400 text-[10px]">♨️</span>
            <span className="text-muted-foreground">Mornos ({warmCount})</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-5 h-5 rounded-md bg-blue-500/80 border border-blue-400 text-[10px]">❄️</span>
            <span className="text-muted-foreground">Frios ({coldCount})</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-5 h-5 rounded-md border-2 border-amber-500 text-[10px]">◷</span>
            <span className="text-muted-foreground">Atrasadas ({overdueCount})</span>
          </div>
        </div>

        {cells.length > 0 && (
          <div className="mt-4 grid grid-cols-2 gap-2 text-center sm:grid-cols-4 sm:gap-3">
            <div className="min-w-0 rounded-xl border border-red-500/20 bg-red-500/10 p-2 sm:p-3">
              <div className="text-base sm:text-xl font-bold text-red-400">{hotCount}</div>
              <div className="mt-0.5 break-words text-[10px] text-muted-foreground sm:text-xs">Quentes</div>
            </div>
            <div className="min-w-0 rounded-xl border border-yellow-500/20 bg-yellow-500/10 p-2 sm:p-3">
              <div className="text-base sm:text-xl font-bold text-amber-400">{warmCount}</div>
              <div className="mt-0.5 break-words text-[10px] text-muted-foreground sm:text-xs">Mornos</div>
            </div>
            <div className="min-w-0 rounded-xl border border-blue-500/20 bg-blue-500/10 p-2 sm:p-3">
              <div className="text-base sm:text-xl font-bold text-primary">{coldCount}</div>
              <div className="mt-0.5 break-words text-[10px] text-muted-foreground sm:text-xs">Frios</div>
            </div>
            <div className="min-w-0 rounded-xl border border-amber-500/20 bg-amber-500/10 p-2 sm:p-3">
              <div className="text-base sm:text-xl font-bold text-amber-400">{overdueCount}</div>
              <div className="mt-0.5 break-words text-[10px] text-muted-foreground sm:text-xs">Atrasadas</div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
