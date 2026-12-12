import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { NeonCard } from "@/components/NeonCard";
import { apiFetch } from "@/lib/queryClient";
import { ClipboardCheck } from "lucide-react";

const LOTTERIES = [
  ["lotofacil", "Lotofácil"], ["megasena", "Mega-Sena"], ["quina", "Quina"],
  ["lotomania", "Lotomania"], ["duplasena", "Dupla Sena"], ["timemania", "Timemania"],
  ["diadesorte", "Dia de Sorte"], ["supersete", "Super Sete"], ["maismilionaria", "+Milionária"],
] as const;

interface Result {
  contestNumber: number;
  drawNumbers: number[];
  totalPrize: number;
  saved: boolean;
  results: Array<{ numbers: number[]; hits?: number; prize?: number; error?: string }>;
  errors: Array<{ line: number; content: string; reason: string }>;
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Conferência automática de bilhetes colados, um jogo por linha. */
export default function CheckImportCard() {
  const [lotteryId, setLotteryId] = useState("lotofacil");
  const [contest, setContest] = useState("");
  const [mode, setMode] = useState<"official" | "alternative">("alternative");
  const [ticketValue, setTicketValue] = useState("1");
  const [paidValue, setPaidValue] = useState("");
  const [text, setText] = useState("");
  const [save, setSave] = useState(true);
  const queryClient = useQueryClient();

  const mutation = useMutation<Result>({
    mutationFn: async () => {
      const res = await apiFetch("/api/user/games/check-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lotteryId,
          contestNumber: contest ? Number(contest) : undefined,
          checkMode: mode,
          ticketValue: mode === "alternative" ? Number(ticketValue.replace(",", ".")) || 1 : undefined,
          paidValue: paidValue ? Number(paidValue.replace(",", ".")) : undefined,
          text,
          save,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Erro ao conferir");
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/user/finance"] });
      queryClient.invalidateQueries();
    },
  });

  const inputCls = "bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm w-full";

  return (
    <NeonCard className="p-5 space-y-4">
      <h2 className="font-display font-bold uppercase tracking-wide flex items-center gap-2">
        <ClipboardCheck className="w-5 h-5" /> Conferir bilhetes
      </h2>
      <p className="text-xs text-muted-foreground">
        Cole os jogos, um por linha (ex.: 2 - 3 - 4 - 6 - 7 …). A conferência usa o resultado real do concurso.
      </p>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <label className="text-xs space-y-1">Modalidade
          <select className={inputCls} value={lotteryId} onChange={(e) => setLotteryId(e.target.value)}>
            {LOTTERIES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className="text-xs space-y-1">Concurso (vazio = último)
          <input className={inputCls} inputMode="numeric" value={contest} onChange={(e) => setContest(e.target.value.replace(/\D/g, ""))} placeholder="3852" />
        </label>
        <label className="text-xs space-y-1">Modo
          <select className={inputCls} value={mode} onChange={(e) => setMode(e.target.value as "official" | "alternative")}>
            <option value="alternative">Alternativa</option>
            <option value="official">Oficial (Caixa)</option>
          </select>
        </label>
        {mode === "alternative" ? (
          <label className="text-xs space-y-1">Valor do bilhete (R$)
            <input className={inputCls} inputMode="decimal" value={ticketValue} onChange={(e) => setTicketValue(e.target.value)} />
          </label>
        ) : (
          <label className="text-xs space-y-1">Valor pago por jogo (R$, opcional)
            <input className={inputCls} inputMode="decimal" value={paidValue} onChange={(e) => setPaidValue(e.target.value)} placeholder="3,50" />
          </label>
        )}
      </div>
      <textarea
        className={`${inputCls} min-h-28 font-mono`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"2 - 3 - 4 - 6 - 7 - 8 - 9 - 11 - 13 - 14 - 15 - 16 - 18 - 19 - 20"}
      />
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
          Salvar no histórico
        </label>
        <button
          onClick={() => mutation.mutate()}
          disabled={mutation.isPending || !text.trim()}
          className="px-6 py-3 bg-secondary/20 hover:bg-secondary/30 border border-secondary/50 rounded-xl font-bold uppercase tracking-wider disabled:opacity-50"
        >
          {mutation.isPending ? "Conferindo…" : "Conferir"}
        </button>
      </div>

      {mutation.isError && <p className="text-sm text-red-400">{(mutation.error as Error).message}</p>}
      {mutation.data && (
        <div className="space-y-2 text-sm">
          <p>Concurso <b>#{mutation.data.contestNumber}</b> · sorteadas: {mutation.data.drawNumbers.join(" - ")}</p>
          {mutation.data.results.map((r, i) => (
            <div key={i} className="flex justify-between gap-2 bg-white/5 rounded-xl px-3 py-2">
              <span className="font-mono text-xs">{r.numbers.join(" - ")}</span>
              {r.error ? <span className="text-red-400">{r.error}</span> : (
                <span className={r.prize ? "text-accent font-bold" : ""}>{r.hits} acertos · {brl(r.prize ?? 0)}</span>
              )}
            </div>
          ))}
          {mutation.data.errors.map((e) => (
            <p key={e.line} className="text-xs text-red-400">Linha {e.line}: {e.reason} — “{e.content}”</p>
          ))}
          <p className="font-bold">Total em prêmios: {brl(mutation.data.totalPrize)}{mutation.data.saved ? " · salvo no histórico" : ""}</p>
        </div>
      )}
    </NeonCard>
  );
}
