import { prizeWonValue } from "./prize";

/**
 * Comemoração de premiação uma única vez.
 *
 * Um jogo tem comemoração pendente quando tem prêmio > 0 e o usuário
 * ainda não visualizou a comemoração DAQUELE valor de prêmio:
 * - celebrationSeenAt NULL → nunca comemorado;
 * - celebrationSeenPrize diferente do prizeWon atual → o prêmio mudou
 *   depois da comemoração (ex.: preenchimento retroativo do rateio),
 *   então o novo valor merece uma comemoração — uma só.
 *
 * Prêmios anteriores à coluna nascem marcados como vistos na migration
 * (lib/db), então não há comemoração em massa retroativa.
 */
export interface CelebrationGameFields {
  prizeWon: string | null | undefined;
  celebrationSeenAt: Date | string | null | undefined;
  celebrationSeenPrize: string | null | undefined;
}

export function isCelebrationPending(game: CelebrationGameFields): boolean {
  const prize = prizeWonValue(game.prizeWon);
  if (!(prize > 0)) return false;
  if (!game.celebrationSeenAt) return true;
  return prizeWonValue(game.celebrationSeenPrize) !== prize;
}

/** Filtra os jogos com comemoração pendente (um item por jogo/prêmio). */
export function pendingCelebrations<T extends CelebrationGameFields>(
  games: T[],
): T[] {
  return games.filter(isCelebrationPending);
}
