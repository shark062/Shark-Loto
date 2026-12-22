import { useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import {
  Info,
  AlertTriangle,
  BookOpen,
  Shield,
  Target,
  DollarSign,
  Clock,
  Users,
  Zap,
  Brain,
  Calculator,
  HelpCircle,
  CheckCircle,
  XCircle,
  Lightbulb,
  BarChart3
} from "lucide-react";
import { useLotteryTypes, useLotteryPrizes, useAlternativeDrawInfo } from "@/hooks/useLotteryData";
import { RefreshCw, Trophy, TrendingUp } from "lucide-react";
import LotteryIcon from "@/components/LotteryIcon";

interface LotteryInfo {
  id: string;
  name: string;
  displayName: string;
  color: string;
  minNumbers: number;
  maxNumbers: number;
  totalNumbers: number;
  drawDays: string[];
  drawTime: string;
  description: string;
  minBet: string;
  maxBet: string;
  prizes: Array<{
    tier: string;
    matches: number;
    probability: string;
    avgPrize: string;
  }>;
}

const getPrizeColor = (id: string) => {
  const colors: Record<string, string> = {
    'megasena': 'text-emerald-400',
    'lotofacil': 'text-purple-400',
    'quina': 'text-yellow-400',
    'lotomania': 'text-pink-400',
    'duplasena': 'text-yellow-400',
    'supersete': 'text-red-400',
    'maisMilionaria': 'text-green-400',
    'timemania': 'text-rose-400',
    'diadesorte': 'text-cyan-400',
    'loteca': 'text-orange-400'
  };
  return colors[id] || 'text-pink-400';
};

const getCategoriesForLottery = (id: string) => {
  const categories: Record<string, Array<{name: string, probability: string, prize: string, prizeType: string}>> = {
    'megasena': [
      { name: 'Sena (6 números)', probability: '1 em 50.063.860', prize: 'R$ 65.000.000', prizeType: 'Estimado' },
      { name: 'Quina (5 números)', probability: '1 em 154.518', prize: 'R$ 60.000', prizeType: 'Fixo' },
      { name: 'Quadra (4 números)', probability: '1 em 2.332', prize: 'R$ 1.200', prizeType: 'Fixo' },
    ],
    'lotofacil': [
      { name: '15 números', probability: '1 em 3.268.760', prize: 'R$ 1.500.000', prizeType: 'Estimado' },
      { name: '14 números', probability: '1 em 21.791', prize: 'R$ 1.500', prizeType: 'Fixo' },
      { name: '13 números', probability: '1 em 691', prize: 'R$ 30', prizeType: 'Fixo' },
      { name: '12 números', probability: '1 em 60', prize: 'R$ 12', prizeType: 'Fixo' },
      { name: '11 números', probability: '1 em 11', prize: 'R$ 6', prizeType: 'Fixo' },
    ],
    'quina': [
      { name: 'Quina (5 números)', probability: '1 em 24.040.016', prize: 'R$ 8.000.000', prizeType: 'Estimado' },
      { name: 'Quadra (4 números)', probability: '1 em 64.106', prize: 'R$ 9.000', prizeType: 'Fixo' },
      { name: 'Terno (3 números)', probability: '1 em 866', prize: 'R$ 120', prizeType: 'Fixo' },
    ],
    'lotomania': [
      { name: '20 números', probability: '1 em 11.372.635', prize: 'R$ 6.000.000', prizeType: 'Estimado' },
      { name: '19 números', probability: '1 em 352.551', prize: 'R$ 12.000', prizeType: 'Fixo' },
      { name: '18 números', probability: '1 em 24.235', prize: 'R$ 600', prizeType: 'Fixo' },
      { name: '17 números', probability: '1 em 2.776', prize: 'R$ 30', prizeType: 'Fixo' },
      { name: '16 números', probability: '1 em 472', prize: 'R$ 15', prizeType: 'Fixo' },
      { name: '0 números', probability: '1 em 11.372.635', prize: 'R$ 6.000.000', prizeType: 'Especial' },
    ],
    'duplasena': [
      { name: 'Sena (6 números)', probability: '1 em 15.890.700', prize: 'R$ 3.000.000', prizeType: 'Estimado' },
      { name: 'Quina (5 números)', probability: '1 em 60.192', prize: 'R$ 4.000', prizeType: 'Fixo' },
      { name: 'Quadra (4 números)', probability: '1 em 1.357', prize: 'R$ 100', prizeType: 'Fixo' },
      { name: 'Terno (3 números)', probability: '1 em 81', prize: 'R$ 5', prizeType: 'Fixo' },
    ],
    'super6': [
      { name: '6 acertos com 14 dezenas', probability: '1 em 16.671', prize: 'R$ 8.000,00', prizeType: 'Tabela alternativa · base R$ 1,00' },
      { name: '6 acertos com 15 dezenas', probability: '1 em 10.003', prize: 'R$ 6.000,00', prizeType: 'Tabela alternativa · base R$ 1,00' },
      { name: '6 acertos com 16 dezenas', probability: '1 em 6.252', prize: 'R$ 4.000,00', prizeType: 'Tabela alternativa · base R$ 1,00' },
      { name: '6 acertos com 17 dezenas', probability: '1 em 4.045', prize: 'R$ 2.500,00', prizeType: 'Tabela alternativa · base R$ 1,00' },
      { name: '6 acertos com 18 dezenas', probability: '1 em 2.697', prize: 'R$ 1.500,00', prizeType: 'Tabela alternativa · base R$ 1,00' },
      { name: '6 acertos com 19 dezenas', probability: '1 em 1.845', prize: 'R$ 1.000,00', prizeType: 'Tabela alternativa · base R$ 1,00' },
      { name: '6 acertos com 20 dezenas', probability: '1 em 1.292', prize: 'R$ 750,00', prizeType: 'Tabela alternativa · base R$ 1,00' },
      { name: '6 acertos com 25 dezenas', probability: '1 em 283', prize: 'R$ 170,00', prizeType: 'Tabela alternativa · base R$ 1,00' },
      { name: '6 acertos com 30 dezenas', probability: '1 em 84', prize: 'R$ 52,00', prizeType: 'Tabela alternativa · base R$ 1,00' },
      { name: '6 acertos com 35 dezenas', probability: '1 em 31', prize: 'R$ 19,00', prizeType: 'Tabela alternativa · base R$ 1,00' },
      { name: '6 acertos com 40 dezenas', probability: '1 em 13', prize: 'R$ 10,00', prizeType: 'Tabela alternativa · base R$ 1,00' },
      { name: '6 acertos com 50 dezenas', probability: '1 em 3', prize: 'R$ 2,00', prizeType: 'Tabela alternativa · base R$ 1,00' },
    ],
    'supersete': [
      { name: '7 colunas', probability: '1 em 10.000.000', prize: 'R$ 4.000.000', prizeType: 'Estimado' },
      { name: '6 colunas', probability: '1 em 1.000.000', prize: 'R$ 8.000', prizeType: 'Fixo' },
      { name: '5 colunas', probability: '1 em 100.000', prize: 'R$ 200', prizeType: 'Fixo' },
      { name: '4 colunas', probability: '1 em 10.000', prize: 'R$ 20', prizeType: 'Fixo' },
      { name: '3 colunas', probability: '1 em 1.000', prize: 'R$ 5', prizeType: 'Fixo' },
    ],
    'maisMilionaria': [
      { name: '6 + 2 trevos', probability: '1 em 238.360.500', prize: 'R$ 10.000.000', prizeType: 'Estimado' },
      { name: '6 + 1 trevo', probability: '1 em 79.453.500', prize: 'R$ 20.000', prizeType: 'Fixo' },
      { name: '6 + 0 trevos', probability: '1 em 39.726.750', prize: 'R$ 10.000', prizeType: 'Fixo' },
      { name: '5 + 2 trevos', probability: '1 em 1.357.510', prize: 'R$ 1.000', prizeType: 'Fixo' },
    ],
    'timemania': [
      { name: '7 números', probability: '1 em 26.472.637', prize: 'R$ 3.000.000', prizeType: 'Estimado' },
      { name: '6 números', probability: '1 em 216.103', prize: 'R$ 8.000', prizeType: 'Fixo' },
      { name: '5 números', probability: '1 em 5.220', prize: 'R$ 300', prizeType: 'Fixo' },
      { name: '4 números', probability: '1 em 276', prize: 'R$ 20', prizeType: 'Fixo' },
      { name: '3 números', probability: '1 em 29', prize: 'R$ 7', prizeType: 'Fixo' },
    ],
    'diadesorte': [
      { name: '7 números + mês', probability: '1 em 2.629.575', prize: 'R$ 1.000.000', prizeType: 'Estimado' },
      { name: '7 números', probability: '1 em 219.298', prize: 'R$ 10.000', prizeType: 'Fixo' },
      { name: '6 números + mês', probability: '1 em 39.761', prize: 'R$ 2.000', prizeType: 'Fixo' },
      { name: '6 números', probability: '1 em 3.314', prize: 'R$ 200', prizeType: 'Fixo' },
      { name: '5 números + mês', probability: '1 em 1.169', prize: 'R$ 50', prizeType: 'Fixo' },
      { name: '5 números', probability: '1 em 97', prize: 'R$ 20', prizeType: 'Fixo' },
      { name: '4 números', probability: '1 em 15', prize: 'R$ 4', prizeType: 'Fixo' },
    ],
    'loteca': [
      { name: '14 jogos', probability: '1 em 4.782.969', prize: 'R$ 500.000', prizeType: 'Estimado' },
      { name: '13 jogos', probability: '1 em 54.182', prize: 'R$ 1.500', prizeType: 'Fixo' },
    ],
  };
  return categories[id] || [];
};

const getDescriptionForLottery = (id: string) => {
  const descriptions: Record<string, string> = {
    'megasena': 'A maior e mais famosa loteria do Brasil. Sorteios às quartas-feiras e sábados.',
    'lotofacil': 'A loteria com maior probabilidade de acerto entre as modalidades da Caixa. Sorteios de segunda a sábado.',
    'quina': 'Sorteios diários de segunda a sábado.',
    'lotomania': 'Escolha 50 números e concorra a prêmios milionários.',
    'duplasena': 'Uma aposta, dois sorteios! Mais chances de ganhar.',
    'super6': 'Modalidade alternativa: escolha de 14 a 50 dezenas entre 1 e 60. O sorteio considera 6 dezenas; a tabela de cotação paga a faixa de 6 acertos conforme a quantidade marcada. Não é uma modalidade oficial da Caixa.',
    'supersete': 'Modalidade com sorteios três vezes por semana.',
    'maisMilionaria': 'A loteria com os maiores prêmios do Brasil.',
    'timemania': 'A loteria do seu time do coração.',
    'diadesorte': 'Escolha números e o mês da sorte.',
    'loteca': 'Palpites esportivos com grandes prêmios.',
  };
  return descriptions[id] || 'Modalidade de loteria com grandes prêmios.';
};

const getTipsForLottery = (id: string) => {
  const tips: Record<string, string[]> = {
    'megasena': [
      'Evite sequências numéricas como 1-2-3-4-5-6',
      'Distribua os números por toda a cartela',
      'Considere jogar com números que não saíram recentemente',
      'Use a estratégia mista: números quentes e frios'
    ],
    'lotofacil': [
      'Equilibre números das extremidades (1-5 e 21-25)',
      'Use estratégia de fechamento para reduzir custos',
      'Considere números que saem com mais frequência',
      'Evite apostar apenas em números baixos ou altos'
    ],
    'quina': [
      'Distribua os números pelas dezenas (1-10, 11-20, etc.)',
      'Misture números pares e ímpares',
      'Observe os números mais sorteados recentemente',
      'Use fechamentos para cobrir mais combinações (o custo sobe junto)'
    ],
    'lotomania': [
      'Distribua os números por toda a cartela (1 a 100)',
      'Evite concentrar números em poucas dezenas',
      'Considere a estratégia do zero (não acertar nenhum)',
      'Use fechamentos inteligentes para reduzir custos'
    ],
    'duplasena': [
      'Lembre-se: são dois sorteios por aposta',
      'Distribua números equilibradamente (1 a 50)',
      'Evite sequências óbvias',
      'Considere números que não saíram recentemente'
    ],
    'super6': [
      'Escolha de 14 a 50 dezenas no universo de 1 a 60.',
      'A faixa de premiação cadastrada exige os 6 números sorteados dentro do jogo.',
      'A cotação varia conforme a quantidade de dezenas marcadas e usa bilhete-base de R$ 1,00.',
      'As probabilidades exibidas são combinatórias, não previsões do próximo resultado.',
    ],
    'supersete': [
      'Escolha números de 0 a 9 para cada coluna',
      'Varie os números por coluna',
      'Evite repetir muitos números',
      'Use estratégias de fechamento'
    ],
    'maisMilionaria': [
      'Escolha 6 números principais + 2 trevos',
      'Distribua bem os números de 1 a 50',
      'Os trevos vão de 1 a 6',
      'Combine números quentes e frios'
    ],
    'timemania': [
      'Escolha 10 números de 1 a 80',
      'Distribua por todas as dezenas',
      'Escolha seu time do coração',
      'Misture números pares e ímpares'
    ],
    'diadesorte': [
      'Escolha 7 números de 1 a 31',
      'Selecione o mês da sorte',
      'Distribua números pelo calendário',
      'Considere datas especiais'
    ],
    'loteca': [
      'Analise o desempenho dos times',
      'Considere jogos em casa e fora',
      'Estude estatísticas recentes',
      'Varie entre 1, X e 2'
    ],
  };
  return tips[id] || [
    'Distribua os números equilibradamente',
    'Evite sequências óbvias',
    'Considere números quentes e frios',
    'Use estratégias de fechamento'
  ];
};

const getMinBetForLottery = (id: string): string => {
  const minBets: Record<string, string> = {
    megasena:    'R$ 5,00',
    lotofacil:   'R$ 3,00',
    quina:       'R$ 2,50',
    lotomania:   'R$ 3,00',
    duplasena:   'R$ 2,50',
    timemania:   'R$ 3,50',
    diadesorte:  'R$ 2,50',
    super6:      'Base de cotação: R$ 1,00',
    supersete:   'R$ 2,50',
    milionaria:  'R$ 6,00',
    maismilionaria: 'R$ 6,00',
    loteca:      'R$ 1,50',
  };
  return minBets[id] ?? 'R$ 2,50';
};

const getDrawDaysInPortuguese = (drawDays: string[]) => {
  const dayTranslation: Record<string, string> = {
    'Monday': 'Segunda',
    'Tuesday': 'Terça',
    'Wednesday': 'Quarta',
    'Thursday': 'Quinta',
    'Friday': 'Sexta',
    'Saturday': 'Sábado',
    'Sunday': 'Domingo'
  };

  return drawDays.map(day => dayTranslation[day] || day).join(', ');
};

// Componente que busca e exibe dados reais de premiação para cada loteria
function LotteryGuideItem({ lottery, prizeColor }: {
  lottery: { id: string; displayName: string; minNumbers: number; maxNumbers: number; totalNumbers: number; drawDays: string; drawTime: string; description: string; minBet: string; betLabel?: string; categories: any[] };
  prizeColor: string;
}) {
  const [, setLocation] = useLocation();
  const isSuper6 = lottery.id === "super6";
  const { data: prizes, isLoading, error, refetch } = useLotteryPrizes(lottery.id);
  const { data: super6Info, isLoading: super6Loading, error: super6Error, refetch: refetchSuper6 } = useAlternativeDrawInfo(isSuper6 ? "super6" : undefined);

  const formatDate = (isoDate: string | null) => {
    if (!isoDate) return '—';
    const d = new Date(isoDate.includes('T') ? isoDate : isoDate + 'T12:00:00');
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  return (
    <AccordionItem value={lottery.id} className="border border-white/10 rounded-xl overflow-hidden bg-black/20">
      <AccordionTrigger className="hover:no-underline px-4 py-3" data-testid={`lottery-accordion-${lottery.id}`}>
        <div className="flex items-center gap-3 w-full">
          <LotteryIcon lotteryId={lottery.id} size={32} />
          <div className="text-left flex-1 min-w-0">
            <h3 className={`text-sm font-bold ${prizeColor}`}>{lottery.displayName}</h3>
            <p className="text-xs text-muted-foreground truncate">
              {lottery.minNumbers}–{lottery.maxNumbers} números • {lottery.drawDays}
            </p>
          </div>
          {prizes?.accumulated && (
            <Badge className="bg-yellow-500/20 text-yellow-400 border-yellow-500/30 text-[10px] shrink-0">Acumulado</Badge>
          )}
        </div>
      </AccordionTrigger>

      <AccordionContent className="px-4 pb-4 space-y-4">
        {/* Descrição */}
        <p className="text-sm text-muted-foreground">{lottery.description}</p>

        {/* Dados básicos */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {[
            { label: 'Números', value: `${lottery.minNumbers}–${lottery.maxNumbers}` },
            { label: 'Faixa Total', value: `1 a ${lottery.totalNumbers}` },
            { label: lottery.betLabel || 'Aposta Mín.', value: lottery.minBet, highlight: true },
            { label: 'Horário', value: lottery.drawTime },
          ].map(item => (
            <div key={item.label} className="text-center p-2.5 bg-black/30 rounded-lg border border-white/5">
              <div className="text-xs text-muted-foreground mb-1">{item.label}</div>
              <div className={`text-sm font-bold ${item.highlight ? 'text-emerald-400' : 'text-foreground'}`}>
                {item.value}
              </div>
            </div>
          ))}
        </div>

        {/* Cabeçalho de Prêmios */}
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <Trophy className="h-4 w-4 text-yellow-400" />
            Estrutura de Prêmios
          </h4>
          <div className="flex items-center gap-2">
            {isSuper6 && super6Info?.contestNumber && (
              <span className="text-xs text-muted-foreground">Concurso #{super6Info.contestNumber}</span>
            )}
            {!isSuper6 && prizes && (
              <span className="text-xs text-muted-foreground">Concurso #{prizes.contestNumber}</span>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); isSuper6 ? refetchSuper6() : refetch(); }}
              className="p-1 hover:text-primary text-muted-foreground transition-colors"
              title="Atualizar dados"
            >
              <RefreshCw className={`h-3 w-3 ${(isSuper6 ? super6Loading : isLoading) ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Prêmio Estimado Próximo Concurso */}
        {!isSuper6 && prizes && prizes.estimatedPrize > 0 && (
          <div className="flex items-center justify-between px-3 py-2 bg-gradient-to-r from-yellow-500/10 to-transparent rounded-lg border border-yellow-500/20">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-yellow-400" />
              <div>
                <div className="text-xs text-muted-foreground">Estimado próximo sorteio</div>
                <div className="text-xs text-muted-foreground">Concurso #{prizes.nextContest}</div>
              </div>
            </div>
            <div className={`text-base font-black ${prizeColor}`}>
              {prizes.estimatedPrizeFormatted}
            </div>
          </div>
        )}

        {/* Cotação alternativa obtida diretamente da página do Super 6. */}
        {isSuper6 ? (
          <div className="space-y-2">
            {super6Info?.stale && (
              <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-200">
                O calendário do próximo sorteio não foi confirmado por uma fonte atual. A tabela de cotação abaixo permanece limitada aos valores publicados pela fonte indicada.
              </div>
            )}
            <div className="grid grid-cols-[1fr_auto] gap-3 px-3 text-xs font-semibold text-muted-foreground">
              <span>Dezenas marcadas</span><span>Prêmio por R$ 1,00</span>
            </div>
            {super6Loading ? (
              [...Array(6)].map((_, i) => <div key={i} className="h-11 rounded-lg bg-white/5 animate-pulse" />)
            ) : super6Error || !super6Info?.quotes?.length ? (
              <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-sm text-muted-foreground">
                Cotação temporariamente indisponível. A tabela será exibida quando as 12 faixas forem confirmadas na fonte.
                <button onClick={() => refetchSuper6()} className="ml-2 text-primary underline">Tentar novamente</button>
              </div>
            ) : (
              super6Info.quotes.map((quote) => (
                <div key={quote.markedNumbers} className="flex items-center justify-between gap-3 rounded-lg border border-white/5 bg-black/20 p-3">
                  <span className="text-sm text-foreground">{quote.markedNumbers} dezenas</span>
                  <span className="text-sm font-bold text-emerald-400">{quote.prizeFormatted}</span>
                </div>
              ))
            )}
            {super6Info?.sourceUrl && <a href={super6Info.sourceUrl} target="_blank" rel="noreferrer" className="block text-xs text-muted-foreground underline">Fonte da cotação • SuperJogo</a>}
            <p className="text-xs text-muted-foreground">Valores publicados para uma aposta-base de R$ 1,00. Limite máximo informado pela plataforma: R$ 75.000 por modalidade e cliente.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {isLoading ? (
              // Skeleton de carregamento
              [...Array(lottery.categories.length || 3)].map((_, i) => (
                <div key={i} className="flex items-center justify-between p-3 bg-black/20 rounded-lg animate-pulse">
                  <div className="flex items-center gap-3">
                    <div className="w-6 h-6 bg-white/10 rounded-full" />
                    <div className="space-y-1">
                      <div className="h-3 bg-white/10 rounded w-28" />
                      <div className="h-2 bg-white/10 rounded w-36" />
                    </div>
                  </div>
                  <div className="space-y-1 text-right">
                    <div className="h-4 bg-white/10 rounded w-24" />
                    <div className="h-2 bg-white/10 rounded w-16" />
                  </div>
                </div>
              ))
            ) : error || !prizes || prizes.prizes.length === 0 ? (
              // Fallback para dados estáticos quando API falha
              lottery.categories.map((cat: any, i: number) => (
                <div key={i} className="flex items-center justify-between p-3 bg-black/20 rounded-lg border border-white/5">
                  <div className="flex items-center gap-3">
                    <Badge variant="secondary" className="w-6 h-6 flex items-center justify-center text-xs p-0 rounded-full">
                      {i + 1}
                    </Badge>
                    <div>
                      <div className="text-sm font-medium text-foreground">{cat.name}</div>
                      <div className="text-xs text-muted-foreground">Prob: {cat.probability}</div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold text-emerald-400">{cat.prize}</div>
                    <div className="text-xs text-muted-foreground">{cat.prizeType}</div>
                  </div>
                </div>
              ))
            ) : (
              // Dados REAIS da Caixa
              prizes.prizes.map((tier, i) => {
                const staticCat = lottery.categories[i];
                return (
                  <div key={i} className="flex items-center justify-between p-3 bg-black/20 rounded-lg border border-white/5 hover:border-white/10 transition-colors">
                    <div className="flex items-center gap-3">
                      <Badge
                        variant="secondary"
                        className="w-6 h-6 flex items-center justify-center text-xs p-0 rounded-full shrink-0 bg-white/10"
                      >
                        {tier.tier}
                      </Badge>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-foreground truncate">{tier.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {staticCat?.probability ? `Prob: ${staticCat.probability}` : ''}
                          {tier.winners > 0 ? ` · ${tier.winners.toLocaleString('pt-BR')} ganhador${tier.winners !== 1 ? 'es' : ''}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 ml-2">
                      <div className={`text-sm font-bold ${tier.isAccumulated ? 'text-yellow-400' : 'text-emerald-400'}`}>
                        {tier.prizeFormatted}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {tier.isAccumulated ? '🔄 Acumulado' : tier.winners > 0 ? 'Rateado' : 'Fixo'}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
  
  
        )}
        {/* Última atualização */}
        {prizes?.drawDate && (
          <p className="text-xs text-muted-foreground text-center">
            Último sorteio: {formatDate(prizes.drawDate)} • Dados da Caixa Econômica Federal
          </p>
        )}

        {/* Botão jogar */}
        <Button
          onClick={() => setLocation(`/generator?lottery=${lottery.id}`)}
          className="w-full bg-white/5 hover:bg-white/10 border border-white/10 hover:border-white/20 text-foreground"
          variant="ghost"
          data-testid={`play-${lottery.id}-button`}
        >
          <Zap className="h-4 w-4 mr-2 text-yellow-400" />
          Jogar {lottery.displayName}
        </Button>
      </AccordionContent>
    </AccordionItem>
  );
}

export default function Information() {
  const [, setLocation] = useLocation();
  const getColorClass = (color: string) => {
    const colorMap: Record<string, string> = {
      'neon-green': 'text-neon-green',
      'neon-purple': 'text-neon-purple',
      'neon-pink': 'text-neon-pink',
      'primary': 'text-primary',
      'accent': 'text-accent',
    };
    return colorMap[color] || 'text-primary';
  };

  // Usar dados das loterias do sistema
  const { data: lotteryTypes, isLoading: lotteriesLoading } = useLotteryTypes();

  // Mapear dados das loterias com informações completas
  const lotteryData = lotteryTypes?.map(lottery => ({
    id: lottery.id,
    name: lottery.name,
    displayName: lottery.displayName,
    color: getPrizeColor(lottery.id),
    minNumbers: lottery.minNumbers,
    maxNumbers: lottery.maxNumbers,
    totalNumbers: lottery.totalNumbers,
    drawDays: getDrawDaysInPortuguese(lottery.drawDays || []),
    drawTime: lottery.drawTime || '20:50',
    categories: getCategoriesForLottery(lottery.id),
    description: getDescriptionForLottery(lottery.id),
    tips: getTipsForLottery(lottery.id),
    minBet: getMinBetForLottery(lottery.id),
    betLabel: lottery.id === 'super6' ? 'Bilhete-base' : 'Aposta Mín.'
  })) || [];

  return (
    <div className="min-h-screen bg-background text-foreground">

      <main className="container mx-auto px-4 py-8">
        {/* Cabeçalho */}
        <div className="text-center mb-8">
          <h2 className="section-title font-bold neon-text text-primary mb-2" data-testid="information-title">
            Informações 📚
          </h2>
          <p className="text-muted-foreground">
            Tudo que você precisa saber sobre as loterias federais brasileiras
          </p>
        </div>

        {/* Estatísticas Rápidas */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
          <Card className="sk-card">
            <CardContent className="p-3 flex flex-col items-center text-center">
              <Target className="h-5 w-5 mb-1.5 text-primary" />
              <div className="text-lg font-bold text-primary neon-text">{lotteryData.length}</div>
              <div className="text-xs text-muted-foreground">Modalidades</div>
            </CardContent>
          </Card>

          <Card className="sk-card">
            <CardContent className="p-3 flex flex-col items-center text-center">
              <Clock className="h-5 w-5 mb-1.5 text-accent" />
              <div className="text-lg font-bold text-accent neon-text">6x</div>
              <div className="text-xs text-muted-foreground">Sorteios/Semana</div>
            </CardContent>
          </Card>

          <Card className="sk-card">
            <CardContent className="p-3 flex flex-col items-center text-center">
              <DollarSign className="h-5 w-5 mb-1.5 text-neon-green" />
              <div className="text-lg font-bold text-neon-green neon-text">R$ 2,50</div>
              <div className="text-xs text-muted-foreground">Aposta Mínima</div>
            </CardContent>
          </Card>

          <Card className="sk-card">
            <CardContent className="p-3 flex flex-col items-center text-center">
              <Users className="h-5 w-5 mb-1.5 text-secondary" />
              <div className="text-lg font-bold text-secondary neon-text">Milhões</div>
              <div className="text-xs text-muted-foreground">de Apostadores</div>
            </CardContent>
          </Card>
        </div>

        {/* Como o Shark Loterias Funciona */}
        <Card className="sk-card mb-8">
          <CardHeader>
            <CardTitle className="text-primary flex items-center">
              <Brain className="h-6 w-6 mr-2" />
              Como o Shark Loterias Funciona
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-6">
              <div className="flex flex-col items-center text-center">
                <div className="w-10 h-10 bg-black/20 rounded-full flex items-center justify-center mb-3">
                  <Target className="h-5 w-5 text-primary" />
                </div>
                <h4 className="font-semibold text-foreground mb-1 text-sm">1. Análise de Dados</h4>
                <p className="text-xs text-muted-foreground">
                  Coletamos dados oficiais da Loterias Caixa em tempo real e analisamos padrões históricos dos sorteios.
                </p>
              </div>

              <div className="flex flex-col items-center text-center">
                <div className="w-10 h-10 bg-black/20 rounded-full flex items-center justify-center mb-3">
                  <Brain className="h-5 w-5 text-secondary" />
                </div>
                <h4 className="font-semibold text-foreground mb-1 text-sm">2. IA Inteligente</h4>
                <p className="text-xs text-muted-foreground">
                  Nossa inteligência artificial processa estatísticas e identifica tendências para gerar estratégias otimizadas.
                </p>
              </div>

              <div className="flex flex-col items-center text-center">
                <div className="w-10 h-10 bg-black/20 rounded-full flex items-center justify-center mb-3">
                  <Zap className="h-5 w-5 text-accent" />
                </div>
                <h4 className="font-semibold text-foreground mb-1 text-sm">3. Geração Inteligente</h4>
                <p className="text-xs text-muted-foreground">
                  Geramos jogos baseados em números quentes, frios e estratégias mistas a partir do histórico de sorteios — sem prometer prêmio: cada combinação tem a mesma probabilidade.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Informações das Loterias */}
        <Card className="sk-card mb-8">
          <CardHeader>
            <CardTitle className="text-accent flex items-center">
              <BookOpen className="h-6 w-6 mr-2" />
              Guia Completo das Modalidades
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Accordion type="single" collapsible className="space-y-2">
              {lotteryData.map((lottery) => (
                <AccordionItem key={lottery.id} value={lottery.id} className="border border-border/50 rounded-lg px-4">
                  <AccordionTrigger className="hover:no-underline" data-testid={`lottery-accordion-${lottery.id}`}>
                    <div className="flex items-center space-x-3">
                      <LotteryIcon lotteryId={lottery.id} size={28} />
                      <div className="text-left">
                        <h3 className={`text-base font-bold ${getPrizeColor(lottery.id)} neon-text`}>
                          {lottery.displayName}
                        </h3>
                        <p className="text-sm text-muted-foreground">
                          {lottery.minNumbers}-{lottery.maxNumbers} números • {lottery.drawDays}
                        </p>
                      </div>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="space-y-4 pt-4">
                    {/* Descrição */}
                    <p className="text-muted-foreground">{lottery.description}</p>

                    {/* Informações Básicas */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="text-center p-3 bg-black/20 rounded-lg">
                        <div className="text-sm text-muted-foreground mb-1">Números</div>
                        <div className="font-bold text-foreground">
                          {lottery.minNumbers} - {lottery.maxNumbers}
                        </div>
                      </div>

                      <div className="text-center p-3 bg-black/20 rounded-lg">
                        <div className="text-sm text-muted-foreground mb-1">Faixa Total</div>
                        <div className="font-bold text-foreground">
                          1 a {lottery.totalNumbers}
                        </div>
                      </div>

                      <div className="text-center p-3 bg-black/20 rounded-lg">
                        <div className="text-sm text-muted-foreground mb-1">Aposta Mín.</div>
                        <div className="font-bold text-neon-green">
                          {lottery.minBet}
                        </div>
                      </div>

                      <div className="text-center p-3 bg-black/20 rounded-lg">
                        <div className="text-sm text-muted-foreground mb-1">Horário</div>
                        <div className="font-bold text-foreground">
                          {lottery.drawTime}
                        </div>
                      </div>
                    </div>

                    {/* Estrutura de Prêmios */}
                    <div>
                      <h4 className="font-semibold text-foreground mb-3 flex items-center">
                        <DollarSign className="h-4 w-4 mr-2 text-neon-green" />
                        Estrutura de Prêmios
                      </h4>
                      <div className="space-y-2">
                        {lottery.categories.map((category, index) => (
                          <div key={index} className="flex items-center justify-between p-3 bg-black/20 rounded-lg">
                            <div className="flex items-center space-x-3">
                              <Badge variant="secondary" className="text-xs px-2 py-1">
                                {index + 1}º
                              </Badge>
                              <div>
                                <div className="font-medium text-foreground">{category.name}</div>
                                <div className="text-xs text-muted-foreground">
                                  Probabilidade: {category.probability}
                                </div>
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-bold text-neon-green">{category.prize}</div>
                              <div className="text-xs text-muted-foreground">{category.prizeType}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Ação Rápida */}
                    <div className="text-center pt-2">
                      <Button
                        onClick={() => setLocation(`/generator?lottery=${lottery.id}`)}
                        data-testid={`play-${lottery.id}-button`}
                      >
                        <Zap className="h-4 w-4 mr-2" />
                        Jogar {lottery.name}
                      </Button>
                    </div>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </CardContent>
        </Card>

        {/* Dicas e Estratégias */}
        <div className="grid grid-cols-1 gap-6 mb-8">
          {/* Dicas */}
          <Card className="sk-card">
            <CardHeader>
              <CardTitle className="text-secondary flex items-center">
                <Lightbulb className="h-5 w-5 mr-2" />
                Dicas Importantes
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-start space-x-3">
                <CheckCircle className="h-5 w-5 text-neon-green mt-0.5 flex-shrink-0" />
                <div>
                  <h4 className="font-medium text-foreground mb-1">Jogue com Responsabilidade</h4>
                  <p className="text-sm text-muted-foreground">
                    Estabeleça um orçamento mensal e nunca aposte mais do que pode perder sem comprometer seu sustento.
                  </p>
                </div>
              </div>

              <div className="flex items-start space-x-3">
                <CheckCircle className="h-5 w-5 text-neon-green mt-0.5 flex-shrink-0" />
                <div>
                  <h4 className="font-medium text-foreground mb-1">Use Estratégias Diversificadas</h4>
                  <p className="text-sm text-muted-foreground">
                    Combine números quentes, frios e mornos para diversificar seus jogos com base no histórico — sem mudar a probabilidade de cada combinação.
                  </p>
                </div>
              </div>

              <div className="flex items-start space-x-3">
                <CheckCircle className="h-5 w-5 text-neon-green mt-0.5 flex-shrink-0" />
                <div>
                  <h4 className="font-medium text-foreground mb-1">Acompanhe os Resultados</h4>
                  <p className="text-sm text-muted-foreground">
                    Monitore regularmente seus jogos e analise padrões para aprimorar suas estratégias futuras.
                  </p>
                </div>
              </div>

              <div className="flex items-start space-x-3">
                <CheckCircle className="h-5 w-5 text-neon-green mt-0.5 flex-shrink-0" />
                <div>
                  <h4 className="font-medium text-foreground mb-1">Use a IA do Shark Loterias</h4>
                  <p className="text-sm text-muted-foreground">
                    Nossa inteligência artificial aprende continuamente com os dados para organizar seus jogos a partir de padrões históricos — sem mudar a probabilidade de acerto.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Perguntas Frequentes */}
          <Card className="sk-card">
            <CardHeader>
              <CardTitle className="text-accent flex items-center">
                <HelpCircle className="h-5 w-5 mr-2" />
                Perguntas Frequentes
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Accordion type="single" collapsible className="space-y-2">
                <AccordionItem value="faq-1" className="border-b border-border/50">
                  <AccordionTrigger className="text-sm font-medium text-left">
                    Como funciona a análise de números quentes e frios?
                  </AccordionTrigger>
                  <AccordionContent className="text-sm text-muted-foreground">
                    Analisamos a frequência de saída dos números nos últimos 50 concursos. Números que saíram mais vezes são "quentes",
                    os que saíram menos são "frios", e os com frequência intermediária são "mornos".
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="faq-2" className="border-b border-border/50">
                  <AccordionTrigger className="text-sm font-medium text-left">
                    A IA realmente aumenta as chances de ganhar?
                  </AccordionTrigger>
                  <AccordionContent className="text-sm text-muted-foreground">
                    Não. Nenhuma análise muda a probabilidade de uma combinação ser sorteada — cada jogo tem a mesma chance, e cada sorteio é independente. O que a análise faz é organizar os jogos a partir de padrões históricos (frequência, atraso, soma, paridade), sem prometer prêmios.
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="faq-3" className="border-b border-border/50">
                  <AccordionTrigger className="text-sm font-medium text-left">
                    Os dados são realmente oficiais da Caixa?
                  </AccordionTrigger>
                  <AccordionContent className="text-sm text-muted-foreground">
                    Sim, coletamos todos os dados diretamente do site oficial da Loterias Caixa,
                    garantindo informações sempre atualizadas e confiáveis para suas análises.
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="faq-4" className="border-b-0">
                  <AccordionTrigger className="text-sm font-medium text-left">
                    Posso usar o aplicativo offline?
                  </AccordionTrigger>
                  <AccordionContent className="text-sm text-muted-foreground">
                    O Shark Loterias funciona online e offline. Você pode gerar jogos offline usando dados em cache,
                    mas precisa estar online para sincronizar e obter os resultados mais recentes.
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </CardContent>
          </Card>
        </div>

        {/* Aviso Legal e Isenção de Responsabilidade */}
        <Card className="sk-card">
          <CardHeader>
            <CardTitle className="text-destructive flex items-center">
              <AlertTriangle className="h-6 w-6 mr-2" />
              Aviso Legal e Isenção de Responsabilidade
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-start space-x-3">
              <XCircle className="h-5 w-5 text-destructive mt-0.5 flex-shrink-0" />
              <div>
                <h4 className="font-medium text-foreground mb-1">Não Garantimos Prêmios</h4>
                <p className="text-sm text-muted-foreground">
                  O Shark Loterias é uma ferramenta de análise estatística e educacional. Não garantimos vitórias ou prêmios em qualquer modalidade de loteria brasileira.
                </p>
              </div>
            </div>

            <div className="flex items-start space-x-3">
              <XCircle className="h-5 w-5 text-destructive mt-0.5 flex-shrink-0" />
              <div>
                <h4 className="font-medium text-foreground mb-1">Jogo Responsável</h4>
                <p className="text-sm text-muted-foreground">
                  Loterias envolvem riscos financeiros. Jogue apenas o que pode perder e procure ajuda profissional se desenvolver problemas com jogos.
                </p>
              </div>
            </div>

            <div className="flex items-start space-x-3">
              <XCircle className="h-5 w-5 text-destructive mt-0.5 flex-shrink-0" />
              <div>
                <h4 className="font-medium text-foreground mb-1">Isenção Total de Responsabilidade</h4>
                <p className="text-sm text-muted-foreground">
                  Não nos responsabilizamos por perdas financeiras ou decisões tomadas com base em nossas análises. Nossa função é puramente educacional e informativa.
                </p>
              </div>
            </div>

            <div className="bg-white/[0.04] rounded-lg p-4 mt-4">
              <div className="flex items-center space-x-2 mb-2">
                <Shield className="h-5 w-5 text-primary" />
                <span className="font-medium text-foreground">Objetivo do Shark Loterias</span>
              </div>
              <p className="text-sm text-muted-foreground">
                Nossa missão é fornecer ferramentas de análise estatística avançada para ajudar usuários brasileiros a tomar
                decisões mais informadas sobre loterias, sempre respeitando os limites das probabilidades matemáticas.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Ações Rápidas */}
        <div className="text-center mt-8">
          <div className="inline-flex gap-4">
            <Button
              onClick={() => setLocation('/generator')}
              data-testid="start-playing-button"
            >
              <Zap className="h-4 w-4 mr-2" />
              Começar a Jogar
            </Button>

            <Button
              onClick={() => setLocation('/heat-map')}
              variant="outline"
              data-testid="view-analysis-button"
            >
              <BarChart3 className="h-4 w-4 mr-2" />
              Ver Análises
            </Button>
          </div>
        </div>
      </main>

      {/* Rodapé do Desenvolvedor */}
      <footer className="text-center py-4 mt-8 border-t border-border/20">
        <p className="text-xs text-muted-foreground">
          desenvolvido por <span className="text-accent font-semibold">Shark062</span>
        </p>
      </footer>
    </div>
  );
}