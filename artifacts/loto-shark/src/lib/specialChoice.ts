/**
 * Escolha especial do jogo (etapa 2 do prêmio):
 * - Timemania: time do coração — um dos 80 clubes do volante.
 * - Dia de Sorte: mês da sorte — janeiro a dezembro.
 *
 * A escolha é guardada no jogo (special_choice) e a conferência soma a
 * faixa de time/mês quando ela bate com o sorteado. Sem escolha guardada,
 * essa faixa nunca é inventada.
 *
 * Lista de times: os 80 clubes participantes da Timemania em ordem
 * alfabética, como aparecem no volante (lista atualizada em dezembro de
 * 2026; fonte: Wikipédia "Timemania", consultada em 2026-12-09 — não havia
 * lista no código nem na fonte de resultados). Grafia no formato da fonte
 * de resultados ("Manaus/AM") para a comparação bater; a conferência no
 * servidor é robusta a caixa/acentos/UF de qualquer forma.
 */
export const TIMEMANIA_TEAMS: string[] = [
  "ABC/RN",
  "Águia de Marabá/PA",
  "Altos/PI",
  "Amazonas/AM",
  "América/MG",
  "América/RN",
  "Anápolis/GO",
  "Aparecidense/GO",
  "ASA/AL",
  "Athletic/MG",
  "Athletico/PR",
  "Atlético/GO",
  "Atlético/MG",
  "Avaí/SC",
  "Bahia/BA",
  "Barra/SC",
  "Botafogo/PB",
  "Botafogo/RJ",
  "Botafogo/SP",
  "Bragantino/SP",
  "Brasil/RS",
  "Brasiliense/DF",
  "Brusque/SC",
  "Cascavel/PR",
  "Caxias/RS",
  "Ceará/CE",
  "Chapecoense/SC",
  "Confiança/SE",
  "Corinthians/SP",
  "Coritiba/PR",
  "CRB/AL",
  "Criciúma/SC",
  "Cruzeiro/MG",
  "CSA/AL",
  "Cuiabá/MT",
  "Ferroviária/SP",
  "Ferroviário/CE",
  "Figueirense/SC",
  "Flamengo/RJ",
  "Floresta/CE",
  "Fluminense/RJ",
  "Fortaleza/CE",
  "Goiás/GO",
  "Grêmio/RS",
  "Guarani/SP",
  "Inter de Limeira/SP",
  "Internacional/RS",
  "Itabaiana/SE",
  "Ituano/SP",
  "Juventude/RS",
  "Londrina/PR",
  "Manaus/AM",
  "Maranhão/MA",
  "Maringá/PR",
  "Mirassol/SP",
  "Náutico/PE",
  "Nova Iguaçu/RJ",
  "Novorizontino/SP",
  "Operário/PR",
  "Palmeiras/SP",
  "Paysandu/PA",
  "Ponte Preta/SP",
  "Porto Velho/RO",
  "Remo/PA",
  "Retrô/PE",
  "Sampaio Corrêa/MA",
  "Santa Cruz/PE",
  "Santos/SP",
  "São Bernardo/SP",
  "São José/RS",
  "São Paulo/SP",
  "Sousa/PB",
  "Sport Recife/PE",
  "Tocantinópolis/TO",
  "Tombense/MG",
  "Vasco da Gama/RJ",
  "Vila Nova/GO",
  "Vitória/BA",
  "Volta Redonda/RJ",
  "Ypiranga/RS",
];

export const LUCKY_MONTHS: string[] = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

/** true para as modalidades com escolha especial (time/mês). */
export function hasSpecialChoice(lotteryId: string | undefined | null): boolean {
  return lotteryId === "timemania" || lotteryId === "diadesorte";
}
