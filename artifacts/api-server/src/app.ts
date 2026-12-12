import express, { type Express, type Request, type Response } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import pinoHttp from "pino-http";
import router from "./routes";
import aiProvidersRouter from "./routes/aiProviders";
import aiAnalysisRouter from "./routes/aiAnalysis";
import predictionRouter from "./routes/prediction";
import analysisRouter from "./routes/analysis";
import chatRouter from "./routes/chat";
import mcpGatewayRouter from "./routes/mcp-gateway";
import adminRouter from "./routes/admin";
import userAiKeysRouter from "./routes/userAiKeys";
import { logger } from "./lib/logger";
import { runMigrations } from "@workspace/db";
import { db, metaFeedbackTable } from "@workspace/db";
import { parseBody, feedbackSchema } from "./lib/validation";
import { countActiveProvidersForUser, initDefaultProviders, listProviders } from "./lib/aiProviders";
import { renderProxyMiddleware, isRenderProxyEnabled } from "./lib/renderProxy";
import { LOTTERIES, fetchHistoricalDraws, computeFrequencies } from "./lib/lotteryData";
import { runEnsemble } from "./lib/aiEnsemble";
import type { LotteryContext } from "./lib/aiEnsemble";
import { getOptionalUserId, logAuthConfigStatus } from "./lib/auth";
import { isAllowedCorsOrigin } from "./lib/security";
import { startLearningLoop } from "./lib/learningLoop";

const app: Express = express();

// Atrás do proxy do Render: sem trust proxy o rate limit enxerga o IP do
// proxy e compartilha os baldes entre todos os visitantes (auditoria
// 2026-12-12). 1 = só o primeiro proxy (o do Render), sem confiar em
// X-Forwarded-For forjado além dele.
app.set("trust proxy", 1);

// ── Segurança: cabeçalhos HTTP ─────────────────────────────────
// CSP restritiva (2.7). A API só serve JSON — nada de scripts, frames ou
// formulários próprios. crossOriginResourcePolicy: "cross-origin" porque o
// frontend (outra origem no Render) consome esta API via fetch com CORS;
// o padrão "same-origin" do helmet poderia bloquear essas leituras.
// crossOriginEmbedderPolicy continua desativado: a API não serve documentos
// que precisem de isolamento cross-origin.
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'", "https://*.onrender.com"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      objectSrc: ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" },
}));

// ── Logging ────────────────────────────────────────────────────
app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) { return { id: req.id, method: req.method, url: req.url?.split("?")[0] }; },
      res(res) { return { statusCode: res.statusCode }; },
    },
  }),
);

// ── CORS ───────────────────────────────────────────────────────────────────
// Origens exatas do app (frontend no Render) + localhost (dev) + extras via
// CORS_ORIGIN. Nada de curinga *.onrender.com: qualquer app de terceiro no
// Render era origem confiável com credentials (auditoria 2026-12-12).
const extraCorsOrigins: string[] = (process.env.CORS_ORIGIN ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    callback(null, isAllowedCorsOrigin(origin, extraCorsOrigins) ? origin : false);
  },
  credentials: true,
}));

app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true, limit: "100kb" }));

// ── Rate limits ────────────────────────────────────────────────

// Geral: 120 req/min por IP
const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Muitas requisições. Tente novamente em instantes." },
});

// IA / predição: 30 req/min (custoso)
const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Limite de requisições de IA atingido. Aguarde 1 minuto." },
});

// MCP Gateway: 15 req/min (chamadas ao Claude com tools)
const mcpLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Limite do MCP Gateway atingido. Aguarde 1 minuto." },
});

// Geração de jogos: 30 req/min
const gameLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Limite de geração de jogos atingido. Aguarde 1 minuto." },
});

// Login/força bruta (2.8): 5 tentativas/min por IP. Só as tentativas com
// falha contam (skipSuccessfulRequests) — após 5 erros na janela, o IP
// recebe 429 até o fim da janela de 60 s. NÃO há bloqueio de 15 minutos:
// o express-rate-limit instalado (8.5.2) não suporta `blockDuration`, por
// isso a mensagem diz 1 minuto — o bloqueio real dura só a janela.
const bruteForceLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Muitas tentativas de login. Aguarde 1 minuto." },
  skipSuccessfulRequests: true,
});

app.use("/api", generalLimiter);
app.use("/api/ai",          aiLimiter);
app.use("/api/chat",        aiLimiter);
app.use("/api/mcp",         mcpLimiter);
app.use("/api/prediction",  gameLimiter);
app.use("/api/user/games",  gameLimiter);
// Chaves de API do usuário: o /test chama o provedor — mesmo teto das rotas de IA.
app.use("/api/user/ai-keys", aiLimiter);
app.use("/api/analysis",    gameLimiter);
// (2.8) Antes dos routers: o limiter por caminho só casa o prefixo exato.
app.use("/api/auth/login",  bruteForceLimiter);
// Cadastro: teto próprio contra criação em massa/enumeração de e-mail.
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Muitas tentativas de cadastro. Aguarde um pouco e tente de novo." },
});
app.use("/api/auth/register", registerLimiter);
app.use("/api/ai-providers", aiLimiter);
app.use("/api/admin/login", bruteForceLimiter);
app.use("/api/admin/setup", bruteForceLimiter);

// ── Core routes ───────────────────────────────────────────────
app.use("/api", router);

// Chaves de API do usuário (Provedores IA): sempre locais (banco +
// criptografia deste servidor), mesmo com o proxy Render ligado.
app.use("/api/user/ai-keys", userAiKeysRouter);

// Motor de análise (Fase 4): /api/analysis/:type, /games, /heatmap, /learning
app.use("/api/analysis", analysisRouter);

// ── Proxy Render (quando RENDER_API_URL está configurado) ─────
// Encaminha rotas de IA para o servidor Render, evitando conflito de chaves.
if (isRenderProxyEnabled()) {
  logger.info({ url: process.env.RENDER_API_URL }, "Proxy Render ativado — rotas de IA encaminhadas para Render");
  app.use("/api/ai-providers", renderProxyMiddleware);
  app.use("/api/ai",           renderProxyMiddleware);
  app.use("/api/prediction",   renderProxyMiddleware);
  app.use("/api/chat",         renderProxyMiddleware);
  app.use("/api/mcp",          renderProxyMiddleware);
} else {
  // ── AI routes (local) ────────────────────────────────────────
  app.use("/api/ai-providers", aiProvidersRouter);
  app.use("/api/ai",           aiAnalysisRouter);
  app.use("/api/prediction",   predictionRouter);
  app.use("/api/chat",         chatRouter);
  app.use("/api/mcp",          mcpGatewayRouter);
}
app.use("/api/admin",        adminRouter);

// ── Meta-reasoning routes (alias for AIMetrics page) ─────────
function buildCtx(lotteryId: string, lottery: (typeof LOTTERIES)[number], draws: number[][]): LotteryContext {
  const freqs = computeFrequencies(lottery.totalNumbers, draws, lottery.startNumber ?? 1);
  const sorted = [...freqs].sort((a, b) => b.frequency - a.frequency);
  const hotCut  = Math.floor(sorted.length * 0.25);
  const coldCut = Math.floor(sorted.length * 0.75);
  const frequencyMap: Record<number, number> = {};
  for (const f of freqs) frequencyMap[f.number] = f.frequency;
  const avgSum = draws.length > 0
    ? draws.reduce((s, d) => s + d.reduce((a, b) => a + b, 0), 0) / draws.length
    : (lottery.totalNumbers + 1) * lottery.minNumbers / 2;
  const avgEvens = draws.length > 0
    ? draws.reduce((s, d) => s + d.filter((n: number) => n % 2 === 0).length, 0) / draws.length
    : lottery.minNumbers / 2;
  return {
    lotteryId, lotteryName: lottery.displayName,
    totalNumbers: lottery.totalNumbers, minNumbers: lottery.minNumbers,
    draws: draws.map((d, i) => ({ contestNumber: i + 1, numbers: d })),
    hotNumbers: sorted.slice(0, hotCut).map(f => f.number),
    coldNumbers: sorted.slice(coldCut).map(f => f.number),
    warmNumbers: sorted.slice(hotCut, coldCut).map(f => f.number),
    frequencyMap, avgSum, avgEvens,
  };
}

app.get("/api/meta-reasoning/analyze/:lotteryId", async (req: Request, res: Response) => {
  const lotteryId = req.params.lotteryId as string;
  const lottery = LOTTERIES.find(l => l.id === lotteryId);
  if (!lottery) { res.status(404).json({ message: "Loteria não encontrada" }); return; }
  try {
    const draws = await fetchHistoricalDraws(lotteryId, 20).catch(() => [] as number[][]);
    const ctx = buildCtx(lotteryId, lottery, draws);
    const { providers: pList } = listProviders();
    res.json({
      lotteryId, lotteryName: lottery.displayName, drawsAnalyzed: draws.length,
      rankings: pList.map(p => ({
        modelName: p.name, accuracy: p.successRate, confidence: p.successRate * 0.9,
        successRate: p.successRate, totalPredictions: p.totalCalls,
        avgLatencyMs: p.avgLatencyMs, priority: p.priority,
      })),
      hotNumbers: ctx.hotNumbers.slice(0, 8),
      coldNumbers: ctx.coldNumbers.slice(0, 8),
      avgSum: ctx.avgSum,
    });
  } catch {
    res.status(500).json({ message: "Erro interno ao analisar modalidade." });
  }
});

app.get("/api/meta-reasoning/optimal-combination/:lotteryId", async (req: Request, res: Response) => {
  const lotteryId = req.params.lotteryId as string;
  const lottery = LOTTERIES.find(l => l.id === lotteryId);
  if (!lottery) { res.status(404).json({ message: "Loteria não encontrada" }); return; }
  try {
    const draws = await fetchHistoricalDraws(lotteryId, 20).catch(() => [] as number[][]);
    const ctx = buildCtx(lotteryId, lottery, draws);
    // Rota pública: sem token, só chave de env; com token válido, a chave
    // salva do usuário tem prioridade.
    const userId = getOptionalUserId(req);
    if ((await countActiveProvidersForUser(userId)) === 0) {
      res.json({ lotteryId, optimalNumbers: ctx.hotNumbers.slice(0, lottery.minNumbers).sort((a, b) => a - b), confidence: 0.55, source: "statistical" }); return;
    }
    const ensemble = await runEnsemble(ctx, userId);
    res.json({
      lotteryId, lotteryName: lottery.displayName,
      optimalNumbers: ensemble.consensusNumbers,
      confidence: ensemble.overallConfidence, source: "ensemble",
      providers: ensemble.successfulProviders,
    });
  } catch {
    res.status(500).json({ message: "Erro interno ao gerar combinação ótima." });
  }
});

app.post("/api/meta-reasoning/feedback", async (req: Request, res: Response) => {
  // (2.10) Antes devolvia sucesso falso sem gravar nada. Agora o feedback é
  // validado e persistido na tabela meta_feedback (criada em runMigrations).
  const body = parseBody(feedbackSchema, req, res);
  if (!body) return;
  try {
    const [inserted] = await db
      .insert(metaFeedbackTable)
      .values({
        lotteryId: body.lotteryId ?? null,
        rating: body.rating ?? null,
        message: body.message ?? body.feedback ?? null,
        metadata: body.metadata ?? null,
      })
      .returning({ id: metaFeedbackTable.id });
    res.status(201).json({ success: true, message: "Feedback registrado", id: inserted.id });
  } catch (err) {
    logger.error({ err }, "meta-reasoning/feedback: falha ao gravar feedback");
    res.status(500).json({ message: "Não foi possível registrar o feedback" });
  }
});

// ── Init (async — roda migrations e carrega providers do banco antes de servir) ──
(async () => {
  // Auth real (2.1): sem AUTH_JWT_SECRET as rotas /api/auth/* respondem 503.
  logAuthConfigStatus();
  // (7.1) Sem NEON_DATABASE_URL o processo nem sobe: @workspace/db lança
  // erro claro no import. Com URL presente mas banco inacessível, as
  // migrations falham AQUI — o app sobe em modo degradado (liveness
  // /api/healthz continua 200; readiness /api/health vira 503; jogos, auth
  // e admin devolvem 500 genérico) em vez de reiniciar em loop. O log
  // abaixo deixa a causa explícita.
  try {
    await runMigrations();
    logger.info("Migrations executadas com sucesso");
  } catch (err) {
    logger.error(
      { err },
      "FALHA ao executar migrations — banco indisponível: app em modo degradado (jogos/auth/admin indisponíveis, /api/health = 503). Verifique NEON_DATABASE_URL.",
    );
  }
  try {
    await initDefaultProviders();
  } catch (err) {
    logger.error({ err }, "Falha ao inicializar providers (banco indisponível?)");
  }
  // Aprendizado contínuo autônomo: roda sozinho após cada sorteio (e em
  // catch-up no boot), mesmo sem ninguém online. Best-effort: sem banco,
  // cada ciclo apenas loga e tenta de novo no próximo.
  startLearningLoop();
})();

export default app;
