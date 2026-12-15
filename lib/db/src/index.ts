import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

const connectionString = process.env.NEON_DATABASE_URL || process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "NEON_DATABASE_URL ou DATABASE_URL deve estar definido.",
  );
}

// Identificação segura do destino: nunca registra nem devolve usuário, senha,
// host completo ou nome do banco. Usado para impedir que a validação grave no Neon.
export function getDatabaseTargetInfo(): { provider: "neon" | "render-postgres" | "other-postgres" | "unknown"; resourceId: string | null } {
  try {
    const hostname = new URL(connectionString!).hostname.toLowerCase();
    if (hostname.includes("neon.tech") || hostname.includes("neon")) {
      return { provider: "neon", resourceId: null };
    }
    if (hostname.startsWith("dpg-")) {
      return { provider: "render-postgres", resourceId: hostname.split(".")[0] };
    }
    if (hostname.includes("render.com")) {
      return { provider: "render-postgres", resourceId: null };
    }
    return { provider: "other-postgres", resourceId: null };
  } catch {
    return { provider: "unknown", resourceId: null };
  }
}

const databaseTarget = getDatabaseTargetInfo();
console.info(`[Database] provider=${databaseTarget.provider} resource=${databaseTarget.resourceId ?? "unidentified"}`);

const isLocalhost =
  connectionString.includes("localhost") ||
  connectionString.includes("127.0.0.1");

export const pool = new Pool({
  connectionString,
  ssl: isLocalhost ? undefined : { rejectUnauthorized: false },
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 30000,
  max: 5,
});

export const db = drizzle(pool, { schema });

export async function runMigrations(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS "users" (
        "id" serial PRIMARY KEY,
        "email" text NOT NULL,
        "name" text,
        "password_hash" text NOT NULL,
        "is_premium" boolean NOT NULL DEFAULT false,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS "users_email_unique_idx" ON "users" ("email");

      CREATE TABLE IF NOT EXISTS "user_games" (
        "id" serial PRIMARY KEY,
        "lottery_id" text NOT NULL,
        "selected_numbers" jsonb NOT NULL,
        "strategy" text NOT NULL DEFAULT 'mixed',
        "confidence" numeric,
        "reasoning" text,
        "data_source" text,
        "shark_score" numeric,
        "shark_origem" text,
        "shark_contexto" jsonb,
        "matches" integer NOT NULL DEFAULT 0,
        "prize_won" text NOT NULL DEFAULT '0',
        "contest_number" integer,
        "status" text NOT NULL DEFAULT 'pending',
        "hits" integer NOT NULL DEFAULT 0,
        "created_at" timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS "ai_providers" (
        "id" text PRIMARY KEY,
        "type" text NOT NULL,
        "name" text NOT NULL,
        "api_key" text NOT NULL,
        "model" text NOT NULL,
        "base_url" text NOT NULL,
        "enabled" boolean NOT NULL DEFAULT true,
        "priority" integer NOT NULL DEFAULT 0,
        "success_rate" numeric NOT NULL DEFAULT '0.7',
        "total_calls" integer NOT NULL DEFAULT 0,
        "success_calls" integer NOT NULL DEFAULT 0,
        "avg_latency_ms" numeric NOT NULL DEFAULT '0',
        "last_used" text,
        "last_error" text,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS "app_settings" (
        "key" text PRIMARY KEY,
        "value" text NOT NULL,
        "updated_at" timestamp NOT NULL DEFAULT now()
      );

      -- Feedback do meta-reasoning (2.10): antes o endpoint devolvia
      -- sucesso falso sem gravar nada; agora persiste de verdade.
      CREATE TABLE IF NOT EXISTS "meta_feedback" (
        "id" serial PRIMARY KEY,
        "lottery_id" text,
        "rating" integer,
        "message" text,
        "metadata" jsonb,
        "created_at" timestamp NOT NULL DEFAULT now()
      );

      -- Isolamento por usuário (2.2): cada jogo pertence a um usuário.
      -- Jogos antigos (user_id NULL) ficam órfãos e não aparecem para ninguém.
      ALTER TABLE "user_games" ADD COLUMN IF NOT EXISTS "user_id" integer REFERENCES "users" ("id");
      CREATE INDEX IF NOT EXISTS "user_games_user_id_idx" ON "user_games" ("user_id");

      -- Etapa 2 do prêmio: escolha especial do jogo (time do coração na
      -- Timemania / mês da sorte no Dia de Sorte). NULL = sem escolha
      -- guardada (jogos antigos e demais modalidades) — a faixa de
      -- time/mês não é inventada para esses jogos.
      ALTER TABLE "user_games" ADD COLUMN IF NOT EXISTS "special_choice" text;

      -- Conferência alternativa: modo do jogo ("official" = rateio da
      -- Caixa, padrão/jogos antigos; "alternative" = tabela fixa) e valor
      -- do bilhete na alternativa (padrão R$ 1).
      ALTER TABLE "user_games" ADD COLUMN IF NOT EXISTS "check_mode" text NOT NULL DEFAULT 'official';
      ALTER TABLE "user_games" ADD COLUMN IF NOT EXISTS "ticket_value" numeric NOT NULL DEFAULT 1;
      ALTER TABLE "user_games" ADD COLUMN IF NOT EXISTS "paid_value" numeric;

      -- Comemoração de premiação uma única vez (por usuário/jogo/prêmio):
      -- celebration_seen_at/celebration_seen_prize registram que o usuário
      -- já visualizou a comemoração daquele prêmio, em qualquer aparelho.
      -- Na PRIMEIRA vez que a coluna é criada, prêmios já existentes são
      -- marcados como vistos (backfill só nesse momento) para não disparar
      -- comemoração em massa retroativa no primeiro acesso após o deploy.
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'user_games' AND column_name = 'celebration_seen_at'
        ) THEN
          ALTER TABLE "user_games" ADD COLUMN "celebration_seen_at" timestamp;
          ALTER TABLE "user_games" ADD COLUMN "celebration_seen_prize" text;
          UPDATE "user_games"
             SET "celebration_seen_at" = now(),
                 "celebration_seen_prize" = "prize_won"
           WHERE "prize_won" ~ '^[0-9]+([.,][0-9]+)?$'
             AND replace("prize_won", ',', '.')::numeric > 0;
        END IF;
      END $$;

      -- Histórico de sorteios (7.2 — Fase 4): um sorteio por concurso.
      CREATE TABLE IF NOT EXISTS "draw_history" (
        "id" serial PRIMARY KEY,
        "lottery_id" text NOT NULL,
        "contest_number" integer NOT NULL,
        "numbers" jsonb NOT NULL,
        "draw_date" text,
        "source" text,
        "stale" boolean NOT NULL DEFAULT false,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS "draw_history_lottery_contest_unique_idx" ON "draw_history" ("lottery_id", "contest_number");
      CREATE INDEX IF NOT EXISTS "draw_history_lottery_id_idx" ON "draw_history" ("lottery_id");

      -- Etapa 2 do prêmio no histórico: 2º sorteio (Dupla Sena) e
      -- time/mês sorteados, quando a fonte os traz — o catch-up do
      -- aprendizado confere o prêmio completo com esses extras.
      ALTER TABLE "draw_history" ADD COLUMN IF NOT EXISTS "second_draw_numbers" jsonb;
      ALTER TABLE "draw_history" ADD COLUMN IF NOT EXISTS "drawn_team" text;
      ALTER TABLE "draw_history" ADD COLUMN IF NOT EXISTS "drawn_month" text;

      -- Estado do aprendizado contínuo (Fase 4): mistura das lógicas do motor
      -- por modalidade + acertos conferidos vs esperados.
      CREATE TABLE IF NOT EXISTS "learning_state" (
        "lottery_id" text PRIMARY KEY,
        "mix" jsonb NOT NULL,
        "games_scored" integer NOT NULL DEFAULT 0,
        "total_hits" integer NOT NULL DEFAULT 0,
        "expected_hits" numeric NOT NULL DEFAULT '0',
        "per_logic" jsonb NOT NULL,
        "updated_at" timestamp NOT NULL DEFAULT now()
      );

      -- Eventos de aprendizado (auditoria de cada re-peso).
      CREATE TABLE IF NOT EXISTS "learning_events" (
        "id" serial PRIMARY KEY,
        "lottery_id" text NOT NULL,
        "contest_number" integer,
        "games_scored" integer NOT NULL DEFAULT 0,
        "avg_hits" numeric,
        "expected_avg_hits" numeric,
        "weights_before" jsonb,
        "weights_after" jsonb,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "learning_events_lottery_id_idx" ON "learning_events" ("lottery_id");
      CREATE INDEX IF NOT EXISTS "learning_events_lottery_contest_idx" ON "learning_events" ("lottery_id", "contest_number");

      -- Jogos-sonda do aprendizado autônomo: 9 por concurso (3 por lógica),
      -- gerados pelo sistema mesmo sem usuários. Pontuados quando o
      -- resultado sai; nunca aparecem para usuários.
      CREATE TABLE IF NOT EXISTS "learning_probes" (
        "id" serial PRIMARY KEY,
        "lottery_id" text NOT NULL,
        "contest_number" integer NOT NULL,
        "logic" text NOT NULL,
        "numbers" jsonb NOT NULL,
        "hits" integer,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "scored_at" timestamp
      );
      CREATE INDEX IF NOT EXISTS "learning_probes_lottery_contest_idx" ON "learning_probes" ("lottery_id", "contest_number");

      -- Chaves de API do usuário (Provedores IA): a chave é guardada
      -- criptografada (AES-256-GCM, "iv:tag:ciphertext" em base64) — nunca
      -- em texto puro. key_hint = últimos 4 caracteres, só para exibição
      -- mascarada. Uma chave por (usuário, provedor).
      CREATE TABLE IF NOT EXISTS "user_ai_keys" (
        "id" serial PRIMARY KEY,
        "user_id" integer NOT NULL REFERENCES "users" ("id"),
        "provider" text NOT NULL,
        "encrypted_key" text NOT NULL,
        "key_hint" text NOT NULL,
        "model" text,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS "user_ai_keys_user_provider_unique_idx" ON "user_ai_keys" ("user_id", "provider");
    `);
  } finally {
    client.release();
  }
}

export * from "./schema";
