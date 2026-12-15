export interface LotteryType {
  id: string;
  name: string;
  displayName: string;
  emoji: string;
  minNumbers: number;
  maxNumbers: number;
  totalNumbers: number;
  drawDays: string[];
  drawTime: string;
  isActive: boolean;
}

export interface LotteryDraw {
  id: number;
  lotteryId: string;
  contestNumber: number;
  drawnNumbers: number[];
  /** Trevos da +Milionária, matriz independente de 1 a 6. */
  drawnTrevos?: number[];
  drawDate: string;
  prizeAmount: string;
  nextContestNumber?: number;
  nextDrawDate?: string;
  estimatedPrize?: string;
  winners?: {
    category: string;
    count: number;
    prize: string;
  }[];
}

export interface NextDrawInfo {
  contestNumber: number;
  drawDate: string;
  drawTime: string;
  timeRemaining: {
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
  };
  estimatedPrize: string;
}

export interface NumberFrequency {
  number: number;
  frequency: number;
  percentage: number;
  temperature: 'hot' | 'warm' | 'cold';
  lastDrawn?: string;
  isHot?: boolean;
  isCold?: boolean;
  /** Campos do motor (Fase 4) — presentes no mapa de calor novo. */
  expected?: number;
  deviation?: number;
  z?: number;
  recentWeighted?: number;
  delay?: number;
}

/** Célula do mapa de calor (Fase 4): desvio normalizado + atraso. */
export interface HeatmapCell {
  number: number;
  frequency: number;
  expected: number;
  deviation: number;
  z: number;
  recentWeighted: number;
  delay: number;
  temperature: 'hot' | 'warm' | 'cold';
  overdue: boolean;
  heat: number;
}

export interface HeatmapData {
  lotteryId: string;
  lotteryName: string;
  cells: HeatmapCell[];
  drawsAnalyzed: number;
  latestContest: number | null;
  latestDrawDate: string | null;
  stale: boolean;
  source: string;
  fallbackDate?: string;
  insufficient: boolean;
  warning: string | null;
  draws: number[][];
  note: string;
}

export interface UserStats {
  totalGames: number;
  totalChecked: number;
  wins: number;
  winRate: number;
  totalPrize: number;
}

export type GameStatus = "pending" | "won" | "lost";

export interface UserGame {
  id: number;
  lotteryId: string;
  selectedNumbers: number[];
  strategy?: string;
  contestNumber?: number;
  status?: GameStatus;
  hits?: number;
  createdAt?: string;
  userId?: string;
}
