/**
 * Formato de cópia dos jogos para importar nas plataformas (pedido do Alex):
 * um jogo por linha, dezenas em ordem crescente separadas por " - ",
 * sem numeração, sem título e sem texto extra. Ex.:
 *   2 - 3 - 4 - 6 - 7 - 8 - 9 - 11 - 13 - 14 - 15 - 16 - 18 - 19 - 20 - 21 - 22 - 25
 */

/** Um jogo no formato de importação: "2 - 3 - 4 - ..." (ordem crescente). */
export function formatGameForCopy(numbers: readonly number[]): string {
  return [...numbers]
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b)
    .join(" - ");
}

/** Todos os jogos: um por linha, nada além dos jogos. */
export function formatGamesForCopy(games: readonly (readonly number[])[]): string {
  return games
    .map((numbers) => formatGameForCopy(numbers))
    .filter((line) => line.length > 0)
    .join("\n");
}

/**
 * Copia texto para a área de transferência. Tenta a Clipboard API e, se ela
 * estiver bloqueada/indisponível, o caminho clássico (textarea temporária +
 * execCommand). Retorna false se nenhum caminho funcionou — aí quem chama
 * mostra o texto selecionado para copiar manualmente.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Clipboard bloqueada (permissão/contexto): tenta o caminho clássico.
  }
  try {
    if (typeof document === "undefined") return false;
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
