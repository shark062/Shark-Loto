import type { CoverageRequest, FacadeResult, LegacyGenerator, PortfolioResult } from "./types";
import { runCoverage } from "./registry";

type Env = Record<string, string | undefined>;
function readEnv(): Env {
  return ((globalThis as typeof globalThis & { process?: { env?: Env } }).process?.env ?? {});
}
export function getFacadeConfig(env: Env = readEnv()) {
  const enabled = env.ENABLE_COVERAGE_ENGINE === "true";
  const modalities = new Set((env.COVERAGE_ENGINE_MODALITIES ?? "").split(",").map((v) => v.trim().toLowerCase()).filter(Boolean));
  return { enabled, modalities, fallbackOnError: env.COVERAGE_ENGINE_FALLBACK !== "false" };
}

export class FacadeGenerationError extends Error {
  readonly code = "COVERAGE_AND_LEGACY_FAILED";

  constructor(
    readonly coverageError: unknown,
    readonly legacyError: unknown,
  ) {
    super("COVERAGE_AND_LEGACY_FAILED");
    this.name = "FacadeGenerationError";
  }
}

export async function generateWithFacade<T>(
  req: CoverageRequest,
  legacyGenerator: LegacyGenerator<T>,
  coverageGenerator: (request: CoverageRequest) => PortfolioResult | Promise<PortfolioResult> = runCoverage,
  env: Env = readEnv(),
): Promise<FacadeResult<T>> {
  const config = getFacadeConfig(env);
  if (!config.enabled || !config.modalities.has(req.lotteryId.toLowerCase()) || req.strategy === "legacy") {
    // A planned legacy route is not a fallback. Only recovery after a real
    // coverage failure increments fallback telemetry.
    return { result: await legacyGenerator(), fallbackUsed: false, engine: "legacy" };
  }
  try {
    const result = await coverageGenerator(req);
    return { result, fallbackUsed: false, engine: "coverage" };
  } catch (error) {
    if (!config.fallbackOnError) throw error;
    try {
      return {
        result: await legacyGenerator(),
        fallbackUsed: true,
        engine: "legacy",
        fallbackReason: error instanceof Error ? error.message : String(error),
      };
    } catch (legacyError) {
      throw new FacadeGenerationError(error, legacyError);
    }
  }
}
