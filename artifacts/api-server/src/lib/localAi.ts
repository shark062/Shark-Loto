import { LOTTERIES, fetchHistoricalDraws, computeFrequencies } from "./lotteryData";

// ─── IA local estatística (sem chave, sem custo) ─────────────────────────────
// Visão do Alex: motor estatístico local gratuito para todo mundo; chave de
// API é opcional para conversa livre com IA externa. Sem provider
// configurado, o chat responde com dados reais (frequência, atraso,
// quentes/frias) em vez de "nenhuma IA disponível".
export async function localStatisticalReply(message: string): Promise<string> {
  const lower = message.toLowerCase();
  const lotteryMap: Record<string, string> = {
    "mega": "megasena", "lotofácil": "lotofacil", "lotofacil": "lotofacil",
    "quina": "quina", "lotomania": "lotomania", "dupla": "duplasena",
    "timemania": "timemania", "dia de sorte": "diadesorte", "super sete": "supersete",
  };
  let lotteryId: string | null = null;
  for (const [key, id] of Object.entries(lotteryMap)) {
    if (lower.includes(key)) { lotteryId = id; break; }
  }

  if (lower.includes("probabil") || lower.includes("chance") || lower.includes("previs") || lower.includes("prever")) {
    return "🧠 **IA local (estatística, sem chave)**\n\nSendo direto: nenhum padrão aumenta a chance de um sorteio — os sorteios são independentes e toda combinação tem a mesma probabilidade. O que a estatística faz é descrever o histórico (frequência, atraso, quentes/frias) e montar jogos bem construídos, que reduzem a divisão de prêmio ao evitar combinações populares. Jogar mais jogos aumenta a chance proporcionalmente.\n\nPeça por exemplo: \"analisar lotofácil\", \"mapa de calor mega-sena\" ou \"gerar 3 jogos quina\".";
  }

  if (!lotteryId) {
    return "🧠 **IA local (estatística, sem chave)** — funcionando com os dados reais dos sorteios, sem precisar de API.\n\nPosso te ajudar com:\n- \"Analisar lotofácil\" — frequências e atrasos\n- \"Mapa de calor mega-sena\" — quentes, mornos e frios\n- \"Gerar 3 jogos quina\" — jogos pelo motor estatístico\n- Perguntas sobre probabilidade e construção de jogos\n\nPara conversa livre com IA externa (ChatGPT, Gemini etc.), configure sua chave em Provedores — é opcional e não muda as chances de nenhum sorteio.";
  }

  const lottery = LOTTERIES.find(l => l.id === lotteryId);
  if (!lottery) return "🧠 IA local: modalidade não reconhecida. Tente Mega-Sena, Lotofácil, Quina, Lotomania, Dupla Sena, Timemania, Dia de Sorte ou Super Sete.";
  const draws = await fetchHistoricalDraws(lotteryId, 30).catch(() => [] as number[][]);
  const freqs = computeFrequencies(lottery.totalNumbers, draws, lottery.startNumber ?? 1);
  const byFreq = [...freqs].sort((a, b) => b.frequency - a.frequency);
  const byDelay = [...freqs].sort((a, b) => b.delay - a.delay);
  const fmt = (f: (typeof freqs)[number]) => `${String(f.number).padStart(2, "0")} (${f.frequency}x)`;
  const fmtDelay = (f: (typeof freqs)[number]) => `${String(f.number).padStart(2, "0")} (${f.delay} sorteios)`;

  return `🧠 **IA local — ${lottery.displayName}** (${draws.length} sorteios analisados)\n\n` +
    `🔥 Mais frequentes: ${byFreq.slice(0, 10).map(fmt).join(", ")}\n` +
    `❄️ Menos frequentes: ${byFreq.slice(-10).reverse().map(fmt).join(", ")}\n` +
    `⏳ Maiores atrasos: ${byDelay.slice(0, 5).map(fmtDelay).join(", ")}\n\n` +
    `Isso descreve o histórico — não prevê o próximo sorteio nem aumenta a chance de nenhuma dezena. ` +
    `Quer jogos montados pelo motor? Peça "gerar 3 jogos ${lottery.displayName.toLowerCase()}".`;
}

