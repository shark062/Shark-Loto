/**
 * @workspace/lottery-engine — motor estatístico de loterias (Fase 4).
 *
 * TypeScript puro, 100% offline: o mesmo código roda no servidor (Node) e no
 * navegador. Recebe sorteios como entrada e calcula tudo localmente.
 * Nenhuma função aqui faz fetch, lê banco ou afirma prever resultados.
 */
export * from "./rules";
export * from "./types";
export * from "./engine";
export * from "./learning";
export * from "./strategy";
export * from "./alternative";


export * from "./portfolio";

export * from "./wheeling";

export * from "./coverage/types";
export * from "./coverage/directives";
export * from "./coverage/facade";
export * from "./coverage/registry";
export * from "./coverage/metrics";
export * from "./coverage/guarantee/verifier";

export * from "./coverage/validation";
