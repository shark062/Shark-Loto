/**
 * designTokens — fonte única das cores neon no código TypeScript.
 *
 * Os mesmos valores vivem como tokens CSS em index.css (@theme:
 * --color-neon-cyan, --color-neon-mint, --color-neon-purple,
 * --color-neon-green, --color-neon-pink, --color-neon-gold).
 * Código que precisa de hex em JS (ex.: confete em canvas) usa estas
 * constantes em vez de repetir os valores — se a paleta mudar, muda aqui.
 */
export const NEON_PALETTE = [
  "#00FFFF", // neon-cyan
  "#8B5CF6", // neon-purple
  "#10F554", // neon-green
  "#FF10F0", // neon-pink
  "#FFD700", // neon-gold
] as const;

export const NEON_COLORS = {
  cyan: "#00FFFF",
  mint: "#00FFCC",
  purple: "#8B5CF6",
  green: "#10F554",
  pink: "#FF10F0",
  gold: "#FFD700",
} as const;
