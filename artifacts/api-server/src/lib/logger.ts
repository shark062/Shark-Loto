import pino from "pino";

const isProduction = process.env.NODE_ENV === "production";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: [
    "req.headers.authorization",
    "req.headers.cookie",
    "res.headers['set-cookie']",
    // Chaves de API do usuário nunca vão para o log (nem se algum objeto
    // com esses campos for logado por engano).
    "apiKey",
    "*.apiKey",
    "encryptedKey",
    "*.encryptedKey",
  ],
  ...(isProduction
    ? {}
    : {
        transport: {
          target: "pino-pretty",
          options: { colorize: true },
        },
      }),
});
