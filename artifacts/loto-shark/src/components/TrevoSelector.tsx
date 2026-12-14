import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

export default function TrevoSelector({
  value,
  onChange,
  frequencies = [],
}: {
  value: number[];
  onChange: (next: number[]) => void;
  frequencies?: Array<{ number: number; frequency: number; delay: number }>;
}) {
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
                <span className="text-[9px] opacity-70">{stats ? `${stats.frequency}x` : "—"}</span>
              </span>
            </Button>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        {value.length}/6 selecionados. A aposta simples usa 2 trevos; selecionar mais gera as combinações correspondentes.
        {frequencies.length > 0 ? " O número abaixo de cada trevo mostra quantas vezes saiu no histórico recuperado." : " Frequência histórica indisponível na fonte no momento."}
      </p>
    </div>
  );
}
