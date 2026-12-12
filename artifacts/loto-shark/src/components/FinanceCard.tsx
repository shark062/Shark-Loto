import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { NeonCard } from "@/components/NeonCard";
import { apiFetch } from "@/lib/queryClient";
import { Wallet } from "lucide-react";

interface Finance {
  games: number;
  gamesWithValue: number;
  gamesWithoutValue: number;
  totalSpent: number;
  totalWon: number;
  balance: number;
  returnPct: number | null;
  byLottery: Array<{ lotteryId: string; games: number; totalSpent: number; totalWon: number; balance: number }>;
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const PERIODS = [
  { id: "all", label: "Tudo" },
  { id: "30d", label: "30 dias" },
  { id: "90d", label: "90 dias" },
  { id: "365d", label: "1 ano" },
];

/** Histórico de gastos e retorno — só valores reais do banco. */
export default function FinanceCard() {
  const [period, setPeriod] = useState("all");
  const { data } = useQuery<Finance>({
    queryKey: ["/api/user/finance", period],
    queryFn: async () => {
      const res = await apiFetch(`/api/user/finance?period=${period}`);
      if (!res.ok) throw new Error("finance");
      return res.json();
    },
  });

  return (
    <NeonCard className="p-5 space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="font-display font-bold uppercase tracking-wide flex items-center gap-2">
          <Wallet className="w-5 h-5" /> Gastos e retorno
        </h2>
        <div className="flex gap-1">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              onClick={() => setPeriod(p.id)}
              className={`px-3 py-1 rounded-full text-xs font-bold ${period === p.id ? "bg-secondary/30 border border-secondary" : "bg-white/5 border border-white/10"}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {data ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-center">
            <div><p className="text-xs text-muted-foreground uppercase">Gasto</p><p className="font-bold">{brl(data.totalSpent)}</p></div>
            <div><p className="text-xs text-muted-foreground uppercase">Prêmios</p><p className="font-bold text-accent">{brl(data.totalWon)}</p></div>
            <div><p className="text-xs text-muted-foreground uppercase">Saldo</p><p className={`font-bold ${data.balance >= 0 ? "text-accent" : "text-red-400"}`}>{brl(data.balance)}</p></div>
            <div><p className="text-xs text-muted-foreground uppercase">Retorno</p><p className="font-bold">{data.returnPct == null ? "—" : `${data.returnPct.toFixed(1).replace(".", ",")}%`}</p></div>
          </div>
          <p className="text-xs text-muted-foreground">
            {data.games} jogo(s) no período · {data.gamesWithValue} com valor conhecido
            {data.gamesWithoutValue > 0 && ` · ${data.gamesWithoutValue} sem valor informado (fora do gasto, nada é inventado)`}
          </p>
          {data.byLottery.length > 1 && (
            <div className="space-y-1 text-sm">
              {data.byLottery.map((row) => (
                <div key={row.lotteryId} className="flex justify-between gap-2">
                  <span className="capitalize">{row.lotteryId} ({row.games})</span>
                  <span>gasto {brl(row.totalSpent)} · prêmios {brl(row.totalWon)} · saldo {brl(row.balance)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      )}
    </NeonCard>
  );
}
