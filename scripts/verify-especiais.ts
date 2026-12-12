/**
 * Verificação da seção "Concursos especiais" da Home.
 * Rodar: artifacts/api-server/node_modules/.bin/esbuild scripts/verify-especiais.ts
 *        --bundle --platform=node --format=esm --outfile=/tmp/verify-especiais.mjs
 *        && node /tmp/verify-especiais.mjs   (a partir da raiz do repo)
 */
import { readFileSync } from "node:fs";
import {
  SPECIAL_CONTESTS,
  SPECIAL_WINDOW_DAYS_BEFORE,
  activeSpecialContests,
  countdownLabel,
  easterSunday,
  nextSpecialContest,
  parseBRL,
  specialContestDate,
} from "../artifacts/loto-shark/src/lib/specialContests";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log(`PASS ${name}`);
  } else {
    failed++;
    console.log(`FAIL ${name} ${detail}`);
  }
}
const fmt = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// ── Os quatro especiais vigentes e suas modalidades base ────────────────────
check("são 4 especiais", SPECIAL_CONTESTS.length === 4);
const byId = Object.fromEntries(SPECIAL_CONTESTS.map((c) => [c.id, c]));
check("Mega da Virada → megasena", byId["mega-da-virada"]?.lotteryId === "megasena");
check("Independência → lotofacil", byId["lotofacil-da-independencia"]?.lotteryId === "lotofacil");
check("Quina de São João → quina", byId["quina-de-sao-joao"]?.lotteryId === "quina");
check("Dupla de Páscoa → duplasena", byId["dupla-de-pascoa"]?.lotteryId === "duplasena");

// ── Regras de data com anos conhecidos ──────────────────────────────────────
check("Páscoa 2026 = 05/04", fmt(easterSunday(2026)) === "2026-04-05", fmt(easterSunday(2026)));
check("Páscoa 2027 = 28/03", fmt(easterSunday(2027)) === "2027-03-28", fmt(easterSunday(2027)));
check(
  "Dupla de Páscoa 2026 = 04/04 (sábado anterior)",
  fmt(specialContestDate("dupla-de-pascoa", 2026)) === "2026-04-04",
);
check(
  "Quina de São João 2026 = último sábado de junho (27/06)",
  fmt(specialContestDate("quina-de-sao-joao", 2026)) === "2026-06-27",
  fmt(specialContestDate("quina-de-sao-joao", 2026)),
);
check(
  "Independência 2026 = meados de setembro (15/09)",
  fmt(specialContestDate("lotofacil-da-independencia", 2026)) === "2026-09-15",
);
check(
  "Mega da Virada 2026 = 01/01/2027 (exceção Caixa)",
  fmt(specialContestDate("mega-da-virada", 2026)) === "2027-01-01",
);
check(
  "Mega da Virada 2027 = 31/12/2027 (regra típica)",
  fmt(specialContestDate("mega-da-virada", 2027)) === "2027-12-31",
);

// ── Janela de temporada: fora dela, nenhum card ─────────────────────────────
check("janela abre 45 dias antes", SPECIAL_WINDOW_DAYS_BEFORE === 45);
// 11/12/2026: só a Mega da Virada (01/01/2027) está na janela.
const now = new Date(2026, 11, 11, 18, 47);
const active = activeSpecialContests(now);
check("11/12/2026: só 1 especial na Home", active.length === 1, `veio ${active.length}`);
check("é a Mega da Virada 2026", active[0]?.contest.id === "mega-da-virada" && active[0]?.editionYear === 2026);
check("faltam 21 dias", active[0]?.daysUntil === 21, `veio ${active[0]?.daysUntil}`);
check("destaque de próximo", active[0]?.isNext === true);
// Fora de qualquer janela (ex.: 20/01, 10/05, 20/07): seção não existe.
for (const [label, d] of [
  ["20/01/2027", new Date(2027, 0, 20)],
  ["10/05/2027", new Date(2027, 4, 10)],
  ["20/07/2027", new Date(2027, 6, 20)],
] as const) {
  check(`fora da janela (${label}): nenhum card`, activeSpecialContests(d).length === 0);
}
// Bordas da janela da Virada 2026 (sorteio 01/01/2027):
check("46 dias antes: ainda fora", activeSpecialContests(new Date(2026, 10, 16)).length === 0);
check("45 dias antes: entra na janela", activeSpecialContests(new Date(2026, 10, 17)).length === 1);
check("dia do sorteio: aparece (É hoje)", activeSpecialContests(new Date(2027, 0, 1))[0]?.daysUntil === 0);
check("dia seguinte: ainda aparece", activeSpecialContests(new Date(2027, 0, 2))[0]?.daysUntil === -1);
check("2 dias depois: fecha", activeSpecialContests(new Date(2027, 0, 3)).length === 0);

// Virada do ano na próxima edição (regra anual).
const virada = byId["mega-da-virada"];
const onDay = nextSpecialContest(virada, new Date(2027, 0, 1, 10, 0));
check("01/01/2027: Virada 2026 é hoje (0 dias)", onDay.editionYear === 2026 && onDay.daysUntil === 0);
const after = nextSpecialContest(virada, new Date(2027, 0, 2, 10, 0));
check(
  "02/01/2027: próxima é a Virada 2027 em 31/12",
  after.editionYear === 2027 && fmt(after.drawDate) === "2027-12-31",
);

// ── Fonte em tempo real (dados da Caixa) ────────────────────────────────────
check("parseBRL bilhão", parseBRL("R$ 1.000.000.000,00") === 1_000_000_000);
check("parseBRL zero/inválido", parseBRL("R$ 0,00") === 0 && parseBRL(undefined) === 0);

// Dentro da janela SEM confirmação da fonte (próximo concurso ainda é o
// comum, estimativa normal): card pela regra anual, prêmio "a definir".
const semConfirmacao = activeSpecialContests(now, [
  {
    lotteryId: "megasena",
    estimatedPrize: "R$ 12.000.000,00",
    available: true,
    stale: false,
    nextContestNumber: 3098,
    nextDrawDate: "13/12/2026",
  },
]);
check("sem confirmação: card existe na janela", semConfirmacao.length === 1);
check("sem confirmação da fonte: vale a estimativa oficial documentada (R$ 1 bi)",
  semConfirmacao[0]?.prizeEstimate === "R$ 1.000.000.000,00" &&
  semConfirmacao[0]?.contestNumber === 3100);
// Especial sem estimativa oficial documentada e sem fonte: prêmio não inventado.
const semOficial = activeSpecialContests(new Date(2026, 5, 20), [
  { lotteryId: "quina", estimatedPrize: "R$ 5.000.000,00", available: true, stale: false,
    nextContestNumber: 7200, nextDrawDate: "22/06/2026", specialPrizeReserve: "R$ 3.381.696,44" },
]);
check("especial sem estimativa oficial: prêmio a definir, reserva só secundária",
  semOficial[0]?.prizeEstimate === null && semOficial[0]?.reserveEstimate === "R$ 3.381.696,44");

// Dentro da janela COM a fonte confirmando (especial virou o próximo
// concurso: data bate e estimativa fora do padrão): prêmio real da fonte.
const confirmado = activeSpecialContests(new Date(2026, 11, 28), [
  {
    lotteryId: "megasena",
    estimatedPrize: "R$ 1.000.000.000,00",
    available: true,
    stale: false,
    nextContestNumber: 3100,
    nextDrawDate: "01/01/2027",
  },
]);
check("confirmado: sourceConfirmed verdadeiro", confirmado[0]?.sourceConfirmed === true);
check("confirmado: prêmio real da fonte", confirmado[0]?.prizeEstimate === "R$ 1.000.000.000,00");
check("confirmado: número do concurso da fonte", confirmado[0]?.contestNumber === 3100);
check("confirmado: data da fonte", fmt(confirmado[0].drawDate) === "2027-01-01");

// Confirmação só pela estimativa fora do padrão (fonte sem data do próximo).
const soEstimativa = activeSpecialContests(new Date(2026, 11, 28), [
  { lotteryId: "megasena", estimatedPrize: "R$ 850.000.000,00", available: true, stale: false },
]);
check("estimativa fora do padrão confirma", soEstimativa[0]?.sourceConfirmed === true);

// Dado stale/indisponível nunca confirma (não apresenta velho como real).
const stale = activeSpecialContests(new Date(2026, 11, 28), [
  {
    lotteryId: "megasena",
    estimatedPrize: "R$ 1.000.000.000,00",
    available: true,
    stale: true,
    nextContestNumber: 3100,
    nextDrawDate: "01/01/2027",
  },
]);
check("fonte stale não sobrescreve a estimativa oficial documentada",
  stale[0]?.prizeEstimate === "R$ 1.000.000.000,00" && stale[0]?.reserveEstimate === null);

// ── Rótulo da contagem ───────────────────────────────────────────────────────
check("countdown hoje", countdownLabel(0) === "É hoje!");
check("countdown ontem", countdownLabel(-1) === "Foi ontem");
check("countdown 1 dia", countdownLabel(1) === "Falta 1 dia");
check("countdown N dias", countdownLabel(21) === "Faltam 21 dias");

// ── Interface: seção na Home, botão ao gerador na modalidade certa ──────────
const home = readFileSync("artifacts/loto-shark/src/pages/Home.tsx", "utf8");
check("Home tem a seção de especiais", home.includes("<SpecialContestsCard />"));
const card = readFileSync("artifacts/loto-shark/src/components/SpecialContestsCard.tsx", "utf8");
check("card tem título Concursos especiais", card.includes("Concursos especiais"));
check(
  "botão leva ao gerador na modalidade base",
  card.includes("`/generator?lottery=${contest.lotteryId}`"),
);
check("card mostra prêmio a definir sem inventar", card.includes('"a definir"'));
check("card avisa que a Caixa confirma a data", card.includes("Caixa confirma a data oficial"));
check("sem popup/modal no card", !/\b(Dialog|Modal)\b|fixed inset/.test(card));
check("card some fora da janela (return null)", card.includes("if (specials.length === 0) return null;"));
check("card usa a fonte em tempo real", card.includes("/api/lotteries/latest-all"));
check("card só mostra especiais ativos na janela", card.includes("activeSpecialContests(new Date(), latestAll?.lotteries)"));

// ── Reserva do especial (valorAcumuladoConcursoEspecial da Caixa) ──────────
// Payload real capturado em 2026-12-11 do mirror loteriascaixa (dados da
// Caixa), Mega-Sena concurso 3097: a reserva da Mega da Virada já era
// R$ 179.538.429,28 — o valor que o app oficial exibe. Sem o especial ser o
// próximo concurso, o card mostra a RESERVA rotulada, não "a definir".
const comReserva = activeSpecialContests(new Date(2026, 11, 11), [
  {
    lotteryId: "megasena",
    estimatedPrize: "R$ 12.000.000,00",
    available: true,
    stale: false,
    nextContestNumber: 3098,
    nextDrawDate: "13/12/2026",
    specialPrizeReserve: "R$ 179.538.429,28",
  },
]);
check("valor principal é a estimativa oficial de R$ 1 bilhão, não a reserva",
  comReserva[0]?.prizeEstimate === "R$ 1.000.000.000,00", JSON.stringify(comReserva[0]));
check("estimativa oficial rotulada como estimativa", comReserva[0]?.prizeKind === "estimate");
check("reserva aparece só como informação secundária",
  comReserva[0]?.reserveEstimate === "R$ 179.538.429,28");
check("concurso oficial 3100 e horário 11h da edição 2026",
  comReserva[0]?.contestNumber === 3100 && comReserva[0]?.drawTime === "11:00");
const reservaStale = activeSpecialContests(new Date(2026, 11, 11), [
  { lotteryId: "megasena", estimatedPrize: "R$ 12.000.000,00", available: true, stale: true,
    nextContestNumber: 3098, nextDrawDate: "13/12/2026", specialPrizeReserve: "R$ 179.538.429,28" },
]);
check("reserva de fonte stale não é exibida (estimativa oficial documentada permanece)",
  reservaStale[0]?.reserveEstimate === null &&
  reservaStale[0]?.prizeEstimate === "R$ 1.000.000.000,00");
check("card rotula Reserva acumulada", card.includes("Reserva acumulada"));
const lotteryData = readFileSync("artifacts/api-server/src/lib/lotteryData.ts", "utf8");
check("backend mapeia valorAcumuladoConcursoEspecial",
  lotteryData.includes("valorAcumuladoConcursoEspecial: el.valorAcumuladoConcursoEspecial"));
check("backend busca reserva complementar quando a fonte principal não traz",
  lotteryData.includes("fetchSpecialReserve"));
const route = readFileSync("artifacts/api-server/src/routes/lottery.ts", "utf8");
check("latest-all expõe specialPrizeReserve", route.includes("specialPrizeReserve"));

// ── Padrão visual: mesmo card dos cards de modalidade da Home ──────────────
// Pedido do Alex: card especial idêntico em estrutura aos cards atuais
// (ícone em quadrado arredondado, nome+subtítulo, caixa de prêmio com borda
// na cor da modalidade, concurso/data + contagem amarela, Gerar/Mapa/
// Carrinho) — reutilizando o componente compartilhado, parametrizado.
const sharedCard = readFileSync("artifacts/loto-shark/src/components/HomeLotteryCard.tsx", "utf8");
const allLotteries = readFileSync("artifacts/loto-shark/src/components/AllLotteriesCard.tsx", "utf8");
check("card especial usa o componente compartilhado da Home", card.includes("HomeLotteryCard"));
check("cards de modalidade usam o mesmo componente compartilhado", allLotteries.includes("HomeLotteryCard"));
check("componente compartilhado tem sk-card + sk-avatar", sharedCard.includes("sk-card") && sharedCard.includes("sk-avatar"));
check("componente compartilhado tem caixa de prêmio e rodapé de ações",
  sharedCard.includes("sk-home-card__prize") && sharedCard.includes("sk-action-btn"));
check("especial tem as três ações Gerar/Mapa/Carrinho",
  card.includes('label: "Gerar"') && card.includes('label: "Mapa"') && card.includes('label: "Carrinho"'));
check("ações do especial vão para a modalidade base",
  card.includes("`/heat-map?lottery=${contest.lotteryId}`") &&
  card.includes("`/manual-picker?lottery=${contest.lotteryId}`"));
check("cabeçalho da seção no padrão (ícone + badge)",
  card.includes("sk-section-header__icon") && card.includes("sk-section-header__badge"));
check("grid igual ao de modalidades (lg:grid-cols-3)",
  card.includes("grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5") &&
  allLotteries.includes("grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5"));
check("contagem regressiva no mesmo formato dos cards normais",
  card.includes("formatCountdown") && allLotteries.includes("formatCountdown"));
check("sem card próprio divergente no especial (sem sk-card direto)",
  !card.includes('className="sk-card'));

// ── Nome limpo, sem ano (pedido do Alex) ────────────────────────────────────
// O card já mostra a data do sorteio, então o título é só o nome do
// especial — nada de "Mega da Virada 2026" nem ano em qualquer especial.
check("título do card é só o nome do especial, sem ano",
  card.includes("title={contest.name}"));
check("card não exibe editionYear na interface", !card.includes("editionYear"));
check("nenhum nome de especial carrega ano",
  SPECIAL_CONTESTS.every((c) => !/\d{4}/.test(c.name)));
check("data do sorteio continua visível no card",
  card.includes("Sorteio ") && card.includes('year: "numeric"'));


// ── Cards normais no padrão do card da Mega da Virada (pedido do Alex) ────
// Mesmo conjunto de informações, formato e posição: badge PRÓXIMO, prêmio
// estimado (dados da Caixa), reserva acumulada quando a fonte traz,
// concurso + data do sorteio e contagem regressiva sempre visível.
check("card normal tem badge PRÓXIMO no padrão do especial",
  allLotteries.includes("PRÓXIMO") && allLotteries.includes("Zap"));
check("card normal rotula prêmio (dados da Caixa) como o especial",
  allLotteries.includes('(dados da Caixa)') && card.includes('(dados da Caixa)'));
check("card normal mostra Reserva acumulada quando a fonte traz",
  allLotteries.includes("Reserva acumulada: {reserve} (dados da Caixa)"));
check("reserva do card normal vem da mesma fonte latest-all, sem stale",
  allLotteries.includes('"/api/lotteries/latest-all"') &&
  allLotteries.includes("!l.stale") && allLotteries.includes("specialPrizeReserve"));
check("card normal mostra concurso + data do sorteio como o especial",
  allLotteries.includes("Sorteio ") && allLotteries.includes('year: "numeric"'));
check("contagem do card normal sempre visível (countdownLabel de reserva)",
  allLotteries.includes("countdownLabel"));
check("linha secundária sempre presente no card compartilhado (mesma altura)",
  sharedCard.includes("prizeNote ??"));
// Formato exato da foto do Alex (card da Mega da Virada): badge PRÓXIMO
// verde nos dois, subtítulo do especial com a data real do sorteio
// (01/01/2027 → "1º de janeiro", nunca "31 de dezembro").
check("badge PRÓXIMO verde idêntico nos cards normal e especial",
  allLotteries.includes('"#34d399"') && card.includes('"#34d399"'));
check("subtítulo do especial deriva da data real do sorteio",
  card.includes("drawDate.getDate()") && !card.includes("contest.seasonLabel"));
const viradaAtiva = activeSpecialContests(new Date(2026, 11, 11), []);
check("Mega da Virada sorteia 01/01/2027 (subtítulo 1º de janeiro)",
  viradaAtiva[0]?.drawDate.getDate() === 1 &&
  viradaAtiva[0]?.drawDate.getMonth() === 0 &&
  viradaAtiva[0]?.drawDate.getFullYear() === 2027);

// Glassmorphism Premium (especificação do Alex, 2026-12-12): vidro fosco
// translúcido de verdade — backdrop blur 24px + saturação 145%, fundo
// RGBA translúcido, painel de prêmio com desfoque independente, marca
// d'água do trevo, faixa concurso/contagem e rodapé de ações em vidro.
// Ícones EXATAMENTE os configurados antes: badge Sparkles, Mapa Target,
// nenhum ícone novo (sem Layers/Users/LayoutGrid).
const indexCss = readFileSync("artifacts/loto-shark/src/index.css", "utf8");
check("card em vidro escuro com glow neon na cor da modalidade",
  indexCss.includes(".sk-home-card") && indexCss.includes("--sk-accent") &&
  indexCss.includes("radial-gradient") && sharedCard.includes("sk-home-card"));
check("caixa de prêmio com marca d'água do trevo",
  sharedCard.includes("sk-home-card__watermark") &&
  allLotteries.includes("watermark=") && card.includes("watermark="));
check("vidro fosco real: blur 24px + saturação 145% com -webkit-",
  indexCss.includes("backdrop-filter: blur(24px) saturate(145%)") &&
  indexCss.includes("-webkit-backdrop-filter: blur(24px) saturate(145%)"));
check("painéis internos com o MESMO vidro do card principal (Alex, 2026-12-12)",
  indexCss.includes(".sk-home-card__prize,\n.sk-home-card__strip") &&
  indexCss.includes(".sk-home-card__prize::before,\n.sk-home-card__strip::before") &&
  indexCss.includes(".sk-home-card__prize::after,\n.sk-home-card__strip::after") &&
  !indexCss.includes("blur(18px) saturate(135%)") &&
  !indexCss.includes("blur(16px) saturate(135%)"));
check("card mais translúcido e sem quadros coloridos atrás (Alex, 2026-12-12)",
  indexCss.includes("rgba(14, 18, 34, 0.55)") &&
  !indexCss.includes("-10px -8px 34px color-mix") &&
  !indexCss.includes("12px 14px 38px rgba(192, 38, 211"));
check("fundo com curvas neon visíveis (SVG próprio)",
  indexCss.includes("bg-neon-curvas.svg"));
check("ícones originais preservados (Sparkles/Target, sem troca)",
  allLotteries.includes("Sparkles") && card.includes("Sparkles") &&
  allLotteries.includes("Target") && card.includes("Target") &&
  !allLotteries.includes("Layers") && !card.includes("Layers") &&
  !allLotteries.includes("Users") && !card.includes("Users"));
check("faixa concurso/contagem com divisor vertical",
  sharedCard.includes("sk-home-card__strip") && sharedCard.includes("sk-home-card__divider"));
check("menu/topbar/nav/painéis no mesmo vidro e proporção (Alex, 2026-12-12)",
  indexCss.includes(".sk-topbar__main,\n.sk-topbar__selector") &&
  indexCss.includes(".sk-bottom-nav::before") &&
  indexCss.includes("margin: 0 1.55rem") &&
  indexCss.includes(".sk-topbar {\n    width: 86%;") &&
  !indexCss.includes("0 0 26px rgba(56, 189, 248, 0.20)"));

// Identidade aprovada replicada no PROJETO INTEIRO (Alex aprovou os
// cards/menu em 2026-12-12 e mandou replicar): mesma receita de vidro
// fosco em inputs, botões, badges, modais, abas, listas e tabelas de
// todas as telas — só aparência, tema claro preservado (.light fora).
const uiButton = readFileSync("artifacts/loto-shark/src/components/ui/button.tsx", "utf8");
const uiBadge = readFileSync("artifacts/loto-shark/src/components/ui/badge.tsx", "utf8");
check("identidade no app inteiro: inputs/selects em vidro fosco",
  indexCss.includes("IDENTIDADE APROVADA — PROJETO INTEIRO") &&
  indexCss.includes('html:not(.light) [role="combobox"]') &&
  indexCss.includes("html:not(.light) input:focus-visible"));
check("identidade no app inteiro: botões e badges de vidro",
  uiButton.includes("sk-ui-btn--default") && uiButton.includes("sk-ui-btn--outline") &&
  uiBadge.includes("sk-badge") &&
  indexCss.includes("html:not(.light) .sk-ui-btn--default") &&
  indexCss.includes("html:not(.light) .sk-badge"));
check("identidade no app inteiro: modais/menus/abas no mesmo vidro",
  indexCss.includes('html:not(.light) [role="dialog"]') &&
  indexCss.includes('html:not(.light) [role="tablist"]') &&
  indexCss.includes('html:not(.light) [role="tab"][data-state="active"]') &&
  indexCss.includes('html:not(.light) [role="menuitem"]:hover'));
check("identidade no app inteiro: tabelas/controles no mesmo vidro",
  indexCss.includes("html:not(.light) thead th") &&
  indexCss.includes('html:not(.light) [role="switch"][data-state="checked"]') &&
  indexCss.includes('html:not(.light) [role="checkbox"][data-state="checked"]'));
check("tema claro preservado (identidade só fora do .light)",
  indexCss.includes(".light {") &&
  indexCss.includes('html:not(.light) [role="dialog"]') &&
  !indexCss.includes(".light .sk-ui-btn") &&
  !indexCss.includes(".light .sk-badge"));

// Menu inferior sem cobrir os cards + botões do topo em vidro
// (Alex, 2026-12-12): respiro inferior maior que o menu flutuante e
// botões do canto superior direito no mesmo vidro fosco dos cards.
const appTsx = readFileSync("artifacts/loto-shark/src/App.tsx", "utf8");
const navigationTsx = readFileSync("artifacts/loto-shark/src/components/Navigation.tsx", "utf8");
const themeToggleTsx = readFileSync("artifacts/loto-shark/src/components/ThemeToggle.tsx", "utf8");
check("menu inferior não cobre o último card (respiro > altura do menu)",
  appTsx.includes("pb-[calc(6rem+env(safe-area-inset-bottom,0px))]") &&
  !appTsx.includes("pb-[calc(4rem+env(safe-area-inset-bottom,0px))]") &&
  indexCss.includes("scroll-padding-bottom: calc(6rem + env(safe-area-inset-bottom, 0px))"));
check("botões do topo no mesmo vidro fosco dos cards",
  indexCss.includes(".sk-app-header .sk-header-btn") &&
  indexCss.includes(".sk-app-header .sk-header-btn::before") &&
  navigationTsx.includes("sk-header-btn") &&
  themeToggleTsx.includes("sk-header-btn"));

console.log(`\n${passed}/${passed + failed} PASS`);
if (failed > 0) process.exit(1);
