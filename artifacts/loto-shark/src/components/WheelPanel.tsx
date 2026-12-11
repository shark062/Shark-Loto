import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { formatBRL } from "@/components/CheckModeSelector";
import {
  buildWheel,
  formatOneIn,
  getAlternativeTable,
  getLotteryRule,
  wheelConditionProbability,
  wheelGuaranteeText,
  type CheckMode,
  type WheelResult,
} from "@workspace/lottery-engine";
import { Grid3x3, Loader2, Save, Trash2 } from "lucide-react";

interface WheelPanelProps {
  lotteryId: string;
  checkMode: CheckMode;
  ticketValue: number;
  isAuthenticated: boolean;
  onSaved: () => void;
}

/**
 * Fechamento (wheeling): o usuário escolhe o grupo de dezenas e a
 * garantia; o conjunto de jogos de tamanho padrão é montado com
 * cobertura matemática verificada por exaustão. Honestidade na tela:
 * fechamento organiza cobertura, não aumenta a chance do sorteio.
 */
export default function WheelPanel({
  lotteryId,
  checkMode,
  ticketValue,
  isAuthenticated,
  onSaved,
}: WheelPanelProps) {
  const rule = getLotteryRule(lotteryId);
  const { toast } = useToast();
  const [pool, setPool] = useState<number[]>([]);
  const [conditionHits, setConditionHits] = useState<number | "">("");
  const [guaranteeHits, setGuaranteeHits] = useState<number | "">("");
  const [maxGames, setMaxGames] = useState(30);
  const [pricePerGame, setPricePerGame] = useState(1);
  const [result, setResult] = useState<WheelResult | null>(null);
  const [building, setBuilding] = useState(false);
  const [saving, setSaving] = useState(false);

  const numbers = useMemo(() => {
    if (!rule) return [];
    return Array.from(
      { length: rule.totalNumbers },
      (_, i) => rule.startNumber + i,
    );
  }, [rule]);

  if (!rule || rule.id === "supersete" || rule.id === "lotomania") {
    return (
      <p className="text-sm text-muted-foreground">
        Fechamento não se aplica a esta modalidade (formato sem grupo de
        dezenas para cobrir). Escolha outra modalidade, ex.: Lotofácil.
      </p>
    );
  }

  const gameSize = rule.minNumbers;
  const condition =
    conditionHits === "" ? Math.min(rule.drawCount, pool.length) : conditionHits;
  const guarantee =
    guaranteeHits === "" ? Math.max(1, gameSize - 2) : guaranteeHits;
  const unitPrice =
    checkMode === "alternative"
      ? Number.isFinite(ticketValue) && ticketValue > 0
        ? ticketValue
        : 1
      : Number.isFinite(pricePerGame) && pricePerGame > 0
        ? pricePerGame
        : 1;

  const toggle = (n: number) => {
    setResult(null);
    setPool((prev) =>
      prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n].sort((a, b) => a - b),
    );
  };

  const build = () => {
    setBuilding(true);
    // Deixa a tela respirar antes do cálculo (grupo grande leva ~1s).
    setTimeout(() => {
      const built = buildWheel({
        pool,
        gameSize,
        guaranteeHits: guarantee,
        conditionHits: condition,
        maxGames: Math.min(Math.max(maxGames || 1, 1), 100),
      });
      setBuilding(false);
      if ("error" in built) {
        setResult(null);
        toast({
          title: "Não deu para montar o fechamento",
          description: built.error,
          variant: "destructive",
        });
        return;
      }
      setResult(built);
    }, 30);
  };

  const save = async () => {
    if (!result) return;
    if (!isAuthenticated) {
      toast({
        title: "Faça login para salvar",
        description: "O fechamento é salvo na sua conta para conferência automática.",
        variant: "destructive",
      });
      return;
    }
    setSaving(true);
    try {
      for (const game of result.games) {
        await apiRequest("POST", "/api/user/games", {
          lotteryId,
          selectedNumbers: game,
          strategy: "fechamento",
          reasoning:
            `Fechamento: grupo de ${result.pool.length} dezenas, garantia ` +
            `${result.deliveredGuarantee}+ se ${result.conditionHits} sorteadas ` +
            `caírem no grupo (${result.games.length} jogos).`,
          ...(checkMode === "alternative" && getAlternativeTable(lotteryId)
            ? { checkMode: "alternative", ticketValue: unitPrice }
            : {}),
        });
      }
      toast({
        title: "Fechamento salvo!",
        description: `${result.games.length} jogos salvos para conferência automática.`,
      });
      onSaved();
    } catch {
      toast({
        title: "Erro ao salvar",
        description: "Não foi possível salvar todos os jogos do fechamento.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const conditionProbability =
    result != null
      ? wheelConditionProbability(rule, result.pool.length, result.conditionHits)
      : null;

  return (
    <div className="space-y-4" data-testid="wheel-panel">
      <p className="text-sm text-muted-foreground">
        Escolha um grupo de dezenas. O sistema monta jogos de {gameSize}{" "}
        dezenas com <strong>cobertura matemática</strong>: se a condição
        acontecer, a garantia é certa — verificada em todas as combinações.
        Fechamento <strong>não aumenta a chance</strong> de as sorteadas
        caírem no grupo; ele organiza a cobertura dentro dele.
      </p>

      <div>
        <Label className="flex items-center text-sm font-medium text-foreground mb-2">
          <Grid3x3 className="h-4 w-4 mr-2 text-primary" />
          Grupo de dezenas ({pool.length} escolhidas — mais que {gameSize})
        </Label>
        <div className="flex flex-wrap gap-1.5">
          {numbers.map((n) => {
            const selected = pool.includes(n);
            return (
              <button
                key={n}
                type="button"
                aria-pressed={selected}
                data-testid={`wheel-number-${n}`}
                onClick={() => toggle(n)}
                className={`h-10 w-10 rounded-full border text-sm font-semibold transition-colors ${
                  selected
                    ? "border-primary bg-primary/20 text-foreground ring-1 ring-primary"
                    : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground"
                }`}
              >
                {String(n).padStart(2, "0")}
              </button>
            );
          })}
        </div>
        {pool.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-2"
            onClick={() => {
              setPool([]);
              setResult(null);
            }}
          >
            <Trash2 className="h-4 w-4 mr-1" /> Limpar grupo
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <Label htmlFor="wheel-condition" className="text-sm">
            Se caírem no grupo
          </Label>
          <Input
            id="wheel-condition"
            type="number"
            min={1}
            max={rule.drawCount}
            placeholder={String(Math.min(rule.drawCount, Math.max(pool.length, 1)))}
            value={conditionHits}
            onChange={(e) =>
              setConditionHits(e.target.value === "" ? "" : e.target.valueAsNumber)
            }
            className="bg-input border-border mt-1"
            data-testid="wheel-condition-input"
          />
        </div>
        <div>
          <Label htmlFor="wheel-guarantee" className="text-sm">
            Garantir acertos
          </Label>
          <Input
            id="wheel-guarantee"
            type="number"
            min={1}
            max={gameSize}
            placeholder={String(Math.max(1, gameSize - 2))}
            value={guaranteeHits}
            onChange={(e) =>
              setGuaranteeHits(e.target.value === "" ? "" : e.target.valueAsNumber)
            }
            className="bg-input border-border mt-1"
            data-testid="wheel-guarantee-input"
          />
        </div>
        <div>
          <Label htmlFor="wheel-max-games" className="text-sm">
            Máx. de jogos
          </Label>
          <Input
            id="wheel-max-games"
            type="number"
            min={1}
            max={100}
            value={Number.isNaN(maxGames) ? "" : maxGames}
            onChange={(e) => setMaxGames(e.target.valueAsNumber)}
            className="bg-input border-border mt-1"
            data-testid="wheel-max-games-input"
          />
        </div>
        {checkMode !== "alternative" && (
          <div>
            <Label htmlFor="wheel-price" className="text-sm">
              Valor por jogo (R$)
            </Label>
            <Input
              id="wheel-price"
              type="number"
              min={0}
              step="0.01"
              value={Number.isNaN(pricePerGame) ? "" : pricePerGame}
              onChange={(e) => setPricePerGame(e.target.valueAsNumber)}
              className="bg-input border-border mt-1"
              data-testid="wheel-price-input"
            />
          </div>
        )}
      </div>

      <Button
        type="button"
        onClick={build}
        disabled={building || pool.length <= gameSize}
        data-testid="wheel-build-button"
        className="w-full"
      >
        {building ? (
          <>
            <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Montando cobertura…
          </>
        ) : (
          "Montar fechamento"
        )}
      </Button>
      {pool.length <= gameSize && (
        <p className="text-xs text-muted-foreground">
          Escolha mais de {gameSize} dezenas para o grupo (ex.:{" "}
          {gameSize + 3} dezenas na {rule.displayName}).
        </p>
      )}

      {result && (
        <div
          className="rounded-lg border border-border bg-muted/40 p-3 text-sm space-y-2"
          data-testid="wheel-result"
        >
          <p className="font-semibold text-foreground">
            {result.games.length} jogos de {result.gameSize} dezenas · custo
            estimado {formatBRL(result.games.length * unitPrice)} (
            {formatBRL(unitPrice)} por jogo)
          </p>
          <p className="text-foreground">{wheelGuaranteeText(lotteryId, result)}</p>
          {conditionProbability != null && conditionProbability > 0 && (
            <p className="text-foreground">
              Chance de a condição acontecer ({result.conditionHits} ou mais
              sorteadas no grupo de {result.pool.length}):{" "}
              <span className="font-semibold">
                {formatOneIn(conditionProbability)}
              </span>
              . É essa chance — e não o fechamento — que decide se a garantia
              entra em cena.
            </p>
          )}
          <div className="max-h-48 overflow-y-auto space-y-1 pt-1">
            {result.games.map((game, i) => (
              <p key={i} className="text-muted-foreground">
                Jogo {i + 1}:{" "}
                <span className="text-foreground">
                  {game.map((n) => String(n).padStart(2, "0")).join(" · ")}
                </span>
              </p>
            ))}
          </div>
          <Button
            type="button"
            onClick={save}
            disabled={saving}
            data-testid="wheel-save-button"
            className="w-full"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Salvando…
              </>
            ) : (
              <>
                <Save className="h-4 w-4 mr-2" /> Salvar os {result.games.length}{" "}
                jogos para conferência
              </>
            )}
          </Button>
        </div>
      )}
    </div>
  );
}
