import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

export default function TrevoSelector({
  value,
  onChange,
  frequencies = [],
  numbersCount = null,
  drawsAnalyzed = 0,
}: {
  value: number[];
  onChange: (next: number[]) => void;
  frequencies?: Array<{ number: number; frequency: number; delay: number }>;
  numbersCount?: number | null;
  drawsAnalyzed?: number;
}) {
  const choose = (n: number, k: number) => {
    if (k < 0 || k > n) return 0;
    let result = 1;
    for (let i = 1; i <= Math.min(k, n - k); i++) result = (result * (n - Math.min(k, n - k) + i)) / i;
    return Math.round(result);
  };
  const betCount = numbersCount != null && numbersCount >= 6 && numbersCount <= 12 && value.length >= 2
    ? choose(numbersCount, 6) * choose(value.length, 2)
    : null;
  const toggle = (trevo: number) => {
    if (value.includes(trevo)) onChange(value.filter((n) => n !== trevo));
    else if (value.length < 6) onChange([...value, trevo].sort((a, b) => a - b));
  };

  return (
    <div className="space-y-2" data-testid="trevo-selector">
      <Label className="text-sm font-medium text-foreground">🍀 Escolha de 2 a 6 trevos (1 a 6)</Label>
      <div className="grid grid-cols-6 gap-2">
        {[1, 2, 3, 4, 5, 6].map((trevo) => {
          const selected = value.includes(trevo);
          const stats = frequencies.find((item) => item.number === trevo);
          return (
            <Button
              key={trevo}
              type="button"
              size="sm"
              variant={selected ? "default" : "outline"}
              aria-pressed={selected}
              onClick={() => toggle(trevo)}
              disabled={!selected && value.length >= 6}
              className="h-10"
            >
              <span className="flex flex-col leading-tight">
                <span>{trevo}</span>
                <span className="text-[9px] opacity-70">{stats ? `${stats.frequency}x · A${stats.delay}` : "—"}</span>
              </span>
            </Button>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        {value.length}/6 selecionados. A aposta simples usa 2 trevos; selecionar mais gera as combinações correspondentes.
        {drawsAnalyzed >= 2 ? ` Histórico: ${drawsAnalyzed} concursos recuperados. A = concursos desde a última aparição.` : " Histórico de trevos insuficiente na fonte (menos de 2 concursos); não trate a frequência como tendência."}
      </p>
      {betCount != null && (
        <p className="text-xs font-semibold text-foreground">
          {betCount.toLocaleString("pt-BR")} aposta(s) simples · {(betCount * 6).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
        </p>
      )}
    </div>
  );
}
