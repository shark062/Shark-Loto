// Conferência de jogos — função única usada pelo hook global (App) e pela
// página Resultados (quando um concurso novo aparece). Antes chamava só
// POST /api/user/games/check; agora também invalida TODAS as chaves que
// exibem jogos/estatísticas (a lista da página Resultados usa /api/games e
// o hook usava /api/user/games — a invalidação de só uma delas deixava a
// tela desatualizada) e devolve um resumo para toast + destaque.
import type { QueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/queryClient";
import { api } from "@shared/routes";

export interface CheckSummary {
  ran: boolean;
  checked: number; // jogos a conferir antes da conferência (pendentes + won sem prêmio)
  updated: number; // jogos conferidos agora ou com prêmio preenchido retroativamente
  won: number; // jogos premiados entre os conferidos
  bestHits: number; // maior nº de acertos entre os conferidos
  checkedIds: number[]; // ids dos jogos conferidos agora (para destacar na tela)
  bestGame?: { lotteryId: string; contestNumber: number | null; hits: number };
}

// Trava leve entre conferências automáticas (não martelar o endpoint).
// O disparo por concurso novo passa force=true e ignora a trava.
let lastRunAt = 0;
const MIN_GAP_MS = 45_000;

export async function runGamesCheck(
  queryClient: QueryClient,
  opts?: { force?: boolean },
): Promise<CheckSummary> {
  const empty: CheckSummary = { ran: false, checked: 0, updated: 0, won: 0, bestHits: 0, checkedIds: [] };
  const now = Date.now();
  if (!opts?.force && now - lastRunAt < MIN_GAP_MS) return empty;

  try {
    // 1. Jogos pendentes antes da conferência (sem login, 401 → sai quieto)
    const gamesRes = await apiFetch(api.userGames.list.path);
    if (!gamesRes.ok) return empty;
    const games: any[] = await gamesRes.json();
    const pending = games.filter((g: any) => g.status === "pending");
    // Retroativo: jogo já premiado com o prêmio zerado (conferido antes da
    // correção ou sem rateio na fonte) também dispara a conferência — o
    // servidor preenche prizeWon quando o rateio do concurso aparece.
    const wonWithoutPrize = games.filter(
      (g: any) => g.status === "won" && !(parseFloat(g.prizeWon || "0") > 0),
    );
    const candidates = [...pending, ...wonWithoutPrize];
    if (candidates.length === 0) return empty;
    const candidateIds = new Set(candidates.map((g: any) => g.id));
    const beforeById = new Map(candidates.map((g: any) => [g.id, g]));

    // 2. Conferência no servidor (contra o último resultado real da Caixa)
    const checkRes = await apiFetch(api.userGames.check.path, {
      method: api.userGames.check.method,
    });
    if (!checkRes.ok) return empty;
    lastRunAt = Date.now();
    const checkJson: any = await checkRes.json().catch(() => ({}));
    const updatedCount = typeof checkJson?.updatedCount === 'number' ? checkJson.updatedCount : 0;

    // 3. Atualiza na hora todas as telas que mostram jogos/estatísticas
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["/api/games"] }),
      queryClient.invalidateQueries({ queryKey: [api.userGames.list.path] }),
      queryClient.invalidateQueries({ queryKey: ["/api/users/stats"] }),
    ]);

    // 4. Lê a lista atualizada e resume o que mudou
    let checkedIds: number[] = [];
    let won = 0;
    let bestHits = 0;
    let bestGame: CheckSummary['bestGame'];
    try {
      const afterRes = await apiFetch('/api/games?limit=100');
      if (afterRes.ok) {
        const after: any[] = await afterRes.json();
        for (const g of after) {
          if (!candidateIds.has(g.id)) continue;
          const before = beforeById.get(g.id);
          const prizeFilled =
            before?.status === 'won' &&
            !(parseFloat(before.prizeWon || "0") > 0) &&
            parseFloat(g.prizeWon || "0") > 0;
          if (before?.status === 'pending' && g.status === 'pending') continue;
          if (before?.status === 'won' && !prizeFilled) continue;
          checkedIds.push(g.id);
          const hits = Number(g.matches ?? g.hits ?? 0);
          if (g.status === 'won') won++;
          if (hits > bestHits) {
            bestHits = hits;
            bestGame = { lotteryId: g.lotteryId, contestNumber: g.contestNumber ?? null, hits };
          }
        }
      }
    } catch { /* resumo parcial: vale o updatedCount do servidor */ }

    return {
      ran: true,
      checked: candidates.length,
      updated: checkedIds.length > 0 ? checkedIds.length : updatedCount,
      won,
      bestHits,
      checkedIds,
      bestGame,
    };
  } catch {
    return empty;
  }
}
