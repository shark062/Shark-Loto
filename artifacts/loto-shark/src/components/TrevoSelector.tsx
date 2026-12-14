import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

export default function TrevoSelector({
  value,
  onChange,
}: {
  value: number[];
  onChange: (next: number[]) => void;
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
              {trevo}
            </Button>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        {value.length}/6 selecionados. A aposta simples usa 2 trevos; selecionar mais gera as combinações correspondentes.
      </p>
    </div>
  );
}
