import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LUCKY_MONTHS, TIMEMANIA_TEAMS, hasSpecialChoice } from "@/lib/specialChoice";

/**
 * Seletor da escolha especial (etapa 2 do prêmio): time do coração na
 * Timemania, mês da sorte no Dia de Sorte. Nas demais modalidades não
 * renderiza nada. A escolha é opcional, mas sem ela a faixa de time/mês
 * não entra na conferência — o texto abaixo deixa isso claro.
 */
export default function SpecialChoiceSelector({
  lotteryId,
  value,
  onChange,
}: {
  lotteryId: string | undefined | null;
  value: string;
  onChange: (value: string) => void;
}) {
  if (!hasSpecialChoice(lotteryId)) return null;
  const isTeam = lotteryId === "timemania";
  const options = isTeam ? TIMEMANIA_TEAMS : LUCKY_MONTHS;
  return (
    <div>
      <Label className="flex items-center text-sm font-medium text-foreground mb-2">
        {isTeam ? "⚽ Time do Coração" : "🍀 Mês da Sorte"}
      </Label>
      <Select value={value || undefined} onValueChange={onChange}>
        <SelectTrigger className="w-full" data-testid="special-choice-select">
          <SelectValue placeholder={isTeam ? "Selecione seu time" : "Selecione o mês"} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground mt-2">
        {isTeam
          ? "Se o seu time for o sorteado, o prêmio do Time do Coração entra na conferência. Sem escolher, essa faixa fica de fora."
          : "Se o seu mês for o sorteado, o prêmio do Mês da Sorte entra na conferência. Sem escolher, essa faixa fica de fora."}
      </p>
    </div>
  );
}
