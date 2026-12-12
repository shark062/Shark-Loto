import React, { useEffect, useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch } from "@/lib/queryClient";
import { useLotteryTypes } from "@/hooks/useLotteryData";
import {
  countAdjacentPairs,
  sequenceFit,
  type LotteryAnalysis,
  type SequenceStudy,
} from "@workspace/lottery-engine";
import { Link2 } from "lucide-react";
import LotteryIcon from "@/components/LotteryIcon";

/**
 * Estudo de sequências (números colados) — painel da Análise.
 * Dados vêm do motor existente (analysis.sequences, calculado no
 * servidor a partir do histórico real) e o termômetro usa o mesmo
 * sequenceFit que calibra a construção dos jogos. Honesto: sequência é
 * padrão de construção, não previsão; cada sorteio é independente.
 */

interface AnalysisResponse {
  analysis: LotteryAnalysis;
  games: Array<{ numbers: number[] }>;
  data: { stale: boolean; source: string; drawsAnalyzed: number };
}

interface SavedGame {
  lotteryId: string;
  selectedNumbers: number[];
}

const fmt = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

export default function SequenceStudyCard() {
  const { data: lotteryTypes } = useLotteryTypes();
  const [lotteryId, setLotteryId] = useState("lotofacil");
  const [resp, setResp] = useState<AnalysisResponse | null>(null);
  const [saved, setSaved] = useState<SavedGame[]>([]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    apiFetch(`/api/analysis/${lotteryId}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data) => {
        if (!cancelled) setResp(data);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lotteryId]);

  // Jogos salvos recentes do usuário (termômetro). Sem login, fica vazio
  // e o termômetro usa os jogos sugeridos da análise.
  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/games?limit=50")
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!cancelled && Array.isArray(data)) setSaved(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const study: SequenceStudy | undefined = resp?.analysis?.sequences;

  const thermometer = useMemo(() => {
    if (!resp?.analysis || !study?.applicable) return null;
    const mine = saved
      .filter((g) => g.lotteryId === lotteryId && Array.isArray(g.selectedNumbers))
      .slice(0, 20)
      .map((g) => g.selectedNumbers);
    const usingSaved = mine.length > 0;
    const games = usingSaved ? mine : (resp.games ?? []).map((g) => g.numbers);
    if (games.length === 0) return null;
    const fits = games.map((g) => sequenceFit(resp.analysis, g));
    const inside = fits.filter((f) => f >= 1).length;
    const meanPairs =
      games.reduce((s, g) => s + countAdjacentPairs(g), 0) / games.length;
    return {
      usingSaved,
      total: games.length,
      inside,
      pct: Math.round((inside / games.length) * 100),
      meanPairs: Math.round(meanPairs * 100) / 100,
    };
  }, [resp, saved, lotteryId, study]);

  const maxBar = study?.bySize.length
    ? Math.max(...study.bySize.map((s) => Math.max(s.meanPerDraw, s.expectedPerDraw)), 0.01)
    : 1;

  return (
    <Card className="sk-card analysis-card mb-6">
      <CardContent className="p-6">
        <div className="flex items-center justify-between gap-3 mb-1 flex-wrap">
          <div className="flex items-center gap-2">
            <Link2 className="h-5 w-5 text-secondary" />
            <h3 className="text-lg font-bold">Estudo de sequências</h3>
          </div>
          <Select value={lotteryId} onValueChange={setLotteryId}>
            <SelectTrigger className="w-44" data-testid="sequence-lottery-select">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(lotteryTypes ?? []).map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  <span className="flex items-center gap-2"><LotteryIcon lotteryId={l.id} size={18} />{l.displayName}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-xs text-muted-foreground mb-4">
          Números colados (ex.: 10-11-12) nos sorteios reais
          {study ? ` — últimos ${study.drawsAnalyzed} concursos analisados` : ""}.
          Sequência é padrão de construção, não previsão: o acaso puro já
          espera boa parte disso, e cada sorteio é independente. O motor usa
          esta faixa normal ao montar os jogos.
        </p>

        {loading ? (
          <p className="text-sm text-muted-foreground">Carregando estudo...</p>
        ) : error || !study ? (
          <p className="text-sm text-muted-foreground">
            Estudo indisponível no momento — tente de novo em instantes.
          </p>
        ) : !study.applicable ? (
          <p className="text-sm text-muted-foreground">{study.note}</p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3 text-center mb-4">
              <div className="rounded-lg bg-black/30 p-3">
                <div className="text-xl font-bold text-primary neon-text">
                  {fmt(study.meanPairs)}
                </div>
                <div className="text-xs text-muted-foreground">
                  pares colados por concurso (média)
                </div>
              </div>
              <div className="rounded-lg bg-black/30 p-3">
                <div className="text-xl font-bold text-secondary neon-text">
                  {study.pairsRange.p10}–{study.pairsRange.p90}
                </div>
                <div className="text-xs text-muted-foreground">
                  faixa normal (80% dos concursos)
                </div>
              </div>
              <div className="rounded-lg bg-black/30 p-3">
                <div className="text-xl font-bold text-accent neon-text">
                  {fmt(study.expectedPairs)}
                </div>
                <div className="text-xs text-muted-foreground">
                  esperado pelo acaso puro
                </div>
              </div>
            </div>

            <div className="space-y-2 mb-4">
              {study.bySize.map((s) => (
                <div key={s.size} className="text-sm">
                  <div className="flex justify-between gap-2">
                    <span>{s.label}</span>
                    <span className="text-muted-foreground">
                      {fmt(s.meanPerDraw)}/concurso • em {fmt(s.pctDraws)}% dos
                      concursos • acaso: {fmt(s.expectedPerDraw)}
                    </span>
                  </div>
                  <div className="relative h-2.5 rounded bg-black/40 mt-1">
                    <div
                      className="absolute inset-y-0 left-0 rounded bg-primary/80"
                      style={{ width: `${Math.min(100, (s.meanPerDraw / maxBar) * 100)}%` }}
                    />
                    <div
                      className="absolute inset-y-0 w-0.5 bg-white/80"
                      style={{ left: `${Math.min(100, (s.expectedPerDraw / maxBar) * 100)}%` }}
                      title="Esperado pelo acaso"
                    />
                  </div>
                </div>
              ))}
              <p className="text-xs text-muted-foreground">
                Barra = média histórica • risquinho branco = esperado pelo acaso.
                Sequência mais longa média: {fmt(study.longest.mean)} dezenas
                (máxima no período: {study.longest.max}).
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center mb-4">
              {study.regions.map((r) => (
                <div key={r.label} className="rounded-lg bg-black/30 p-2">
                  <div className="font-bold">{fmt(r.share)}%</div>
                  <div className="text-xs text-muted-foreground">{r.label}</div>
                </div>
              ))}
            </div>

            {thermometer && (
              <div className="rounded-lg bg-black/30 p-3 text-sm">
                <div className="flex justify-between font-semibold">
                  <span>
                    Termômetro — {thermometer.usingSaved ? "seus jogos recentes" : "jogos sugeridos agora"}
                  </span>
                  <span>
                    {thermometer.inside}/{thermometer.total} dentro da faixa (
                    {thermometer.pct}%)
                  </span>
                </div>
                <div className="h-2.5 rounded bg-black/40 mt-2">
                  <div
                    className="h-full rounded bg-accent/80"
                    style={{ width: `${thermometer.pct}%` }}
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-2">
                  Média de {fmt(thermometer.meanPairs)} pares colados por jogo,
                  contra a faixa normal de {study.pairsRange.p10}–
                  {study.pairsRange.p90} do sorteio (escalada para o tamanho do
                  jogo). Dentro da faixa = construção no padrão histórico —
                  não é garantia de prêmio.
                </p>
              </div>
            )}
            {resp?.data?.stale && (
              <p className="text-xs text-muted-foreground mt-3">
                Atenção: a fonte de resultados está desatualizada — o estudo usa
                o último histórico disponível.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
