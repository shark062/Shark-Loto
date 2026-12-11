/**
 * Verificação do "Copiar todos os jogos" (formato de importação do Alex):
 * um jogo por linha, dezenas crescentes separadas por " - ", sem numeração,
 * sem título, sem texto extra.
 * Rodar: artifacts/api-server/node_modules/.bin/esbuild scripts/verify-copiar-jogos.ts
 *        --bundle --platform=node --format=esm --outfile=/tmp/verify-copiar-jogos.mjs
 *        && node /tmp/verify-copiar-jogos.mjs   (a partir da raiz do repo)
 */
import { readFileSync } from "node:fs";
import {
  formatGameForCopy,
  formatGamesForCopy,
} from "../artifacts/loto-shark/src/lib/copyGames";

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

// Exemplo exato enviado pelo Alex (18 dezenas).
const exemplo =
  "2 - 3 - 4 - 6 - 7 - 8 - 9 - 11 - 13 - 14 - 15 - 16 - 18 - 19 - 20 - 21 - 22 - 25";
check(
  "exemplo do Alex reproduzido exatamente",
  formatGameForCopy([2, 3, 4, 6, 7, 8, 9, 11, 13, 14, 15, 16, 18, 19, 20, 21, 22, 25]) ===
    exemplo,
);
check(
  "ordem crescente mesmo se o jogo vier embaralhado",
  formatGameForCopy([25, 2, 15, 4, 22, 3, 6, 7, 8, 9, 11, 13, 14, 16, 18, 19, 20, 21]) ===
    exemplo,
);
check("sem zero à esquerda", formatGameForCopy([1, 5, 9, 10]) === "1 - 5 - 9 - 10");
check("jogo vazio vira texto vazio", formatGameForCopy([]) === "");

// Todos os jogos: um por linha, nada além dos jogos.
const todos = formatGamesForCopy([
  [1, 2, 3, 4, 5, 6],
  [60, 59, 58, 57, 56, 55],
  [2, 3, 4, 6, 7, 8, 9, 11, 13, 14, 15, 16, 18, 19, 20, 21, 22, 25],
]);
check(
  "todos: uma linha por jogo, sem texto extra",
  todos === `1 - 2 - 3 - 4 - 5 - 6\n55 - 56 - 57 - 58 - 59 - 60\n${exemplo}`,
  JSON.stringify(todos),
);
check("todos: sem linha em branco no fim", !todos.endsWith("\n") && !todos.startsWith("\n"));
check(
  "todos: nenhuma linha tem numeração/título",
  todos.split("\n").every((linha) => /^\d+( - \d+)*$/.test(linha)),
);
check("lista vazia vira texto vazio", formatGamesForCopy([]) === "");
check(
  "jogo vazio no meio é ignorado, sem linha em branco",
  formatGamesForCopy([[1, 2], [], [3, 4]]) === "1 - 2\n3 - 4",
);
// Qualquer modalidade/quantidade: Lotomania (50 dezenas, inclui 0) e Super Sete.
check(
  "inclui o zero (Lotomania/Super Sete)",
  formatGameForCopy([0, 7, 42, 99]) === "0 - 7 - 42 - 99",
);

// Interface: botão no gerador (após gerar) e no histórico, feedback e fallback.
const generator = readFileSync(
  "artifacts/loto-shark/src/pages/Generator.tsx",
  "utf8",
);
const history = readFileSync("artifacts/loto-shark/src/pages/History.tsx", "utf8");
const button = readFileSync(
  "artifacts/loto-shark/src/components/CopyGamesButton.tsx",
  "utf8",
);
check(
  "gerador tem botão Copiar todos os jogos",
  generator.includes('label="Copiar todos os jogos"') &&
    generator.includes('testId="copy-all-games-button"'),
);
check(
  "gerador mantém copiar por jogo individual",
  generator.includes('label="Copiar jogo"'),
);
check(
  "histórico tem copiar todos + por jogo",
  history.includes('label="Copiar todos os jogos"') &&
    history.includes('label="Copiar jogo"'),
);
check("feedback Jogos copiados!", button.includes("Jogos copiados!"));
check(
  "fallback manual com texto selecionado",
  button.includes("fallbackText") && button.includes("select()"),
);

console.log(`\n${passed}/${passed + failed} PASS`);
if (failed > 0) process.exit(1);
