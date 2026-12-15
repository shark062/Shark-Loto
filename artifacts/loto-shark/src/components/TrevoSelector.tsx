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
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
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
              className={`group relative !h-auto min-h-[76px] flex-col gap-1 rounded-2xl border bg-slate-950/70 px-2 py-2 text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,.08)] transition-all hover:border-cyan-300/70 hover:bg-slate-900/90 ${selected ? "!border-cyan-300 ring-1 ring-cyan-300/50 shadow-[0_0_14px_rgba(34,211,238,.22)]" : "border-slate-700/80"}`}
            >
              <span className="relative flex h-10 w-10 items-center justify-center rounded-full border border-cyan-300/40 bg-gradient-to-br from-slate-800 via-slate-950 to-slate-900 shadow-[0_0_10px_rgba(34,211,238,.12)]">
                <svg viewBox="0 0 48 48" className="h-8 w-8 overflow-visible" aria-hidden="true">
                  <g fill="#18D957" stroke="#8CFF65" strokeWidth="1.1" style={{ filter: "drop-shadow(0 0 3px rgba(35,255,90,.7))" }}>
                    <ellipse cx="18" cy="16" rx="6.2" ry="8.2" transform="rotate(-38 18 16)" />
                    <ellipse cx="30" cy="16" rx="6.2" ry="8.2" transform="rotate(38 30 16)" />
                    <ellipse cx="18" cy="27" rx="6.2" ry="8.2" transform="rotate(38 18 27)" />
                    <ellipse cx="30" cy="27" rx="6.2" ry="8.2" transform="rotate(-38 30 27)" />
                  </g>
                  <path d="M24 24 C22 32 28 36 20 43" fill="none" stroke="#9BFF42" strokeWidth="2.3" strokeLinecap="round" />
                </svg>
                <span className="absolute inset-0 flex items-center justify-center text-sm font-black text-white drop-shadow-[0_1px_3px_rgba(0,0,0,.95)]">{trevo}</span>
              </span>
              <span className="text-[10px] font-semibold leading-none text-slate-200">{stats ? `${stats.frequency}x · A${stats.delay}` : "—"}</span>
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
