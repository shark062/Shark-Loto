export const HISTORY_WINDOWS = [10, 20, 30, 50, 100] as const;

export type HistoryWindow = (typeof HISTORY_WINDOWS)[number];

/**
 * Aceita somente janelas explicitamente suportadas. Valores ausentes ou
 * inválidos usam o fallback, sem arredondar/truncar entradas como "10abc".
 */
export function parseHistoryWindow(
  raw: unknown,
  fallback: HistoryWindow = 30,
): HistoryWindow {
  if (typeof raw !== "string" || raw.trim() === "") return fallback;
  const value = Number(raw);
  return HISTORY_WINDOWS.includes(value as HistoryWindow)
    ? (value as HistoryWindow)
    : fallback;
}
