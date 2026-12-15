import { Router, type IRouter, type Request, type Response } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { getDatabaseTargetInfo, pool } from "@workspace/db";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

router.get("/health", async (_req: Request, res: Response) => {
  const startedAt = new Date().toISOString();
  const checks: Record<string, { status: "ok" | "error"; detail?: string }> = {};
  const deployBranch = process.env.RENDER_GIT_BRANCH;
  const isValidation = Boolean(deployBranch && deployBranch !== "main");
  const databaseTarget = getDatabaseTargetInfo();

  let dbOk = false;

  try {
    const client = await pool.connect();
    try {
      await client.query("SELECT 1");
      dbOk = true;
      checks.database = { status: "ok" };
      checks.databaseTarget = {
        status: !isValidation || databaseTarget.provider === "render-postgres" ? "ok" : "error",
        detail: databaseTarget.resourceId
          ? `${databaseTarget.provider} (${databaseTarget.resourceId})`
          : databaseTarget.provider,
      };

      const tablesResult = await client.query(`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name IN (
            'users', 'user_games', 'ai_providers', 'app_settings',
            'meta_feedback', 'draw_history', 'learning_state',
            'learning_events', 'learning_probes', 'user_ai_keys'
          )
        ORDER BY table_name
      `);

      const existingTables = tablesResult.rows.map((r: { table_name: string }) => r.table_name) as string[];
      const expectedTables = [
        "users",
        "user_games",
        "ai_providers",
        "app_settings",
        "meta_feedback",
        "draw_history",
        "learning_state",
        "learning_events",
        "learning_probes",
        "user_ai_keys",
      ];

      for (const t of expectedTables) {
        if (existingTables.includes(t)) {
          if (t === "ai_providers" || t === "user_games") {
            const countResult = await client.query(`SELECT COUNT(*) AS total FROM "${t}"`);
            checks[`table:${t}`] = {
              status: "ok",
              detail: `${countResult.rows[0].total} registros`,
            };
          } else {
            checks[`table:${t}`] = { status: "ok", detail: "tabela disponível" };
          }
        } else {
          checks[`table:${t}`] = { status: "error", detail: "tabela não encontrada" };
        }
      }
    } finally {
      client.release();
    }
  } catch (err) {
    checks.database = { status: "error", detail: err instanceof Error ? err.message : "falha na conexão" };
  }

  const allOk = Object.values(checks).every((c) => c.status === "ok");
  const httpStatus = allOk ? 200 : 503;
  const environment = deployBranch
    ? (deployBranch === "main" ? "production" : "validation")
    : process.env.NODE_ENV ?? "unknown";

  res.status(httpStatus).json({
    status: allOk ? "ok" : "degraded",
    timestamp: startedAt,
    uptime: Math.floor(process.uptime()),
    environment,
    checks,
  });
});

export default router;
