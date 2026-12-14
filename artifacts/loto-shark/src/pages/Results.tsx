import { apiFetch } from "@/lib/queryClient";
import { useState, useEffect, useRef, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import CelebrationAnimation from "@/components/CelebrationAnimation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLotteryTypes } from "@/hooks/useLotteryData";
import { useLiveStatus } from "@/hooks/useLiveStatus";
import { runGamesCheck } from "@/lib/autoCheck";
import { useToast } from "@/hooks/use-toast";
import { explainAlternativeResult } from "@workspace/lottery-engine";
import { detectNewContests, formatUpdatedAt, type LatestAllResponse } from "@/lib/liveResults";
import { jsPDF } from "jspdf";
import {
  Trophy,
  Medal,
  BarChart3,
  Download,
  Tv2,
  ExternalLink,
  CheckCircle,
  XCircle,
  DollarSign,
  Mic,
  MicOff,
  Radio,
  FileText,
  AlignJustify,
  Loader2,
  RefreshCw,
} from "lucide-react";

const CANAL_CAIXA_URL = "https://www.youtube.com/@caixa/live";
const CANAL_CAIXA_CHANNEL_ID = "UCPbhr02AfVb2nd5pm12BxTw";

const PT_WORD_MAP: Record<string, number> = {
  'um':1,'uma':1,'dois':2,'duas':2,'três':3,'quatro':4,'cinco':5,'seis':6,'sete':7,
  'oito':8,'nove':9,'dez':10,'onze':11,'doze':12,'treze':13,'quatorze':14,'catorze':14,
  'quinze':15,'dezesseis':16,'dezasseis':16,'dezessete':17,'dezassete':17,'dezoito':18,
  'dezenove':19,'dezanove':19,'vinte':20,'trinta':30,'quarenta':40,'cinquenta':50,
  'sessenta':60,'setenta':70,'oitenta':80,
};
const TENS_VAL: Record<string,number> = {'vinte':20,'trinta':30,'quarenta':40,'cinquenta':50,'sessenta':60,'setenta':70,'oitenta':80};
const ONES_VAL: Record<string,number> = {'um':1,'uma':1,'dois':2,'duas':2,'três':3,'quatro':4,'cinco':5,'seis':6,'sete':7,'oito':8,'nove':9};

function extractNumbersFromSpeech(text: string): number[] {
  const found = new Set<number>();
  const lower = text.toLowerCase();
  Object.keys(TENS_VAL).forEach(ten => {
    Object.keys(ONES_VAL).forEach(one => {
      if (lower.includes(`${ten} e ${one}`)) {
        const n = TENS_VAL[ten] + ONES_VAL[one];
        if (n >= 1 && n <= 80) found.add(n);
      }
    });
  });
  Object.entries(PT_WORD_MAP).forEach(([word, val]) => {
    const re = new RegExp(`(?:^|\\s)${word}(?:\\s|$|[,;.])`, 'i');
    if (re.test(lower) && val >= 1 && val <= 80) found.add(val);
  });
  const digitRe = /\b(0?[1-9]|[1-7]\d|80)\b/g;
  let m;
  while ((m = digitRe.exec(text)) !== null) {
    const n = parseInt(m[1], 10);
    if (n >= 1 && n <= 80) found.add(n);
  }
  return Array.from(found).sort((a, b) => a - b);
}

function LiveSorteioCard({ userGames }: { userGames: any[] }) {
  const { data: lotteryTypes } = useLotteryTypes();
  const [selectedLotteryCheck, setSelectedLotteryCheck] = useState<string>("");
  const [checkResults, setCheckResults] = useState<{ game: any; matches: number[] }[]>([]);
  const [drawnNumbers, setDrawnNumbers] = useState<number[]>([]);
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [micError, setMicError] = useState('');
  const recognitionRef = useRef<any>(null);

  const runCheck = useCallback((drawn: number[], games: any[]) => {
    if (drawn.length === 0) { setCheckResults([]); return; }
    const gamesToCheck = selectedLotteryCheck && selectedLotteryCheck !== "all"
      ? games.filter(g => g.lotteryId === selectedLotteryCheck)
      : games;
    const results = gamesToCheck.map((game: any) => ({
      game,
      matches: (game.selectedNumbers as number[]).filter(n => drawn.includes(n)),
    }));
    results.sort((a, b) => b.matches.length - a.matches.length);
    setCheckResults(results);
  }, [selectedLotteryCheck]);

  useEffect(() => { runCheck(drawnNumbers, userGames); }, [drawnNumbers, selectedLotteryCheck, userGames, runCheck]);

  const startListening = useCallback(() => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { setMicError('Reconhecimento de voz não suportado neste navegador. Use Chrome ou Samsung Internet.'); return; }
    setMicError('');
    const recognition = new SR();
    recognition.lang = 'pt-BR';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event: any) => {
      let full = '';
      for (let i = 0; i < event.results.length; i++) full += event.results[i][0].transcript + ' ';
      setTranscript(full.trim());
      setDrawnNumbers(extractNumbersFromSpeech(full));
    };
    recognition.onerror = (e: any) => { if (e.error !== 'aborted') setMicError(`Erro: ${e.error}`); setIsListening(false); };
    recognition.onend = () => setIsListening(false);
    recognitionRef.current = recognition;
    recognition.start();
    setIsListening(true);
  }, []);

  const toggleListening = () => {
    if (isListening) { recognitionRef.current?.stop(); setIsListening(false); }
    else startListening();
  };

  useEffect(() => {
    const timer = setTimeout(() => startListening(), 800);
    return () => { clearTimeout(timer); recognitionRef.current?.stop(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearAll = () => {
    recognitionRef.current?.stop();
    setIsListening(false);
    setDrawnNumbers([]);
    setTranscript('');
    setCheckResults([]);
    setMicError('');
  };

  void transcript;

  const getLotteryName = (id: string) => (lotteryTypes as any[])?.find(l => l.id === id)?.displayName || id;

  return (
    <Card className="sk-card border-red-500/40 mb-6">
      <CardHeader className="pb-2">
        <CardTitle className="text-red-400 flex items-center gap-2 text-base">
          <Tv2 className="h-5 w-5" />
          Sorteio ao Vivo — Canal Oficial Caixa
          <div className="ml-auto flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            <span className="text-xs font-normal text-red-400">AO VIVO</span>
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="w-full rounded-xl overflow-hidden border border-red-500/20 bg-black" style={{ aspectRatio: '16/9' }}>
          <iframe
            className="w-full h-full"
            style={{ minHeight: 200 }}
            src={`https://www.youtube.com/embed/live_stream?channel=${CANAL_CAIXA_CHANNEL_ID}&autoplay=1`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            title="Sorteio ao Vivo — Canal Caixa"
          />
        </div>
        <div className="flex justify-end">
          <Button size="sm" variant="ghost" onClick={() => window.open(CANAL_CAIXA_URL, '_blank')} className="text-red-400 hover:text-red-300 gap-1.5 text-xs">
            <ExternalLink className="h-3.5 w-3.5" /> Abrir canal no YouTube
          </Button>
        </div>
        <div className="border-t border-white/10 pt-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-primary" />
              <p className="text-sm font-semibold text-primary">Conferência Automática por Áudio</p>
            </div>
            {(drawnNumbers.length > 0) && (
              <Button variant="ghost" size="sm" onClick={clearAll} className="text-muted-foreground text-xs h-11 px-2">Limpar</Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Ative o microfone e aponte para o áudio do sorteio. As dezenas pronunciadas são capturadas e conferidas automaticamente.
          </p>
          <div className="flex gap-2 items-center">
            <Select value={selectedLotteryCheck} onValueChange={setSelectedLotteryCheck}>
              <SelectTrigger className="flex-1"><SelectValue placeholder="Todas as modalidades" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as modalidades</SelectItem>
                {(lotteryTypes as any[])?.map((l: any) => <SelectItem key={l.id} value={l.id}>{l.displayName}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button
              onClick={toggleListening}
              className={`shrink-0 gap-2 font-semibold transition-all ${isListening ? 'bg-red-600 hover:bg-red-700 text-white border-red-500 animate-pulse' : 'bg-primary/20 hover:bg-primary/30 border border-primary/50 text-primary'}`}
            >
              {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              {isListening ? 'Parar' : 'Ativar Mic'}
            </Button>
          </div>
          {micError && <p className="text-xs text-red-400 bg-red-500/10 rounded-lg p-2">{micError}</p>}
          {drawnNumbers.length > 0 && (
            <div className="rounded-lg bg-white/5 border border-white/10 p-3 space-y-2">
              <p className="text-xs text-muted-foreground font-medium">
                {drawnNumbers.length} dezena{drawnNumbers.length !== 1 ? 's' : ''} detectada{drawnNumbers.length !== 1 ? 's' : ''}
                {isListening && <span className="ml-2 text-green-400 animate-pulse">● ouvindo...</span>}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {drawnNumbers.map(n => (
                  <img key={n} src={`/dezenas/dezena_${n.toString().padStart(2, '0')}.svg`} alt={n.toString().padStart(2,'0')} draggable={false} className="w-8 h-8 [filter:drop-shadow(0_0_3px_rgba(0,220,255,0.35))]" />
                ))}
              </div>
            </div>
          )}
          {isListening && drawnNumbers.length === 0 && (
            <div className="flex items-center gap-2 text-xs text-green-400 animate-pulse">
              <Mic className="h-3.5 w-3.5" /> Ouvindo... aguardando dezenas pronunciadas
            </div>
          )}
          {checkResults.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                {checkResults.filter(r => r.matches.length > 0).length} jogo(s) com acerto(s) de {checkResults.length} conferidos
              </p>
              <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
                {checkResults.map((res, i) => (
                  <div key={i} className={`rounded-lg p-2.5 border text-xs flex items-start gap-2 ${res.matches.length >= 4 ? 'bg-green-500/10 border-green-500/30' : res.matches.length >= 2 ? 'bg-yellow-500/10 border-yellow-500/30' : 'bg-white/5 border-white/10 opacity-50'}`}>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
                        <Badge variant="secondary" className="text-xs py-0 px-1.5">{getLotteryName(res.game.lotteryId)}</Badge>
                        <span className={`font-bold text-xs ${res.matches.length >= 4 ? 'text-green-400' : res.matches.length >= 2 ? 'text-yellow-400' : 'text-muted-foreground'}`}>
                          {res.matches.length} acerto{res.matches.length !== 1 ? 's' : ''}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {(res.game.selectedNumbers as number[]).map((n: number) => (
                          <img key={n} src={`/dezenas/dezena_${n.toString().padStart(2, '0')}.svg`} alt={n.toString().padStart(2, '0')} draggable={false}
                            className={`w-7 h-7 transition-all ${res.matches.includes(n) ? '[filter:drop-shadow(0_0_3px_rgba(0,255,100,0.4))]' : 'opacity-30'}`}
                          />
                        ))}
                      </div>
                    </div>
                    {res.matches.length >= 2 ? <CheckCircle className="h-4 w-4 text-green-400 shrink-0 mt-0.5" /> : <XCircle className="h-4 w-4 text-white/20 shrink-0 mt-0.5" />}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default function Results() {
  const queryClient = useQueryClient();
  const [filterLottery, setFilterLottery] = useState<string>('all');
  const [searchContest, setSearchContest] = useState<string>('');
  const [showCelebration, setShowCelebration] = useState(false);
  const [celebrationPrize, setCelebrationPrize] = useState<string>();
  const [filterDate, setFilterDate] = useState<string>('');
  const [clearingGames, setClearingGames] = useState(false);
  const [pdfMenuOpen, setPdfMenuOpen] = useState(false);
  const pdfMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pdfMenuOpen) return;
    const handler = (e: MouseEvent) => {
      if (pdfMenuRef.current && !pdfMenuRef.current.contains(e.target as Node)) {
        setPdfMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [pdfMenuOpen]);

  void showCelebration;
  void celebrationPrize;
  void setCelebrationPrize;
  void setShowCelebration;

  const handleClearAllGames = async () => {
    if (!window.confirm('Tem certeza que deseja remover todos os jogos salvos? Esta ação não pode ser desfeita.')) return;
    setClearingGames(true);
    try {
      const r = await apiFetch('/api/games', { method: 'DELETE' });
      if (r.ok) {
        queryClient.invalidateQueries({ queryKey: ['/api/games'] });
        queryClient.invalidateQueries({ queryKey: ['/api/users/stats'] });
      }
    } finally {
      setClearingGames(false);
    }
  };

  const { data: lotteryTypes } = useLotteryTypes();

  // Status ao vivo (janela de sorteio + verificação na Caixa) — polling curto
  // na janela (15s) e normal fora dela; a chave é compartilhada com o hook
  // global de conferência, então é uma só chamada para o app inteiro.
  const { toast } = useToast();
  const liveStatus = useLiveStatus();
  const inWindow = liveStatus.inWindow;

  const { data: userStats, isLoading: statsLoading } = useQuery({
    queryKey: ["/api/users/stats"],
    queryFn: async () => {
      const response = await apiFetch('/api/users/stats');
      if (!response.ok) throw new Error('Failed to fetch user stats');
      return response.json();
    },
    refetchInterval: inWindow ? 15_000 : 30_000,
    refetchOnWindowFocus: false,
    staleTime: 20_000,
  });

  const { data: userGames, isLoading: gamesLoading } = useQuery({
    queryKey: ["/api/games"],
    queryFn: async () => {
      const response = await apiFetch('/api/games?limit=100');
      if (!response.ok) throw new Error('Falha ao buscar jogos');
      return response.json();
    },
    refetchInterval: inWindow ? 15_000 : 30_000,
    refetchOnWindowFocus: false,
    staleTime: 20_000,
  });

  const gamesList: any[] = (userGames as any[]) || [];

  const filteredGames = gamesList.filter((game: any) => {
    if (filterLottery !== 'all' && game.lotteryId !== filterLottery) return false;
    if (searchContest && !game.contestNumber?.toString().includes(searchContest)) return false;
    if (filterDate) {
      const gameDate = new Date(game.createdAt).toLocaleDateString('pt-BR');
      const filterDateBR = new Date(filterDate + 'T00:00:00').toLocaleDateString('pt-BR');
      if (gameDate !== filterDateBR) return false;
    }
    return true;
  });

  const getLotteryName = (id: string) => (lotteryTypes as any[])?.find(l => l.id === id)?.displayName || id;

  const getMatchesColor = (matches: number, prizeWon: string) => {
    const prize = parseFloat(prizeWon || "0");
    if (prize > 1000) return "text-neon-gold";
    if (prize > 100) return "text-neon-green";
    if (prize > 0) return "text-accent";
    return "text-muted-foreground";
  };

  const totalPrizeWon = filteredGames.reduce((sum, game) => sum + parseFloat(game.prizeWon || "0"), 0);

  // ─── Últimos resultados oficiais em tempo real ───────────────────────────
  // Polling curto (15s) durante a janela de sorteio e lento fora dela (5 min).
  // Quando um concurso NOVO aparece (número maior que o anterior, só de dado
  // fresco — dado desatualizado nunca dispara), os jogos pendentes são
  // conferidos na hora, com toast e destaque nos jogos conferidos.
  const [justCheckedIds, setJustCheckedIds] = useState<number[]>([]);
  const prevContestsRef = useRef<Record<string, number>>({});

  const { data: latestAll, isFetching: latestFetching, refetch: refetchLatest } = useQuery({
    queryKey: ["/api/lotteries/latest-all"],
    queryFn: async (): Promise<LatestAllResponse> => {
      const r = await apiFetch('/api/lotteries/latest-all');
      if (!r.ok) return { lotteries: [], fetchedAt: new Date().toISOString(), inWindow: false };
      return r.json();
    },
    refetchInterval: inWindow ? 15_000 : 300_000,
    staleTime: 10_000,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    const items = latestAll?.lotteries ?? [];
    if (items.length === 0) return;
    const fresh = detectNewContests(prevContestsRef.current, items);
    // Registra os concursos atuais (a primeira leitura só inicializa).
    const snapshot: Record<string, number> = { ...prevContestsRef.current };
    for (const it of items) {
      if (it.available && !it.stale && it.contestNumber != null) snapshot[it.lotteryId] = it.contestNumber;
    }
    prevContestsRef.current = snapshot;
    if (fresh.length === 0) return;
    void (async () => {
      const summary = await runGamesCheck(queryClient, { force: true });
      if (!summary.ran || summary.updated === 0) return;
      const first = fresh[0];
      if (summary.won > 0 && summary.bestGame) {
        toast({
          title: '🎉 Você acertou!',
          description: `${summary.bestHits} pontos na ${getLotteryName(summary.bestGame.lotteryId)} — concurso #${summary.bestGame.contestNumber ?? first.contestNumber}. ${summary.won} jogo(s) premiado(s).`,
        });
      } else {
        toast({
          title: 'Resultado novo conferido',
          description: `${getLotteryName(first.lotteryId)} #${first.contestNumber}: ${summary.updated} jogo(s) conferido(s).`,
        });
      }
      setJustCheckedIds(summary.checkedIds);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestAll]);

  // O destaque "Conferido agora" some depois de 60s.
  useEffect(() => {
    if (justCheckedIds.length === 0) return;
    const t = setTimeout(() => setJustCheckedIds([]), 60_000);
    return () => clearTimeout(t);
  }, [justCheckedIds]);

  // ─── PDF 1: DETALHADO ─────────────────────────────────────────────────────────
  const exportPDFDetalhado = () => {
    try {
      const doc = new jsPDF();
      const W = doc.internal.pageSize.getWidth();
      const H = doc.internal.pageSize.getHeight();
      const MARGIN = 18;
      const LINE = 7;

      // Cabeçalho
      // Coleta informações de concurso/data dos jogos filtrados para exibir no PDF
      const concursosInfo = filteredGames.reduce<Record<string, { contest: number | null; date: string }>>((acc, g) => {
        if (!acc[g.lotteryId]) {
          acc[g.lotteryId] = {
            contest: g.contestNumber ?? null,
            date: g.createdAt ? new Date(g.createdAt).toLocaleDateString('pt-BR') : '—',
          };
        }
        return acc;
      }, {});

      doc.setFillColor(10, 10, 30);
      doc.rect(0, 0, W, 42, 'F');
      doc.setFontSize(18);
      doc.setTextColor(0, 200, 255);
      doc.setFont('helvetica', 'bold');
      doc.text('SHARK LOTERIAS', W / 2, 14, { align: 'center' });
      doc.setFontSize(10);
      doc.setTextColor(180, 180, 200);
      doc.setFont('helvetica', 'normal');
      doc.text('Relatório Detalhado de Jogos Gerados', W / 2, 22, { align: 'center' });
      doc.text(`Gerado em: ${new Date().toLocaleString('pt-BR')}`, W / 2, 30, { align: 'center' });
      // Linha de concurso: mostra o(s) concurso(s) presentes
      const contestLines = Object.entries(concursosInfo)
        .map(([lid, info]) => `${getLotteryName(lid)}: Concurso #${info.contest ?? '—'}`)
        .join('   ');
      doc.setFontSize(8.5);
      doc.setTextColor(0, 230, 120);
      doc.text(contestLines || 'Concurso: —', W / 2, 38, { align: 'center' });

      // Resumo
      let y = 54;
      doc.setFontSize(12);
      doc.setTextColor(0, 180, 255);
      doc.setFont('helvetica', 'bold');
      doc.text('RESUMO GERAL', MARGIN, y);
      y += LINE;
      doc.setDrawColor(0, 180, 255);
      doc.setLineWidth(0.4);
      doc.line(MARGIN, y, W - MARGIN, y);
      y += LINE;

      doc.setFontSize(10);
      doc.setTextColor(50, 50, 50);
      doc.setFont('helvetica', 'normal');
      doc.text(`Total de Jogos: ${filteredGames.length}`, MARGIN, y); y += LINE - 1;
      doc.text(`Jogos Premiados: ${userStats?.wins ?? 0}`, MARGIN, y); y += LINE - 1;
      doc.text(`Total Ganho: R$ ${totalPrizeWon.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`, MARGIN, y);
      if (filterLottery !== 'all') {
        y += LINE - 1;
        doc.text(`Filtro aplicado: ${getLotteryName(filterLottery)}`, MARGIN, y);
      }
      y += 10;

      // Jogos
      doc.setFontSize(12);
      doc.setTextColor(0, 180, 255);
      doc.setFont('helvetica', 'bold');
      doc.text('JOGOS', MARGIN, y);
      y += LINE;
      doc.line(MARGIN, y, W - MARGIN, y);
      y += LINE;

      filteredGames.forEach((game: any, idx: number) => {
        const blockH = 38;
        if (y + blockH > H - 20) { doc.addPage(); y = 20; }

        // Fundo alternado leve
        if (idx % 2 === 0) {
          doc.setFillColor(245, 248, 255);
          doc.rect(MARGIN - 2, y - 5, W - MARGIN * 2 + 4, blockH, 'F');
        }

        // Linha 1: número do jogo + modalidade + concurso
        doc.setFontSize(10);
        doc.setTextColor(0, 120, 200);
        doc.setFont('helvetica', 'bold');
        doc.text(`${idx + 1}. ${getLotteryName(game.lotteryId)}`, MARGIN, y);
        doc.setTextColor(100, 100, 120);
        doc.setFont('helvetica', 'normal');
        doc.text(`Concurso #${game.contestNumber ?? '—'}`, W / 2, y);

        // Linha 2: Dezenas
        y += LINE;
        doc.setTextColor(20, 20, 20);
        doc.setFont('helvetica', 'bold');
        const dezenas = (game.selectedNumbers as number[])
          .map((n: number) => n.toString().padStart(2, '0'))
          .join('  ');
        const dezLines = doc.splitTextToSize(`Dezenas: ${dezenas}`, W - MARGIN * 2);
        doc.setFontSize(9);
        dezLines.forEach((line: string) => {
          if (y > H - 20) { doc.addPage(); y = 20; }
          doc.text(line, MARGIN, y);
          y += 5.5;
        });

        // Linha 3: Estratégia | Data
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(80, 80, 100);
        doc.setFontSize(8.5);
        const estrategia = game.strategy ?? '—';
        const dataCriacao = new Date(game.createdAt).toLocaleString('pt-BR');
        doc.text(`Estratégia: ${estrategia}    |    Data: ${dataCriacao}`, MARGIN, y);
        y += 5.5;

        // Linha 4: Acertos | Prêmio
        const acertos = game.matches ?? '—';
        const premio = parseFloat(game.prizeWon || '0').toLocaleString('pt-BR', { minimumFractionDigits: 2 });
        doc.text(`Acertos: ${acertos}    |    Prêmio: R$ ${premio}`, MARGIN, y);
        y += 9;
      });

      // Rodapé
      const pages = (doc.internal as any).getNumberOfPages?.() ?? 1;
      for (let p = 1; p <= pages; p++) {
        doc.setPage(p);
        doc.setFontSize(7);
        doc.setTextColor(160, 160, 180);
        doc.text(`Shark Loterias — Uso pessoal | Página ${p} de ${pages}`, W / 2, H - 8, { align: 'center' });
      }

      doc.save(`Shark_Detalhado_${new Date().toLocaleDateString('pt-BR').replace(/\//g, '-')}.pdf`);
    } catch {
      alert('Erro ao gerar PDF detalhado.');
    }
  };

  // ─── PDF 2: COMPACTO ──────────────────────────────────────────────────────────
  // Formato: modalidade, total de jogos gerados, um jogo por linha como sequência:
  //   0203040506080910111216181920212225
  const exportPDFCompacto = () => {
    try {
      const doc = new jsPDF();
      const W = doc.internal.pageSize.getWidth();
      const H = doc.internal.pageSize.getHeight();
      const MARGIN = 18;
      const LINE = 7;

      // Cabeçalho
      doc.setFillColor(10, 10, 30);
      doc.rect(0, 0, W, 36, 'F');
      doc.setFontSize(16);
      doc.setTextColor(0, 200, 255);
      doc.setFont('helvetica', 'bold');
      doc.text('SHARK LOTERIAS', W / 2, 13, { align: 'center' });
      doc.setFontSize(9);
      doc.setTextColor(180, 180, 200);
      doc.setFont('helvetica', 'normal');
      doc.text(`Gerado em: ${new Date().toLocaleString('pt-BR')}`, W / 2, 21, { align: 'center' });
      doc.text(`Total de jogos: ${filteredGames.length}`, W / 2, 28, { align: 'center' });

      let y = 47;

      // Agrupa por modalidade
      const byLottery: Record<string, any[]> = {};
      filteredGames.forEach(game => {
        const key = game.lotteryId;
        if (!byLottery[key]) byLottery[key] = [];
        byLottery[key].push(game);
      });

      Object.entries(byLottery).forEach(([lotteryId, games]) => {
        if (y + 24 > H - 15) { doc.addPage(); y = 20; }

        // Cabeçalho do grupo
        doc.setFontSize(11);
        doc.setTextColor(0, 160, 220);
        doc.setFont('helvetica', 'bold');
        doc.text(getLotteryName(lotteryId).toUpperCase(), MARGIN, y);

        doc.setFontSize(8.5);
        doc.setTextColor(120, 120, 140);
        doc.setFont('helvetica', 'normal');
        const contestSample = games[0]?.contestNumber;
        const dateSample = games[0]?.createdAt
          ? new Date(games[0].createdAt).toLocaleDateString('pt-BR')
          : null;
        doc.text(
          `${games.length} jogo${games.length !== 1 ? 's' : ''}` +
          (contestSample ? `  •  Concurso #${contestSample}` : '') +
          (dateSample ? `  •  ${dateSample}` : ''),
          MARGIN,
          y + 6,
        );
        y += 13;
        doc.setDrawColor(0, 160, 220);
        doc.setLineWidth(0.3);
        doc.line(MARGIN, y, W - MARGIN, y);
        y += 5;

        games.forEach((game: any) => {
          if (y > H - 15) { doc.addPage(); y = 20; }
          const seq = (game.selectedNumbers as number[])
            .sort((a: number, b: number) => a - b)
            .map((n: number) => n.toString().padStart(2, '0'))
            .join('');
          doc.setFontSize(9.5);
          doc.setTextColor(20, 20, 20);
          doc.setFont('courier', 'normal');
          doc.text(seq, MARGIN, y);
          y += LINE - 0.5;
        });

        y += 7;
      });

      // Rodapé
      const pages = (doc.internal as any).getNumberOfPages?.() ?? 1;
      for (let p = 1; p <= pages; p++) {
        doc.setPage(p);
        doc.setFontSize(7);
        doc.setTextColor(160, 160, 180);
        doc.setFont('helvetica', 'normal');
        doc.text(`Shark Loterias — Uso pessoal | Página ${p} de ${pages}`, W / 2, H - 8, { align: 'center' });
      }

      doc.save(`Shark_Compacto_${new Date().toLocaleDateString('pt-BR').replace(/\//g, '-')}.pdf`);
    } catch {
      alert('Erro ao gerar PDF compacto.');
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="container mx-auto px-3 sm:px-4 py-6">
        <div className="text-center mb-5">
          <h2 className="text-xl sm:text-2xl font-bold neon-text text-primary mb-1">Resultados 📊</h2>
          <p className="text-xs sm:text-sm text-muted-foreground">Confira seus acertos, transmissão ao vivo e prêmios</p>

          <div className="flex justify-center mt-3 gap-2 flex-wrap">
            {/* Menu de exportar PDF */}
            <div className="relative" ref={pdfMenuRef}>
              <button
                onClick={() => setPdfMenuOpen(v => !v)}
                className="sk-btn-primary text-xs sm:text-sm"
              >
                <Download className="h-4 w-4" /> Exportar PDF ▾
              </button>
              {pdfMenuOpen && (
                <div
                  className="absolute left-0 mt-1 w-52 rounded-xl border border-white/10 bg-black/90 backdrop-blur-md shadow-xl z-50 overflow-hidden"
                >
                  <button
                    className="w-full flex items-center gap-2.5 px-4 py-3 text-sm text-left hover:bg-white/10 transition-colors"
                    onClick={() => { setPdfMenuOpen(false); exportPDFDetalhado(); }}
                  >
                    <FileText className="h-4 w-4 text-primary shrink-0" />
                    <div>
                      <div className="font-semibold text-white leading-tight">PDF Detalhado</div>
                      <div className="text-xs text-muted-foreground leading-tight">Modalidade, concurso, dezenas, estratégia</div>
                    </div>
                  </button>
                  <div className="border-t border-white/10" />
                  <button
                    className="w-full flex items-center gap-2.5 px-4 py-3 text-sm text-left hover:bg-white/10 transition-colors"
                    onClick={() => { setPdfMenuOpen(false); exportPDFCompacto(); }}
                  >
                    <AlignJustify className="h-4 w-4 text-primary shrink-0" />
                    <div>
                      <div className="font-semibold text-white leading-tight">PDF Compacto</div>
                      <div className="text-xs text-muted-foreground leading-tight">Só dezenas por linha (0203040506...)</div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            <button
              onClick={handleClearAllGames}
              disabled={clearingGames || gamesList.length === 0}
              className="sk-btn-outline text-xs sm:text-sm border-red-500/50 text-red-400 hover:bg-red-500/10"
            >
              <XCircle className="h-4 w-4" />
              {clearingGames ? 'Removendo...' : 'Limpar Jogos'}
            </button>
          </div>
        </div>

        {/* Cards de estatísticas */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-5">
          {[
            { label: "Total de Jogos", val: userStats?.totalGames ?? 0,     icon: Trophy,    color: "text-primary",    bg: "bg-primary/10"     },
            { label: "Premiados",      val: userStats?.wins ?? 0,            icon: Medal,     color: "text-neon-green", bg: "bg-green-500/10"   },
            { label: "Taxa de Acerto", val: `${userStats?.accuracy || 0}%`,  icon: BarChart3, color: "text-accent",     bg: "bg-accent/10"      },
            { label: "Total Ganho",    val: `R$ ${totalPrizeWon.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`, icon: DollarSign, color: "text-yellow-400", bg: "bg-yellow-500/10" },
          ].map((stat, i) => (
            <Card key={i} className="sk-card">
              <CardContent className="p-2 sm:p-3 flex flex-col items-center text-center">
                <div className={`w-7 h-7 sm:w-8 sm:h-8 ${stat.bg} rounded-lg flex items-center justify-center mb-1.5`}>
                  <stat.icon className={`h-3.5 w-3.5 sm:h-4 sm:w-4 ${stat.color}`} />
                </div>
                <div className={`text-base sm:text-lg font-bold ${stat.color} neon-text leading-tight`}>
                  {statsLoading ? "–" : stat.val}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5 leading-tight">{stat.label}</div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Transmissão ao vivo — aparece sozinha na janela de sorteio (19:50–22:00).
            Com transmissão confirmada: player oficial da Caixa. Na janela mas sem
            confirmação: link do canal em vez de um player vazio. */}
        {liveStatus.isLive ? (
          <LiveSorteioCard userGames={gamesList} />
        ) : inWindow ? (
          <Card className="sk-card border-red-500/40 mb-6">
            <CardContent className="py-4 space-y-3">
              <div className="flex items-center gap-3 text-sm">
                <Tv2 className="h-4 w-4 shrink-0 text-red-400" />
                <span className="text-foreground">Sorteio em andamento — a transmissão oficial ainda não foi confirmada.</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Os resultados aparecem abaixo assim que a Caixa publicar. Enquanto isso, assista ao vivo no canal oficial.
              </p>
              <Button size="sm" variant="outline" onClick={() => window.open(CANAL_CAIXA_URL, '_blank')} className="gap-1.5 text-xs border-red-500/50 text-red-400 hover:bg-red-500/10">
                <ExternalLink className="h-3.5 w-3.5" /> Abrir canal oficial no YouTube
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card className="sk-card mb-6">
            <CardContent className="py-4 flex items-center gap-3 text-muted-foreground text-sm">
              <Tv2 className="h-4 w-4 shrink-0" />
              <span>
                Nenhum sorteio ao vivo agora. O card de transmissão aparece automaticamente quando houver sorteio em andamento.
                {liveStatus.nextDrawAt ? ` Próximo sorteio: ${new Date(liveStatus.nextDrawAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.` : ''}
              </span>
            </CardContent>
          </Card>
        )}

        {/* Últimos resultados oficiais — atualiza sozinho, sem recarregar */}
        <Card className="sk-card mb-4">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <CardTitle className="text-primary text-base">Últimos resultados oficiais</CardTitle>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                {latestFetching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Atualizado às {formatUpdatedAt(latestAll?.fetchedAt)}</span>
                <button onClick={() => void refetchLatest()} className="flex items-center gap-1 text-primary hover:underline">
                  <RefreshCw className="h-3.5 w-3.5" /> Atualizar agora
                </button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {!latestAll ? (
              <div className="animate-pulse text-sm text-muted-foreground py-4 text-center">Carregando resultados...</div>
            ) : latestAll.lotteries.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">Resultados indisponíveis no momento. Tente atualizar.</p>
            ) : (
              <div className="space-y-2">
                {latestAll.lotteries.map((item) => (
                  <div key={item.lotteryId} className="rounded-lg bg-white/[0.04] border border-border/50 p-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold">{item.displayName}</span>
                        {item.contestNumber != null && (
                          <Badge variant="outline" className="text-xs">#{item.contestNumber}</Badge>
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">{item.drawDate ?? ''}</span>
                    </div>
                    {item.available && !item.stale && item.drawnNumbers.length > 0 ? (
                      <>
                        <div className="flex flex-wrap gap-1 mt-2">
                          {item.drawnNumbers.map((n) => (
                            <img key={n} src={`/dezenas/dezena_${n.toString().padStart(2, '0')}.svg`} alt={n.toString().padStart(2,'0')} draggable={false} loading="lazy" decoding="async" className="w-7 h-7 [filter:drop-shadow(0_0_2px_rgba(255,255,255,0.15))]" />
                          ))}
                        </div>
                        {item.lotteryId === "maismilionaria" && (item.drawnTrevos?.length ?? 0) > 0 && (
                          <div className="mt-2 flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">Trevos:</span>
                            {item.drawnTrevos!.map((n) => (
                              <span key={n} className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-emerald-400/50 bg-emerald-500/15 text-xs font-bold text-emerald-300">{n}</span>
                            ))}
                          </div>
                        )}
                      </>
                    ) : item.available && item.stale ? (
                      <p className="text-xs text-amber-400 mt-2">⚠️ Desatualizado — aguardando publicação da Caixa.</p>
                    ) : (
                      <p className="text-xs text-muted-foreground mt-2">Resultado indisponível no momento.</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Filtros */}
        <Card className="sk-card mb-4 p-3">
          <div className="grid grid-cols-1 gap-2">
            <Select value={filterLottery} onValueChange={setFilterLottery}>
              <SelectTrigger><SelectValue placeholder="Modalidade" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas</SelectItem>
                {(lotteryTypes as any[])?.map((l: any) => <SelectItem key={l.id} value={l.id}>{l.displayName}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input placeholder="Buscar concurso..." value={searchContest} onChange={e => setSearchContest(e.target.value)} />
            <Input type="date" value={filterDate} onChange={e => setFilterDate(e.target.value)} />
          </div>
          <div className="mt-2 text-xs text-muted-foreground">
            Mostrando {filteredGames.length} de {gamesList.length} jogos
          </div>
        </Card>

        {/* Histórico — sem card grande atrás da lista (Alex, 2026-12-12):
            os cards dos jogos ficam direto sobre o fundo. */}
        <section>
          <h2 className="section-title text-primary mb-3">Histórico de Jogos</h2>
          <div>
            {gamesLoading ? (
              <div className="animate-pulse text-sm text-muted-foreground py-4 text-center">Carregando...</div>
            ) : (
              <div className="space-y-3">
                {filteredGames.length > 0 ? filteredGames.map((game: any) => (
                  <Card key={game.id} className={`bg-white/[0.04] border-border/50 ${justCheckedIds.includes(game.id) ? 'ring-2 ring-primary/70 border-primary/50' : ''}`}>
                    <CardContent className="p-3">
                      <div className="flex justify-between items-center mb-2 flex-wrap gap-1">
                        <div className="flex gap-1.5 flex-wrap items-center">
                          <Badge variant="secondary" className="text-xs">{getLotteryName(game.lotteryId)}</Badge>
                          <Badge variant="outline" className="text-xs">#{game.contestNumber}</Badge>
                          {justCheckedIds.includes(game.id) && (
                            <Badge className="text-xs bg-primary/20 text-primary border-primary/50">Conferido agora</Badge>
                          )}
                          {game.status && game.status !== 'pending' && game.matches != null && (
                            <span className="text-xs font-semibold text-neon-green">✓ {game.matches} acerto{game.matches !== 1 ? 's' : ''}</span>
                          )}
                          {game.checkMode === 'alternative' ? (
                            <Badge variant="outline" className="text-xs border-amber-400/50 text-amber-300">
                              Alternativa · bilhete R$ {Number(game.ticketValue ?? 1).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-xs">Oficial (Caixa)</Badge>
                          )}
                        </div>
                        <div className={`text-sm font-bold ${getMatchesColor(game.matches, game.prizeWon)}`}>
                          R$ {parseFloat(game.prizeWon || "0").toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </div>
                      </div>
                      {game.checkMode === 'alternative' && game.status && game.status !== 'pending' && game.matches != null && (
                        <p className="text-xs text-muted-foreground mb-2">
                          {explainAlternativeResult(
                            game.lotteryId,
                            game.selectedNumbers.length,
                            game.matches,
                            Number(game.ticketValue ?? 1),
                          ).explanation}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-1">
                        {game.selectedNumbers.map((num: number) => (
                          <img key={num} src={`/dezenas/dezena_${num.toString().padStart(2, '0')}.svg`} alt={num.toString().padStart(2,'0')} draggable={false} loading="lazy" decoding="async" className="w-7 h-7 [filter:drop-shadow(0_0_2px_rgba(255,255,255,0.15))]" />
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                )) : (
                  <div className="text-center py-10 text-muted-foreground text-sm">
                    Nenhum jogo encontrado com os filtros aplicados.
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </main>
      <CelebrationAnimation isVisible={false} prizeAmount={undefined} onComplete={() => {}} />
    </div>
  );
}
