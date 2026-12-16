export type CoverageStrategy = "auto" | "random" | "greedy" | "sa" | "wheeling" | "cartesian" | "legacy";
export type StopReason = "budget" | "maxGames" | "guaranteeMet" | "iterations" | "timeout" | "unsupported";

export interface CoverageRequest {
  lotteryId: string;
  strategy?: CoverageStrategy;
  budget?: number;
  ticketCost: number;
  maxGames?: number;
  groupSize?: number;
  ticketSize?: number;
  timeoutMs?: number;
  guarantee?: { hits: number };
  seed?: number;
  /** Optional deterministic candidate pool; numbers use the modality's native labels. */
  group?: number[];
}

export interface CoverageTicket {
  numbers: number[];
  strategy: string;
  cost: number;
}

export interface GuaranteeProof {
  verified: boolean;
  mode: "exhaustive" | "sampled";
  checkedDraws: number;
  epsilon?: number;
  confidence?: number;
  violated: number[][];
}

export interface PortfolioResult {
  tickets: CoverageTicket[];
  coverage: {
    unionCoverage: number;
    guaranteedHits: number | null;
    coveredSubsets: number;
    totalSubsets: number;
    meanPairOverlap: number;
  };
  guaranteeProof: GuaranteeProof;
  cost: number;
  stopReason: StopReason;
  fallbackUsed: boolean;
  diagnostics: { elapsedMs: number; iterations: number; seed: number };
  message?: string;
}

export type LegacyGenerator<T> = () => T | Promise<T>;
export interface FacadeResult<T> {
  result: T | PortfolioResult;
  fallbackUsed: boolean;
  engine: "legacy" | "coverage";
  fallbackReason?: string;
}
