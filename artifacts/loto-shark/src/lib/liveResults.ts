// Últimos resultados oficiais — tipos e funções puras do painel em tempo real
// (Results.tsx). Sem acesso a rede nem a estado: dá para testar sem a Caixa.

export interface LatestResultItem {
  lotteryId: string;
  displayName: string;
  contestNumber: number | null;
  drawnNumbers: number[];
  drawDate: string | null;
  estimatedPrize: string;
  stale: boolean;
  source: string;
  available: boolean;
}

export interface LatestAllResponse {
  lotteries: LatestResultItem[];
  fetchedAt: string;
  inWindow: boolean;
}

export interface NewContest {
  lotteryId: string;
  displayName: string;
  contestNumber: number;
}

// Detecta concursos NOVOS entre duas leituras do /latest-all.
// Só conta item fresco (available e stale === false): dado desatualizado ou
// indisponível nunca dispara conferência — um número antigo não pode parecer
// um sorteio novo. Na primeira leitura (prev vazio) só inicializa, sem disparar.
export function detectNewContests(
  prev: Record<string, number>,
  items: LatestResultItem[],
): NewContest[] {
  const found: NewContest[] = [];
  const isFirstLoad = Object.keys(prev).length === 0;
  for (const item of items) {
    if (!item.available || item.stale) continue;
    if (item.contestNumber == null) continue;
    const previous = prev[item.lotteryId];
    if (previous === undefined) continue; // modalidade vista pela 1ª vez: só registra
    if (item.contestNumber > previous) {
      found.push({
        lotteryId: item.lotteryId,
        displayName: item.displayName,
        contestNumber: item.contestNumber,
      });
    }
  }
  return isFirstLoad ? [] : found;
}

// "Atualizado às HH:MM:SS" (horário local do aparelho).
export function formatUpdatedAt(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
