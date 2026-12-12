/**
 * Verificação gastos/retorno + conferência de bilhetes (2026-12-12).
 * Rodar: artifacts/api-server/node_modules/.bin/esbuild scripts/verify-gastos-conferencia.ts
 *        --bundle --platform=node --format=esm --outfile=/tmp/verify-gc.mjs && node /tmp/verify-gc.mjs
 */
import { readFileSync } from "node:fs";
import { parseTickets, summarizeFinance } from "../artifacts/api-server/src/lib/finance";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`PASS ${name}`); }
  else { failed++; console.log(`FAIL ${name} ${detail}`); }
}

const now = new Date("2026-12-12T12:00:00Z");
const games = [
  // Alternativa R$1, 19 dezenas, 12 acertos: gasto 1, prêmio 0 (caso do Alex)
  { lotteryId: "lotofacil", checkMode: "alternative", ticketValue: "1", paidValue: null, prizeWon: "0", status: "lost", createdAt: now },
  // Alternativa R$5 premiada
  { lotteryId: "lotofacil", checkMode: "alternative", ticketValue: "5", paidValue: null, prizeWon: "31", status: "won", createdAt: now },
  // Oficial sem valor informado: fora do gasto, prêmio conta
  { lotteryId: "megasena", checkMode: "official", ticketValue: "1", paidValue: null, prizeWon: "100", status: "won", createdAt: now },
  // Oficial com valor pago informado
  { lotteryId: "megasena", checkMode: "official", ticketValue: "1", paidValue: "6", prizeWon: "0", status: "lost", createdAt: now },
  // Antigo, fora do período de 30 dias
  { lotteryId: "quina", checkMode: "alternative", ticketValue: "2", paidValue: null, prizeWon: "0", status: "lost", createdAt: new Date("2026-01-01T12:00:00Z") },
];

const all = summarizeFinance(games, { now });
check("gasto só com valor conhecido (1+5+6+2=14)", all.totalSpent === 14, String(all.totalSpent));
check("prêmios somados (31+100=131)", all.totalWon === 131);
check("saldo 117", all.balance === 117);
check("retorno % sobre gasto conhecido", all.returnPct === 835.71, String(all.returnPct));
check("jogo sem valor contado à parte", all.gamesWithoutValue === 1 && all.gamesWithValue === 4);
check("por modalidade", all.byLottery.find((r) => r.lotteryId === "lotofacil")?.totalSpent === 6);

const last30 = summarizeFinance(games, { now, periodDays: 30 });
check("período 30d exclui antigo", last30.games === 4 && last30.totalSpent === 12);
const onlyMega = summarizeFinance(games, { now, lotteryId: "megasena" });
check("recorte por modalidade", onlyMega.games === 2 && onlyMega.totalSpent === 6 && onlyMega.totalWon === 100);
check("sem gasto conhecido retorno null", summarizeFinance([games[2]], { now }).returnPct === null);

// Parser de bilhetes
const parsed = parseTickets(
  "2 - 3 - 4 - 6 - 7 - 8 - 9 - 11 - 13 - 14 - 15 - 16 - 18 - 19 - 20\n01 03 05 06 08 10 11 14 15 16 18 20 21 23 24\n\n2 - 2 - 3\n99 - 1 - 2\nabc",
  { minNumber: 1, maxNumber: 25 },
);
check("parser aceita formato copiar e espaços", parsed.games.length === 2 && parsed.games[0].length === 15);
check("parser ordena dezenas", parsed.games[1][0] === 1 && parsed.games[1][14] === 24);
check("parser rejeita repetida/fora/texto com linha", parsed.errors.length === 3 && parsed.errors[0].line === 4);

// Rotas e tela
const routesSrc = readFileSync("artifacts/api-server/src/routes/index.ts", "utf8");
check("rota finance autenticada", routesSrc.includes('router.get("/user/finance", requireAuth'));
check("rota check-import autenticada", routesSrc.includes('router.post("/user/games/check-import", requireAuth'));
check("check-import salva só se pedido", routesSrc.includes("if (body.save)"));
const historySrc = readFileSync("artifacts/loto-shark/src/pages/History.tsx", "utf8");
check("histórico mostra gastos e conferência", historySrc.includes("FinanceCard") && historySrc.includes("CheckImportCard"));

console.log(`\n${passed}/${passed + failed} PASS`);
if (failed > 0) process.exit(1);
