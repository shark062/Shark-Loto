import { Router, type IRouter, type Request, type Response } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { getDatabaseTargetInfo, pool } from "@workspace/db";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

/**
 * Public readiness endpoint. It exposes only operational state; deployment
 * environment, database identifiers, table names, row counts and raw errors
 * remain private in server-side logs.
 */
router.get("/health", async (_req: Request, res: Response) => {
  const timestamp = new Date().toISOString();
  const deployBranch = process.env.RENDER_GIT_BRANCH;
  const isValidation = Boolean(deployBranch && deployBranch !== "main");
  const databaseTarget = getDatabaseTargetInfo();

  let databaseOk = false;
  let schemaOk = false;

  try {
    const client = await pool.connect();
    try {
      await client.query("SELECT 1");
      databaseOk = true;

      // Keep the validation-environment database guard without exposing the
      // provider or resource identifier to unauthenticated callers.
      // Validation must use the dedicated Render PostgreSQL resource.
      // The public response reports only pass/fail, never the resource identifier.
      const expectedValidationDatabaseResourceId =
        process.env.RENDER_VALIDATION_DATABASE_RESOURCE_ID ?? "dpg-dcfup8etlv9c73estmu0-a";
      const databaseTargetOk = !isValidation || (
        databaseTarget.provider === "render-postgres" &&
        databaseTarget.resourceId === expectedValidationDatabaseResourceId
      );
      const tablesResult = await client.query(`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name IN (
            'users', 'user_games', 'ai_providers', 'app_settings',
            'meta_feedback', 'draw_history', 'learning_state',
            'learning_events', 'learning_probes', 'user_ai_keys'
          )
      `);
      const existingTables = new Set(
        tablesResult.rows.map((row: { table_name: string }) => row.table_name as string),
      );
      const expectedTables = [
        "users", "user_games", "ai_providers", "app_settings",
        "meta_feedback", "draw_history", "learning_state",
        "learning_events", "learning_probes", "user_ai_keys",
      ];
      schemaOk = expectedTables.every((table) => existingTables.has(table));
    } finally {
      client.release();
    }
  } catch {
    // Raw database errors are intentionally not exposed by this public route.
  }

  const expectedValidationDatabaseResourceId =
    process.env.RENDER_VALIDATION_DATABASE_RESOURCE_ID ?? "dpg-dcfup8etlv9c73estmu0-a";
  const databaseTargetOk = !isValidation || (
    databaseTarget.provider === "render-postgres" &&
    databaseTarget.resourceId === expectedValidationDatabaseResourceId
  );
  const allOk = databaseOk && databaseTargetOk && schemaOk;
  res.status(allOk ? 200 : 503).json({
    status: allOk ? "ok" : "degraded",
    timestamp,
    checks: {
      database: databaseOk ? "ok" : "error",
      databaseTarget: databaseTargetOk ? "ok" : "error",
      schema: schemaOk ? "ok" : "error",
    },
  });
});

export default router;
