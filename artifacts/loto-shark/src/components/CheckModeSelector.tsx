import { Landmark, Ticket } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  alternativeMainTier,
  alternativeMainTierProbability,
  formatOneIn,
  getAlternativeRow,
  getAlternativeTable,
  type CheckMode,
} from "@workspace/lottery-engine";

export function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

interface CheckModeSelectorProps {
  lotteryId: string;
  /** Quantidade de dezenas do jogo (para mostrar a cotação da linha). */
  numbersCount: number | null;
  value: CheckMode;
  onChange: (mode: CheckMode) => void;
  ticketValue: number;
  onTicketValueChange: (value: number) => void;
}

const OPTIONS: Array<{
  value: CheckMode;
  title: string;
  description: string;
  icon: typeof Landmark;
}> = [
  {
    value: "official",
    title: "Oficial (Caixa)",
    description: "Prêmio pelo rateio oficial do concurso",
    icon: Landmark,
  },
  {
    value: "alternative",
    title: "Alternativa",
    description: "Prêmio pela tabela fixa da loteria alternativa",
    icon: Ticket,
  },
];

/**
 * Modo de conferência do jogo + cotação alternativa da quantidade de
 * dezenas escolhida. Só aparece nas modalidades com tabela alternativa
 * publicada. As cotações são para bilhete de R$ 1; o escalonamento proporcional
 * para outros valores é uma estimativa do motor e fica identificado na tela.
 */
export default function CheckModeSelector({
  lotteryId,
  numbersCount,
  value,
  onChange,
  ticketValue,
  onTicketValueChange,
}: CheckModeSelectorProps) {
  const table = getAlternativeTable(lotteryId);
  if (!table) return null;

  const row =
    numbersCount != null && Number.isInteger(numbersCount)
      ? getAlternativeRow(lotteryId, numbersCount)
      : undefined;
  const mainTier = row ? alternativeMainTier(row) : null;
  const mainProbability =
    row && numbersCount != null
      ? alternativeMainTierProbability(lotteryId, numbersCount)
      : null;
  const ticket = Number.isFinite(ticketValue) && ticketValue > 0 ? ticketValue : 1;

  return (
    <div>
      <Label className="flex items-center text-sm font-medium text-foreground mb-2">
        <Ticket className="h-4 w-4 mr-2 text-primary" />
        Conferência do jogo
      </Label>
      <div
        role="group"
        aria-label="Modo de conferência"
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
              data-testid={`check-mode-${option.value}`}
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
                <span className="mt-0.5 block text-sm text-muted-foreground">
                  {option.description}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {value === "alternative" && (
        <div className="mt-3 space-y-3">
          <div>
            <Label htmlFor="ticket-value" className="text-sm text-foreground">
              Valor do bilhete (R$)
            </Label>
            <Input
              id="ticket-value"
              type="number"
              min={1}
              max={row?.maxBet ?? 100}
              step="0.01"
              value={Number.isNaN(ticketValue) ? "" : ticketValue}
              onChange={(e) => onTicketValueChange(e.target.valueAsNumber)}
              className="bg-input border-border mt-1 max-w-[180px]"
              data-testid="ticket-value-input"
            />
            <p className="text-xs text-muted-foreground mt-1">
              Prêmio calculado proporcional ao bilhete (tabela é do bilhete
              de R$ 1,00) — a confirmar. Teto: premiação máxima da linha.
              {row ? ` Aposta máxima nesta linha: ${formatBRL(row.maxBet)}.` : ""}
            </p>
          </div>

          <div
            className="rounded-lg border border-border bg-muted/40 p-3 text-sm"
            data-testid="alternative-quotation"
          >
            {numbersCount == null || !Number.isInteger(numbersCount) ? (
              <p className="text-muted-foreground">
                Informe a quantidade de dezenas para ver a cotação
                alternativa (bilhete de R$ 1,00).
              </p>
            ) : !row ? (
              <p className="text-foreground">
                <span className="font-semibold">Sem cotação:</span> na
                alternativa não há linha para jogo de {numbersCount}{" "}
                dezenas — prêmio zero nesse modo. Linhas existentes:{" "}
                {table.rows.map((r) => r.numbers).join(", ")} dezenas.
              </p>
            ) : (
              <>
                <p className="font-semibold text-foreground">
                  Cotação alternativa — {row.numbers} dezenas (bilhete de
                  R$ 1,00)
                </p>
                <ul className="mt-1 space-y-0.5 text-foreground">
                  {Object.entries(row.tiers)
                    .map(([hits, amount]) => ({ hits: Number(hits), amount }))
                    .sort((a, b) => b.hits - a.hits)
                    .map(({ hits, amount }) => (
                      <li key={hits}>
                        {hits} acertos:{" "}
                        <span className="font-semibold">{formatBRL(amount)}</span>
                        {ticket !== 1 && (
                          <span className="text-muted-foreground">
                            {" "}
                            → {formatBRL(Math.min(amount * ticket, row.maxPrize))} no
                            seu bilhete
                          </span>
                        )}
                      </li>
                    ))}
                </ul>
                <p className="mt-1 text-muted-foreground">
                  Fora dessas faixas não paga nada — ex.: acerto parcial
                  fora da tabela é prêmio zero na alternativa.
                </p>
                {mainTier && mainProbability != null && mainProbability > 0 && (
                  <p className="mt-1 text-foreground">
                    Chance real da faixa principal ({mainTier.hits} acertos,{" "}
                    {formatBRL(mainTier.amount)}):{" "}
                    <span className="font-semibold">
                      {formatOneIn(mainProbability)}
                    </span>
                    . A construção do jogo não muda essa probabilidade.
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
