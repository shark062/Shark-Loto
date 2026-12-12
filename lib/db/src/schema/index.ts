import { pgTable, text, serial, integer, numeric, boolean, timestamp, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// ── Usuários (auth real — 2.1) ──────────────────────────────────────────────
// Senhas NUNCA são guardadas em claro: passwordHash guarda "salt:hash" (scrypt,
// mesmos parâmetros do painel admin). isPremium é sempre false por enquanto:
// premium só será concedido após pagamento real (ver 2.3).
export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  name: text("name"),
  passwordHash: text("password_hash").notNull(),
  isPremium: boolean("is_premium").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("users_email_unique_idx").on(table.email),
]);

export type User = typeof usersTable.$inferSelect;

export const userGamesTable = pgTable("user_games", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => usersTable.id),
  lotteryId: text("lottery_id").notNull(),
  selectedNumbers: jsonb("selected_numbers").notNull().$type<number[]>(),
  // Escolha especial do jogo (etapa 2 do prêmio): time do coração na
  // Timemania ("Manaus/AM") ou mês da sorte no Dia de Sorte ("Novembro").
  // NULL nas demais modalidades e em jogos antigos — sem escolha guardada,
  // a faixa de time/mês nunca é inventada na conferência.
  specialChoice: text("special_choice"),
  // Modo de conferência: "official" (rateio da Caixa, padrão e jogos
  // antigos) ou "alternative" (tabela fixa da loteria alternativa —
  // ver lib/lottery-engine/src/alternative.ts). ticketValue é o valor
  // do bilhete na alternativa (padrão R$ 1); prêmio escala proporcional
  // a ele, limitado à premiação máxima da linha (suposição a confirmar).
  checkMode: text("check_mode").notNull().default("official"),
  ticketValue: numeric("ticket_value").notNull().default("1"),
  // Valor realmente pago pelo bilhete, quando o usuário informa
  // (conferência de bilhetes colados). NULL = sem valor conhecido —
  // o histórico de gastos nunca inventa gasto para esses jogos.
  paidValue: numeric("paid_value"),
  strategy: text("strategy").notNull().default("mixed"),
  confidence: numeric("confidence"),
  reasoning: text("reasoning"),
  dataSource: text("data_source"),
  sharkScore: numeric("shark_score"),
  sharkOrigem: text("shark_origem"),
  sharkContexto: jsonb("shark_contexto"),
  matches: integer("matches").notNull().default(0),
  prizeWon: text("prize_won").notNull().default("0"),
  contestNumber: integer("contest_number"),
  // Comemoração de premiação vista uma única vez: celebrationSeenAt é
  // quando o usuário visualizou a comemoração deste jogo e
  // celebrationSeenPrize é o valor do prêmio que foi comemorado. Se o
  // prêmio mudar depois (preenchimento retroativo do rateio), o valor
  // difere e a comemoração volta a ficar pendente — uma vez para o
  // novo valor. Prêmios anteriores a esta coluna nascem marcados como
  // vistos na migration (sem comemoração em massa retroativa).
  celebrationSeenAt: timestamp("celebration_seen_at"),
  celebrationSeenPrize: text("celebration_seen_prize"),
  status: text("status").notNull().default("pending"),
  hits: integer("hits").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("user_games_user_id_idx").on(table.userId),
]);

export const insertUserGameSchema = createInsertSchema(userGamesTable).omit({ id: true, createdAt: true });
export type InsertUserGame = z.infer<typeof insertUserGameSchema>;
export type UserGame = typeof userGamesTable.$inferSelect;

export const aiProvidersTable = pgTable("ai_providers", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  name: text("name").notNull(),
  apiKey: text("api_key").notNull(),
  model: text("model").notNull(),
  baseUrl: text("base_url").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  priority: integer("priority").notNull().default(0),
  successRate: numeric("success_rate").notNull().default("0.7"),
  totalCalls: integer("total_calls").notNull().default(0),
  successCalls: integer("success_calls").notNull().default(0),
  avgLatencyMs: numeric("avg_latency_ms").notNull().default("0"),
  lastUsed: text("last_used"),
  lastError: text("last_error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type AiProvider = typeof aiProvidersTable.$inferSelect;

export const appSettingsTable = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Feedback do meta-reasoning (2.10) — gravado de verdade, não sucesso falso.
export const metaFeedbackTable = pgTable("meta_feedback", {
  id: serial("id").primaryKey(),
  lotteryId: text("lottery_id"),
  rating: integer("rating"),
  message: text("message"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type MetaFeedback = typeof metaFeedbackTable.$inferSelect;

// ── Histórico de sorteios (7.2 — Fase 4) ─────────────────────────────────────
// Cada sorteio novo é persistido aqui (um por concurso por modalidade).
// Alimenta o aprendizado contínuo e serve de fonte offline quando a Caixa
// está inacessível. `stale` marca sorteios vindos do fallback estático
// (junho/2026) — eles nunca alimentam a análise como se fossem atuais.
export const drawHistoryTable = pgTable("draw_history", {
  id: serial("id").primaryKey(),
  lotteryId: text("lottery_id").notNull(),
  contestNumber: integer("contest_number").notNull(),
  numbers: jsonb("numbers").notNull().$type<number[]>(),
  // Extras da etapa 2 do prêmio (quando a fonte os traz): dezenas do 2º
  // sorteio da Dupla Sena e time/mês sorteados — para o catch-up do
  // aprendizado conferir o prêmio completo mesmo fora do concurso atual.
  secondDrawNumbers: jsonb("second_draw_numbers").$type<number[]>(),
  drawnTeam: text("drawn_team"),
  drawnMonth: text("drawn_month"),
  drawDate: text("draw_date"),
  source: text("source"),
  stale: boolean("stale").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("draw_history_lottery_contest_unique_idx").on(table.lotteryId, table.contestNumber),
  index("draw_history_lottery_id_idx").on(table.lotteryId),
]);

export type DrawHistory = typeof drawHistoryTable.$inferSelect;

// ── Estado do aprendizado contínuo (Fase 4) ────────────────────────────────
// Uma linha por modalidade: mistura atual das 3 lógicas do motor, jogos
// conferidos e acertos totais vs esperados. O aprendizado NUNCA afirma
// aumentar a chance de acerto futuro — só ajusta os pesos dos padrões
// históricos (ver lib/lottery-engine/src/learning.ts).
export const learningStateTable = pgTable("learning_state", {
  lotteryId: text("lottery_id").primaryKey(),
  mix: jsonb("mix").notNull().$type<Record<string, number>>(),
  gamesScored: integer("games_scored").notNull().default(0),
  totalHits: integer("total_hits").notNull().default(0),
  expectedHits: numeric("expected_hits").notNull().default("0"),
  perLogic: jsonb("per_logic").notNull().$type<Record<string, { games: number; hits: number; expectedHits: number }>>(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type LearningState = typeof learningStateTable.$inferSelect;

// ── Eventos de aprendizado (auditoria do re-peso) ───────────────────────────
export const learningEventsTable = pgTable("learning_events", {
  id: serial("id").primaryKey(),
  lotteryId: text("lottery_id").notNull(),
  contestNumber: integer("contest_number"),
  gamesScored: integer("games_scored").notNull().default(0),
  avgHits: numeric("avg_hits"),
  expectedAvgHits: numeric("expected_avg_hits"),
  weightsBefore: jsonb("weights_before"),
  weightsAfter: jsonb("weights_after"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("learning_events_lottery_id_idx").on(table.lotteryId),
  index("learning_events_lottery_contest_idx").on(table.lotteryId, table.contestNumber),
]);

export type LearningEvent = typeof learningEventsTable.$inferSelect;

// ── Jogos-sonda do aprendizado autônomo ────────────────────────────────────
// Jogos gerados pelo próprio sistema (3 por lógica) para o próximo concurso,
// mesmo sem nenhum usuário jogando. Quando o resultado sai, são pontuados e
// entram no mesmo re-peso dos jogos de usuários. Não pertencem a usuário
// nenhum: nunca aparecem nas telas nem nas estatísticas de usuário.
export const learningProbesTable = pgTable("learning_probes", {
  id: serial("id").primaryKey(),
  lotteryId: text("lottery_id").notNull(),
  contestNumber: integer("contest_number").notNull(),
  logic: text("logic").notNull(),
  numbers: jsonb("numbers").notNull().$type<number[]>(),
  hits: integer("hits"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  scoredAt: timestamp("scored_at"),
}, (table) => [
  index("learning_probes_lottery_contest_idx").on(table.lotteryId, table.contestNumber),
]);

export type LearningProbe = typeof learningProbesTable.$inferSelect;

// ── Chaves de API do usuário (Provedores IA) ────────────────────────────────
// Cada usuário pode salvar a própria chave de cada provedor. A chave NUNCA é
// guardada em texto puro: encryptedKey guarda "iv:tag:ciphertext" (base64,
// AES-256-GCM, chave derivada do AUTH_JWT_SECRET — ver lib/userAiKeys.ts da
// API). keyHint são só os últimos 4 caracteres, para a tela mostrar
// "••••abcd" sem revelar a chave. Uma chave por (usuário, provedor): salvar
// de novo substitui a anterior.
export const userAiKeysTable = pgTable("user_ai_keys", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  provider: text("provider").notNull(),
  encryptedKey: text("encrypted_key").notNull(),
  keyHint: text("key_hint").notNull(),
  model: text("model"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("user_ai_keys_user_provider_unique_idx").on(table.userId, table.provider),
]);

export type UserAiKey = typeof userAiKeysTable.$inferSelect;
