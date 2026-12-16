import type { CoverageStrategy } from "./types";

export interface ModalityDirective {
  lotteryId: string;
  defaultStrategy: Exclude<CoverageStrategy, "auto" | "random">;
  allowedStrategies: Exclude<CoverageStrategy, "auto">[];
  recommendedGroupSize?: number;
  minGuarantee?: { hits: number };
  maxGroupSize?: number;
  /** Ticket cost in cents by ticket size. Zero means caller must provide current price. */
  ticketCost: Record<number, number>;
  maxIterations: number;
  timeoutMs: number;
  rationale: string;
}

const d = (input: Omit<ModalityDirective, "maxIterations" | "timeoutMs"> & Partial<Pick<ModalityDirective, "maxIterations" | "timeoutMs">>): ModalityDirective => ({
  maxIterations: 6000, timeoutMs: 4500, ...input,
});

export const MODALITY_DIRECTIVES: Record<string, ModalityDirective> = {
  lotofacil: d({ lotteryId: "lotofacil", defaultStrategy: "sa", allowedStrategies: ["random","greedy","sa","legacy"], recommendedGroupSize: 18, minGuarantee: { hits: 13 }, maxGroupSize: 20, maxIterations: 6000, timeoutMs: 4500, ticketCost: { 15: 0, 16: 0, 17: 0, 18: 0, 19: 0, 20: 0 }, rationale: "O relatório mediu ganho em P(algum jogo ≥11) de 71,7% para 78,0% em dez jogos; otimização de cobertura, sem previsão do sorteio." }),
  lotomania: d({ lotteryId: "lotomania", defaultStrategy: "wheeling", allowedStrategies: ["random","wheeling","legacy"], recommendedGroupSize: 50, minGuarantee: { hits: 15 }, maxGroupSize: 50, ticketCost: { 50: 0 }, rationale: "Ganho em faixas ≥15 é nulo com dez jogos; valor está em garantias condicionais e desdobramento, sem prometer ganho de faixa." }),
  megasena: d({ lotteryId: "megasena", defaultStrategy: "greedy", allowedStrategies: ["random","greedy","legacy"], recommendedGroupSize: 12, minGuarantee: { hits: 4 }, maxGroupSize: 15, ticketCost: { 6: 0, 7: 0, 8: 0, 9: 0, 10: 0, 11: 0, 12: 0, 13: 0, 14: 0, 15: 0 }, rationale: "O relatório mediu aumento de cobertura do grupo de 5,8% para 69,7% em dez jogos; isso não aumenta a chance da sena." }),
  quina: d({ lotteryId: "quina", defaultStrategy: "greedy", allowedStrategies: ["random","greedy","legacy"], recommendedGroupSize: 10, minGuarantee: { hits: 3 }, maxGroupSize: 15, ticketCost: { 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0, 11: 0, 12: 0, 13: 0, 14: 0, 15: 0 }, rationale: "O universo C(80,5) é grande; o grupo reduzido permite otimização aproximada de cobertura, sem garantia global do universo." }),
  duplasena: d({ lotteryId: "duplasena", defaultStrategy: "greedy", allowedStrategies: ["random","greedy","legacy"], recommendedGroupSize: 12, minGuarantee: { hits: 4 }, maxGroupSize: 15, ticketCost: { 6: 0, 7: 0, 8: 0, 9: 0, 10: 0, 11: 0, 12: 0, 13: 0, 14: 0, 15: 0 }, rationale: "Dois sorteios independentes compartilham o volante; a diretriz otimiza cobertura de dezenas no grupo e não promete prêmio máximo." }),
  timemania: d({ lotteryId: "timemania", defaultStrategy: "greedy", allowedStrategies: ["random","greedy","legacy"], recommendedGroupSize: 10, minGuarantee: { hits: 3 }, maxGroupSize: 10, ticketCost: { 10: 0 }, rationale: "O volante fixa dez dezenas; o grupo coincide com o tamanho máximo da aposta e a cobertura é condicionada ao grupo." }),
  diadesorte: d({ lotteryId: "diadesorte", defaultStrategy: "greedy", allowedStrategies: ["random","greedy","legacy"], recommendedGroupSize: 12, minGuarantee: { hits: 4 }, maxGroupSize: 15, ticketCost: { 7: 0, 8: 0, 9: 0, 10: 0, 11: 0, 12: 0, 13: 0, 14: 0, 15: 0 }, rationale: "Universo de 31 dezenas; cobertura combinatória sobre grupo reduzido, sem extrapolar a garantia para fora dele." }),
  supersete: d({ lotteryId: "supersete", defaultStrategy: "cartesian", allowedStrategies: ["random","cartesian","legacy"], recommendedGroupSize: 10, minGuarantee: { hits: 1 }, maxGroupSize: 10, ticketCost: { 7: 0 }, rationale: "Não é seleção de dezenas: são sete colunas independentes com repetição de dígitos. Greedy e SA de subconjuntos não se aplicam." }),
  maismilionaria: d({ lotteryId: "maismilionaria", defaultStrategy: "greedy", allowedStrategies: ["random","greedy","legacy"], recommendedGroupSize: 12, minGuarantee: { hits: 3 }, maxGroupSize: 12, ticketCost: { 6: 0, 7: 0, 8: 0, 9: 0, 10: 0, 11: 0, 12: 0 }, rationale: "Duas matrizes independentes (dezenas e trevos); a primeira versão mede somente a matriz principal e não emite garantia conjunta." }),
  super6: d({ lotteryId: "super6", defaultStrategy: "greedy", allowedStrategies: ["random","greedy","legacy"], recommendedGroupSize: 20, minGuarantee: { hits: 4 }, maxGroupSize: 30, ticketCost: { 14: 0, 15: 0, 16: 0, 17: 0, 18: 0, 19: 0, 20: 0, 21: 0, 22: 0, 23: 0, 24: 0, 25: 0, 26: 0, 27: 0, 28: 0, 29: 0, 30: 0 }, rationale: "Volante alternativo com seis dezenas sorteadas; a diretriz limita a cobertura ao grupo selecionado." }),
  super5: d({ lotteryId: "super5", defaultStrategy: "greedy", allowedStrategies: ["random","greedy","legacy"], recommendedGroupSize: 20, minGuarantee: { hits: 3 }, maxGroupSize: 30, ticketCost: { 13: 0, 14: 0, 15: 0, 16: 0, 17: 0, 18: 0, 19: 0, 20: 0, 21: 0, 22: 0, 23: 0, 24: 0, 25: 0, 26: 0, 27: 0, 28: 0, 29: 0, 30: 0 }, rationale: "Volante alternativo com cinco dezenas sorteadas; a cobertura é combinatória dentro do grupo, não uma previsão." }),
  lotinha: d({ lotteryId: "lotinha", defaultStrategy: "sa", allowedStrategies: ["random","greedy","sa","legacy"], recommendedGroupSize: 18, minGuarantee: { hits: 13 }, maxGroupSize: 20, maxIterations: 6000, timeoutMs: 4500, ticketCost: { 15: 0, 16: 0, 17: 0, 18: 0, 19: 0, 20: 0 }, rationale: "Estrutura de sorteio idêntica à Lotofácil; a diretriz aplica otimização de cobertura, sujeita a validação própria da modalidade." }),
  chispaloto: d({ lotteryId: "chispaloto", defaultStrategy: "greedy", allowedStrategies: ["random","greedy","legacy"], recommendedGroupSize: 12, minGuarantee: { hits: 3 }, maxGroupSize: 19, ticketCost: { 6: 0, 7: 0, 8: 0, 9: 0, 10: 0, 11: 0, 12: 0, 13: 0, 14: 0, 15: 0, 16: 0, 17: 0, 18: 0, 19: 0 }, rationale: "Universo 1–28, jogo de seis e sorteio de cinco; cobertura de grupo deve ser medida sem inferir tendência histórica." }),
};

/** Custo em centavos: valor configurado na diretriz prevalece; fallback vem da requisição/API. */
export function getTicketCost(lotteryId: string, ticketSize: number, fallback = 0): number {
  const configured = MODALITY_DIRECTIVES[lotteryId]?.ticketCost[ticketSize];
  return typeof configured === "number" && configured > 0 ? configured : fallback;
}
