/**
 * Verificação da comemoração de premiação uma única vez.
 * Simula o armazenamento do servidor (user_games) usando a MESMA lógica
 * pura das rotas (lib/celebration) e a semântica do POST .../seen e do
 * backfill da migration. Rodar:
 *   esbuild scripts/verify-celebration.ts --bundle --platform=node \
 *     --format=esm --outfile=/tmp/verify-celebration.mjs && node /tmp/verify-celebration.mjs
 */
import { pendingCelebrations } from "../artifacts/api-server/src/lib/celebration";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`PASS ${name}`); }
  else { failed++; console.log(`FAIL ${name} ${detail}`); }
}

interface Game {
  id: number; userId: number; prizeWon: string;
  celebrationSeenAt: Date | null; celebrationSeenPrize: string | null;
}
const game = (id: number, userId: number, prizeWon: string): Game =>
  ({ id, userId, prizeWon, celebrationSeenAt: null, celebrationSeenPrize: null });

// Semântica das rotas: GET pending (só do usuário) e POST seen.
const pendingFor = (games: Game[], userId: number) =>
  pendingCelebrations(games.filter(g => g.userId === userId));
const markSeen = (games: Game[], userId: number, ids: number[]) => {
  for (const g of games) {
    if (g.userId === userId && ids.includes(g.id)) {
      g.celebrationSeenAt = new Date();
      g.celebrationSeenPrize = g.prizeWon;
    }
  }
};

// 1. Prêmio novo → comemoração aparece
let games = [game(1, 10, "555.00"), game(2, 10, "0")];
check("premio novo aparece", pendingFor(games, 10).map(g => g.id).join() === "1");

// 2. Visualizou (marcou) → reabrir não aparece mais
markSeen(games, 10, [1]);
check("depois de vista nao reaparece", pendingFor(games, 10).length === 0);
markSeen(games, 10, [1]); // idempotente
check("marcar de novo e idempotente", pendingFor(games, 10).length === 0);

// 3. Novo prêmio futuro → aparece uma vez
games.push(game(3, 10, "31.00"));
check("novo premio futuro aparece", pendingFor(games, 10).map(g => g.id).join() === "3");
markSeen(games, 10, [3]);
check("novo premio some apos vista", pendingFor(games, 10).length === 0);

// 4. Vários prêmios novos → agrupados numa pendência só (todos listados)
games.push(game(4, 10, "2.00"), game(5, 10, "1750.00"));
check("varios premios agrupados", pendingFor(games, 10).length === 2);
markSeen(games, 10, pendingFor(games, 10).map(g => g.id));
check("agrupados marcados de uma vez", pendingFor(games, 10).length === 0);

// 5. Outro usuário não é afetado nem consegue marcar jogo alheio
games.push(game(6, 20, "120000.00"));
check("outro usuario tem a dele", pendingFor(games, 20).length === 1);
check("usuario 10 nao ve a do 20", pendingFor(games, 10).length === 0);
markSeen(games, 10, [6]); // tentativa de marcar jogo de outro
check("nao marca jogo alheio", pendingFor(games, 20).length === 1);

// 6. Prêmios antigos (backfill da migration): nascem vistos, sem massa
const antigos = [game(7, 10, "500.00"), game(8, 10, "16.00")];
for (const g of antigos) { // UPDATE do backfill, só na criação da coluna
  if (parseFloat(g.prizeWon) > 0) {
    g.celebrationSeenAt = new Date();
    g.celebrationSeenPrize = g.prizeWon;
  }
}
check("premios antigos nao disparam em massa", pendingFor(antigos, 10).length === 0);

// 7. Prêmio preenchido/aumentado depois (rateio retroativo) → comemora
//    o novo valor uma única vez
const retro = game(9, 10, "0");
check("sem premio nao comemora", pendingFor([retro], 10).length === 0);
retro.prizeWon = "1750.00";
check("premio retroativo comemora", pendingFor([retro], 10).length === 1);
markSeen([retro], 10, [9]);
check("retroativo visto nao repete", pendingFor([retro], 10).length === 0);
retro.prizeWon = "1800.00"; // valor subiu de novo
check("valor maior comemora de novo uma vez", pendingFor([retro], 10).length === 1);
markSeen([retro], 10, [9]);
check("e depois nao repete", pendingFor([retro], 10).length === 0);

// 8. Formato com vírgula não quebra a comparação
const virgula = game(11, 10, "555,00");
markSeen([virgula], 10, [11]);
virgula.prizeWon = "555.00";
check("virgula vs ponto = mesmo premio", pendingFor([virgula], 10).length === 0);

console.log(`\n${passed}/${passed + failed} PASS`);
if (failed > 0) process.exit(1);
