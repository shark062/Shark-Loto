/**
 * Histórico de gastos e retorno + parser de bilhetes colados.
 *
 * Honestidade: gasto só entra quando há valor real conhecido —
 * `paidValue` informado pelo usuário ou, na alternativa, o valor do
 * bilhete (`ticketValue`). Jogo oficial sem valor informado NÃO
 * inventa gasto: conta em `gamesWithoutValue` e fica fora do total.
 * Prêmio é o `prizeWon` real já conferido no banco.
 */

export interface FinanceGame {
  lotteryId: string;
  checkMode: string;
  ticketValue: string | number;
  paidValue?: string | number | null;
  prizeWon: string;
  status: string;
  createdAt: Date | string;
}

export interface FinanceSummary {
  games: number;
  gamesWithValue: number;
  gamesWithoutValue: number;
  totalSpent: number;
  totalWon: number;
  balance: number;
  /** Retorno % sobre o gasto conhecido; null sem gasto conhecido. */
  returnPct: number | null;
  byLottery: Array<{
    lotteryId: string;
    games: number;
    totalSpent: number;
    totalWon: number;
    balance: number;
  }>;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function gameExpense(game: FinanceGame): number | null {
  const paid = game.paidValue != null ? Number(game.paidValue) : NaN;
  if (Number.isFinite(paid) && paid > 0) return paid;
  if (game.checkMode === "alternative") {
    const ticket = Number(game.ticketValue);
    if (Number.isFinite(ticket) && ticket > 0) return ticket;
  }
  return null;
}

export function summarizeFinance(
  games: FinanceGame[],
  opts: { periodDays?: number; lotteryId?: string; now?: Date } = {},
): FinanceSummary {
  const now = opts.now ?? new Date();
  const filtered = games.filter((g) => {
    if (opts.lotteryId && g.lotteryId !== opts.lotteryId) return false;
    if (opts.periodDays) {
      const created = new Date(g.createdAt).getTime();
      if (!Number.isFinite(created) || now.getTime() - created > opts.periodDays * 86400000) return false;
    }
    return true;
  });

  let totalSpent = 0;
  let totalWon = 0;
  let gamesWithValue = 0;
  const byLottery = new Map<string, FinanceSummary["byLottery"][number]>();

  for (const game of filtered) {
    const expense = gameExpense(game);
    const won = Number(String(game.prizeWon ?? "0").replace(",", "."));
    const prize = Number.isFinite(won) && won > 0 ? won : 0;
    if (expense != null) {
      totalSpent += expense;
      gamesWithValue++;
    }
    totalWon += prize;
    const row = byLottery.get(game.lotteryId) ?? {
      lotteryId: game.lotteryId, games: 0, totalSpent: 0, totalWon: 0, balance: 0,
    };
    row.games++;
    row.totalSpent = round2(row.totalSpent + (expense ?? 0));
    row.totalWon = round2(row.totalWon + prize);
    row.balance = round2(row.totalWon - row.totalSpent);
    byLottery.set(game.lotteryId, row);
  }

  totalSpent = round2(totalSpent);
  totalWon = round2(totalWon);
  return {
    games: filtered.length,
    gamesWithValue,
    gamesWithoutValue: filtered.length - gamesWithValue,
    totalSpent,
    totalWon,
    balance: round2(totalWon - totalSpent),
    returnPct: totalSpent > 0 ? round2(((totalWon - totalSpent) / totalSpent) * 100) : null,
    byLottery: [...byLottery.values()].sort((a, b) => b.games - a.games),
  };
}

/**
 * Parser dos bilhetes colados: um jogo por linha, dezenas separadas por
 * " - ", espaço, vírgula ou ponto e vírgula (formato do "Copiar todos
 * os jogos"). Linhas inválidas são reportadas, nunca corrigidas em
 * silêncio.
 */
export function parseTickets(
  text: string,
  opts: { minNumber: number; maxNumber: number; maxGames?: number },
): { games: number[][]; errors: Array<{ line: number; content: string; reason: string }> } {
  const games: number[][] = [];
  const errors: Array<{ line: number; content: string; reason: string }> = [];
  const maxGames = opts.maxGames ?? 100;
  const lines = String(text ?? "").split(/\r?\n/);

  lines.forEach((raw, index) => {
    const content = raw.trim();
    if (!content) return;
    if (games.length >= maxGames) {
      errors.push({ line: index + 1, content, reason: `Limite de ${maxGames} jogos por conferência` });
      return;
    }
    const parts = content.split(/[\s,;.\-]+/).filter(Boolean);
    const numbers = parts.map(Number);
    if (numbers.some((n) => !Number.isInteger(n))) {
      errors.push({ line: index + 1, content, reason: "Contém valor que não é número" });
      return;
    }
    if (numbers.some((n) => n < opts.minNumber || n > opts.maxNumber)) {
      errors.push({ line: index + 1, content, reason: `Dezena fora de ${opts.minNumber}–${opts.maxNumber}` });
      return;
    }
    if (new Set(numbers).size !== numbers.length) {
      errors.push({ line: index + 1, content, reason: "Dezena repetida no mesmo jogo" });
      return;
    }
    games.push([...numbers].sort((a, b) => a - b));
  });

  return { games, errors };
}
