import { useEffect, useRef, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { copyTextToClipboard, formatGamesForCopy } from "@/lib/copyGames";

interface CopyGamesButtonProps {
  /** Jogos a copiar (um por linha no formato de importação). */
  games: readonly (readonly number[])[];
  /** Rótulo do botão. Padrão: "Copiar todos os jogos". */
  label?: string;
  /** "full" = botão largo com texto; "icon" = só o ícone (jogo individual). */
  variant?: "full" | "icon";
  className?: string;
  testId?: string;
}

/**
 * Botão de copiar jogos no formato de importação das plataformas
 * (um jogo por linha, dezenas separadas por " - "). Mostra o feedback
 * "Jogos copiados!" e, se o navegador bloquear a área de transferência,
 * exibe o texto já selecionado para copiar manualmente.
 */
export default function CopyGamesButton({
  games,
  label = "Copiar todos os jogos",
  variant = "full",
  className,
  testId,
}: CopyGamesButtonProps) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const [fallbackText, setFallbackText] = useState<string | null>(null);
  const fallbackRef = useRef<HTMLTextAreaElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  // Texto de fallback já nasce selecionado para copiar manualmente.
  useEffect(() => {
    if (fallbackText !== null && fallbackRef.current) {
      fallbackRef.current.focus();
      fallbackRef.current.select();
    }
  }, [fallbackText]);

  const handleCopy = async () => {
    const text = formatGamesForCopy(games);
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setFallbackText(null);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2500);
      toast({
        title: "Jogos copiados!",
        description:
          games.length > 1
            ? `${games.length} jogos copiados, um por linha, prontos para importar.`
            : "Jogo copiado, pronto para importar.",
      });
    } else {
      setCopied(false);
      setFallbackText(text);
      toast({
        title: "Cópia automática bloqueada",
        description: "O texto abaixo já está selecionado: copie manualmente.",
        variant: "destructive",
      });
    }
  };

  const fallbackPanel = fallbackText !== null && (
    <div className="mt-2 w-full rounded-lg border border-primary/40 bg-black/40 p-2">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-xs text-muted-foreground">
          Texto selecionado — copie manualmente:
        </span>
        <button
          type="button"
          aria-label="Fechar texto para copiar"
          onClick={() => setFallbackText(null)}
          className="text-muted-foreground hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <textarea
        ref={fallbackRef}
        readOnly
        value={fallbackText}
        rows={Math.min(10, Math.max(1, fallbackText.split("\n").length))}
        onFocus={(e) => e.currentTarget.select()}
        className="w-full rounded bg-black/50 p-2 font-mono text-xs text-foreground"
        data-testid={testId ? `${testId}-fallback` : undefined}
      />
    </div>
  );

  if (variant === "icon") {
    return (
      <span className="inline-flex flex-col items-end">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleCopy}
          aria-label={label}
          title={label}
          data-testid={testId}
          className={className}
        >
          {copied ? (
            <Check className="h-4 w-4 text-green-400" />
          ) : (
            <Copy className="h-4 w-4" />
          )}
        </Button>
        {fallbackPanel}
      </span>
    );
  }

  return (
    <div className="w-full">
      <Button
        type="button"
        onClick={handleCopy}
        data-testid={testId}
        className={
          className ??
          "w-full border border-primary/50 bg-primary/20 text-white hover:bg-primary/30"
        }
      >
        {copied ? (
          <>
            <Check className="mr-2 h-5 w-5 text-green-400" />
            Jogos copiados!
          </>
        ) : (
          <>
            <Copy className="mr-2 h-5 w-5" />
            {label}
          </>
        )}
      </Button>
      {fallbackPanel}
    </div>
  );
}
