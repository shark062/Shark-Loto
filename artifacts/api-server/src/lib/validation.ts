import { z } from "zod";
import type { Request, Response } from "express";

/**
 * Validação de corpos de requisição com zod (2.6).
 *
 * Todas as rotas que leem req.body devem passar por parseBody() com um dos
 * esquemas abaixo, em vez de desestruturar o corpo cru.
 *
 * Teto de jogos por requisição (2.6): 20 — antes era 100 em
 * POST /api/games/generate e 50 em POST /api/lottery/generate. O desdobramento
 * aceita no máximo 100 combinações por chamada.
 */
export const MAX_GAMES_PER_REQUEST = 20;
export const MAX_DESDOBRAMENTO = 100;

const lotteryIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(30)
  .regex(/^[a-z0-9]+$/, "lotteryId inválido");

const strategySchema = z.enum(["hot", "cold", "mixed", "ai", "shark", "avancado", "manual", "random", "engine", "legacy"]);

/**
 * Objetivo do jogo (strategy.ts do motor): "faixas" mira as faixas de
 * premiação; "cravar" mira cobrir todas as sorteadas dentro do jogo.
 * Orienta a construção dos jogos — não muda probabilidade.
 */
const objectiveSchema = z.enum(["faixas", "cravar"]);

/**
 * Escolha especial do jogo (etapa 2 do prêmio): time do coração na
 * Timemania ("Manaus/AM") ou mês da sorte no Dia de Sorte ("Novembro").
 * Opcional — sem escolha, a faixa de time/mês simplesmente não entra na
 * conferência. A rota só persiste para essas duas modalidades.
 */
const specialChoiceSchema = z.string().trim().min(1).max(80).optional();

/**
 * Modo de conferência do jogo: "official" (rateio da Caixa, padrão) ou
 * "alternative" (tabela fixa da loteria alternativa). ticketValue é o
 * valor do bilhete na alternativa (mínimo R$ 1 — aposta mínima dos
 * prints; o teto por linha é validado na rota contra a tabela).
 */
const checkModeSchema = z.enum(["official", "alternative"]).optional();
const ticketValueSchema = z.number().min(1).max(1000).optional();

const pesosSchema = z
  .object({
    frequencia: z.number().min(0).max(1).optional(),
    atraso: z.number().min(0).max(1).optional(),
    repeticao: z.number().min(0).max(1).optional(),
  })
  .partial();

export const generateGamesSchema = z.object({
  lotteryId: lotteryIdSchema.default("megasena"),
  numbersCount: z.number().int().min(1).max(100).optional(),
  gamesCount: z.number().int().min(1).max(MAX_GAMES_PER_REQUEST).optional().default(1),
  strategy: strategySchema.optional().default("mixed"),
  pesos: pesosSchema.optional(),
  objective: objectiveSchema.optional(),
  specialChoice: specialChoiceSchema,
  checkMode: checkModeSchema,
  ticketValue: ticketValueSchema,
});

/** Rota legada POST /api/lottery/generate — aceita os vários nomes históricos. */
export const legacyGenerateSchema = z.object({
  gameType: z.string().trim().max(30).optional(),
  lotteryId: lotteryIdSchema.optional(),
  quantity: z.number().int().min(1).max(100).optional(),
  numbersCount: z.number().int().min(1).max(100).optional(),
  amountOfGames: z.number().int().min(1).max(MAX_GAMES_PER_REQUEST).optional(),
  gamesCount: z.number().int().min(1).max(MAX_GAMES_PER_REQUEST).optional(),
  strategy: strategySchema.optional().default("mixed"),
  objective: objectiveSchema.optional(),
});

export const saveGameSchema = z.object({
  lotteryId: lotteryIdSchema.optional(),
  gameType: z.string().trim().max(30).optional(),
  selectedNumbers: z.array(z.number().int().min(0).max(99)).min(1).max(100).optional(),
  numbers: z.array(z.number().int().min(0).max(99)).min(1).max(100).optional(),
  strategy: z.string().trim().max(30).optional(),
  confidence: z.number().min(0).max(1).optional(),
  reasoning: z.string().max(2000).optional(),
  dataSource: z.string().max(200).optional(),
  sharkScore: z.number().optional(),
  sharkOrigem: z.string().max(50).optional(),
  sharkContexto: z.record(z.string(), z.unknown()).optional(),
  matches: z.number().int().min(0).optional(),
  prizeWon: z.string().max(50).optional(),
  specialChoice: specialChoiceSchema,
  checkMode: checkModeSchema,
  ticketValue: ticketValueSchema,
  paidValue: z.number().min(0).max(100000).optional(),
  contestNumber: z.number().int().positive().optional(),
});

export const checkImportSchema = z.object({
  lotteryId: lotteryIdSchema,
  contestNumber: z.number().int().positive().optional(),
  checkMode: checkModeSchema,
  ticketValue: ticketValueSchema,
  paidValue: z.number().min(0).max(100000).optional(),
  text: z.string().min(1).max(20000),
  save: z.boolean().optional().default(false),
});

export const fullWheelSchema = z.object({
  lotteryId: lotteryIdSchema.default("megasena"),
  poolNumbers: z.array(z.number().int().min(0).max(99)).min(2).max(100),
  gameSize: z.number().int().min(1).max(60),
  coverageStrength: z.number().int().min(1).max(60),
  maxGames: z.number().int().min(1).max(5000).optional().default(5000),
  ticketCost: z.number().positive().max(10000),
  budget: z.number().min(0).max(10000000),
});

export const desdobramentoSchema = z.object({
  lotteryId: lotteryIdSchema.default("megasena"),
  jogos: z
    .array(
      z.object({
        jogo: z.array(z.number().int().min(0).max(99)).optional(),
        selectedNumbers: z.array(z.number().int().min(0).max(99)).optional(),
        score: z.number().optional(),
        sharkOrigem: z.string().max(50).optional(),
      }).passthrough(),
    )
    .min(1)
    .max(50),
  limite: z.number().int().min(1).max(MAX_DESDOBRAMENTO).optional().default(MAX_DESDOBRAMENTO),
});

export const authLoginSchema = z.object({
  email: z.string().trim().email("Informe um e-mail válido"),
  password: z.string().min(1, "Informe a senha"),
});

export const authRegisterSchema = z.object({
  email: z.string().trim().email("Informe um e-mail válido"),
  password: z.string().min(8, "A senha deve ter no mínimo 8 caracteres"),
  firstName: z.string().trim().max(100).optional(),
});

export const chatMessageSchema = z.object({
  message: z.string().trim().min(1, "message é obrigatório").max(4000),
  userId: z.string().max(100).optional(),
  context: z.record(z.string(), z.unknown()).optional(),
});

export const adminSetupSchema = z.object({
  password: z.string().min(8, "Senha deve ter no mínimo 8 caracteres."),
  // Segredo de instalação (ADMIN_SETUP_SECRET do servidor). Também aceito
  // via header x-admin-setup-secret. Sem ele o setup é recusado.
  setupSecret: z.string().max(500).optional(),
});

export const adminLoginSchema = z.object({
  password: z.string().min(1, "Senha obrigatória"),
});

export const adminPasswordSchema = z.object({
  current: z.string().min(1),
  newPassword: z.string().min(8, "Nova senha deve ter no mínimo 8 caracteres"),
});

/** POST /api/meta-reasoning/feedback (2.10) — gravado de verdade no banco. */
export const feedbackSchema = z.object({
  lotteryId: lotteryIdSchema.optional(),
  rating: z.number().int().min(1).max(5).optional(),
  message: z.string().trim().max(2000).optional(),
  feedback: z.string().trim().max(2000).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const aiProviderCreateSchema = z.object({
  type: z.string().trim().min(1).max(30),
  name: z.string().trim().min(1).max(100),
  model: z.string().trim().max(100).optional(),
  baseUrl: z.string().trim().url().max(200).optional(),
});

export const aiProviderUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    model: z.string().trim().max(100).optional(),
    baseUrl: z.string().trim().url().max(200).optional(),
    enabled: z.boolean().optional(),
    priority: z.number().int().min(0).max(100).optional(),
  })
  // Sem passthrough: campos desconhecidos (type, apiKey, contadores) são
  // descartados — mutação de provider é só admin + allowlist de baseUrl.
  .strip();

export const predictionSchema = z.object({
  lotteryId: lotteryIdSchema.default("megasena"),
  gamesCount: z.number().int().min(1).max(10).optional().default(3),
});

/** POST /api/analysis/:type/games — jogos sugeridos pelo motor (Fase 4). */
export const analysisGamesSchema = z.object({
  historyWindow: z.union([z.literal(10), z.literal(20), z.literal(30), z.literal(50), z.literal(100)]).optional(),
  gamesCount: z.number().int().min(1).max(MAX_GAMES_PER_REQUEST).optional().default(3),
  gameSize: z.number().int().min(1).max(100).optional(),
  logic: z.enum(["balanced", "hot", "cold"]).optional(),
  objective: objectiveSchema.optional(),
  specialChoice: specialChoiceSchema,
});

/** POST /api/analysis/learning/run — roda o aprendizado de uma modalidade. */
export const learningRunSchema = z.object({
  lotteryId: lotteryIdSchema,
});

export const aiAnalysisSchema = z.object({
  lotteryId: lotteryIdSchema,
  analysisType: z.string().trim().max(50).optional().default("prediction"),
});

/**
 * PUT /api/user/ai-keys/:provider — chave de API do próprio usuário.
 * A chave é validada só quanto ao formato (8–500 chars após trim); quem
 * diz se ela funciona é o POST .../test. model é opcional (curto); vazio
 * ou ausente = usar o modelo padrão do provedor.
 */
export const userAiKeySchema = z.object({
  apiKey: z
    .string()
    .trim()
    .min(8, "A chave deve ter no mínimo 8 caracteres")
    .max(500, "A chave deve ter no máximo 500 caracteres"),
  model: z.string().trim().max(100, "Modelo muito longo").optional(),
});

/** POST /api/mcp/analyze — query e lottery_id obrigatórios. */
export const mcpAnalyzeSchema = z.object({
  query: z.string().trim().min(1, "query é obrigatória").max(4000),
  lottery_id: lotteryIdSchema,
});

/**
 * Valida req.body contra o esquema. Em caso de erro responde 400 com a lista
 * de problemas e devolve null; em caso de sucesso devolve o corpo tipado.
 */
export function parseBody<T>(schema: z.ZodType<T>, req: Request, res: Response): T | null {
  const result = schema.safeParse(req.body ?? {});
  if (!result.success) {
    res.status(400).json({
      message: "Dados inválidos",
      issues: result.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
    return null;
  }
  return result.data;
}
