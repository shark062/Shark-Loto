import { getLotteryRule } from "../rules";

export interface GeneratedGamesValidationInput {
  lotteryId: string;
  games: number[][];
  expectedGames: number;
  expectedNumbers: number;
}

export interface GeneratedGamesValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Validates the exact API contract before generated tickets are returned or
 * persisted. Super Sete is positional (0–9) and permits repeated digits.
 */
export function validateGeneratedGames(
  input: GeneratedGamesValidationInput,
): GeneratedGamesValidationResult {
  const rule = getLotteryRule(input.lotteryId);
  const errors: string[] = [];

  if (!rule) {
    return { valid: false, errors: [`MODALITY_UNSUPPORTED:${input.lotteryId}`] };
  }
  if (!Number.isInteger(input.expectedGames) || input.expectedGames < 1) {
    errors.push("EXPECTED_GAMES_INVALID");
  }
  if (!Number.isInteger(input.expectedNumbers) ||
      input.expectedNumbers < rule.minNumbers ||
      input.expectedNumbers > rule.maxNumbers) {
    errors.push("EXPECTED_NUMBERS_INVALID");
  }
  if (!Array.isArray(input.games) || input.games.length !== input.expectedGames) {
    errors.push(`GAME_COUNT_MISMATCH:expected=${input.expectedGames}:actual=${Array.isArray(input.games) ? input.games.length : "not_array"}`);
    return { valid: false, errors };
  }

  const min = rule.startNumber;
  const max = rule.startNumber + rule.totalNumbers - 1;
  input.games.forEach((game, index) => {
    if (!Array.isArray(game)) {
      errors.push(`GAME_${index + 1}_NOT_ARRAY`);
      return;
    }
    if (game.length !== input.expectedNumbers) {
      errors.push(`GAME_${index + 1}_SIZE_MISMATCH:expected=${input.expectedNumbers}:actual=${game.length}`);
    }
    if (game.some((number) => !Number.isInteger(number) || number < min || number > max)) {
      errors.push(`GAME_${index + 1}_OUT_OF_RANGE:${min}-${max}`);
    }
    if (rule.id !== "supersete" && new Set(game).size !== game.length) {
      errors.push(`GAME_${index + 1}_DUPLICATE_NUMBERS`);
    }
  });

  return { valid: errors.length === 0, errors };
}
