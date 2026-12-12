import { Router } from "express";
import { callWithFallback } from "../lib/aiEnsemble";
import { countActiveProvidersForUser } from "../lib/aiProviders";
import { getOptionalUserId } from "../lib/auth";
import { LOTTERIES, fetchHistoricalDraws, computeFrequencies, generateSmartNumbers } from "../lib/lotteryData";
import { parseBody, chatMessageSchema } from "../lib/validation";

const router = Router();

const SYSTEM_PROMPT = `Você é o Shark Assistant, especialista em análise estatística de loterias brasileiras da plataforma LotoShark.

Você tem acesso a dados reais da Caixa Econômica Federal e utiliza múltiplas IAs em paralelo para maximizar a precisão.

METODOLOGIA DE ANÁLISE (sempre que gerar números ou analisar):
1. FREQUÊNCIA: priorize números com maior frequência histórica (quentes)
2. ATRASO (delay): atraso é só estatística histórica — quantos sorteios um número ficou sem sair. Sorteios são independentes: um número atrasado NÃO tem maior probabilidade de sair no próximo sorteio. Nunca prometa isso; descreva o atraso apenas como dado histórico.
3. PARIDADE: equilibre pares e ímpares conforme a média histórica da loteria
4. SOMA: mantenha a soma próxima da média histórica dos sorteios
5. DISTRIBUIÇÃO: distribua os números pelas faixas do total disponível (não concentre numa faixa)
6. CONSECUTIVOS: evite sequências longas (máx. 2-3 números seguidos)

Loterias suportadas: Mega-Sena, Lotofácil, Quina, Lotomania, Dupla Sena, Timemania, Dia de Sorte, Super Sete.

Responda SEMPRE em português. Seja direto e baseado em dados reais.
Use emojis moderadamente. IMPORTANTE: loterias são jogos de azar — nunca garanta ganhos.`;

const LEK_PROMPT = `Você é o Lek do Black, versão agressiva do assistente de loterias.
Fala na linguagem da quebrada, com gírias e energia. Mas ainda dá conselhos reais e úteis.
Exemplos: "mano", "brabo", "na moral", "pode crer", "tá ligado", "bora", "mito".
Responda em português com gírias. Seja energético mas informativo.`;

function detectPersona(message: string): "normal" | "lek_do_black" {
  const triggers = ["mano", "mlk", "véi", "cara", "brother", "bro", "irmão", "parceiro", "brabo", "na moral", "tá ligado", "kkkk", "rsrs", "vlw", "obg mano"];
  const lower = message.toLowerCase();
  return triggers.some(t => lower.includes(t)) ? "lek_do_black" : "normal";
}

// Respostas estruturadas dos comandos de loteria (6.5: sem `any`).
export type LotteryCommandResponse =
  | { type: "games"; lottery: string; lotteryId: string; games: number[][]; strategy: string; drawsUsed: number }
  | { type: "heatmap"; lottery: string; lotteryId: string; maxNumbers: number; frequencies: import("../lib/lotteryData").NumberFrequency[]; stats: { hot: number; warm: number; cold: number }; totalDraws: number }
  | { type: "analysis"; lottery: string; lotteryId: string; mostFrequent: import("../lib/lotteryData").NumberFrequency[]; leastFrequent: import("../lib/lotteryData").NumberFrequency[]; sequences: never[]; totalAnalyzed: number };

async function handleLotteryCommand(message: string): Promise<{ handled: boolean; response?: LotteryCommandResponse }> {
  const lower = message.toLowerCase();

  // Detect lottery game in message
  const lotteryMap: Record<string, string> = {
    "mega": "megasena", "mega-sena": "megasena", "megasena": "megasena",
    "lotofácil": "lotofacil", "lotofacil": "lotofacil",
    "quina": "quina",
    "lotomania": "lotomania",
    "dupla sena": "duplasena", "dupla": "duplasena",
    "timemania": "timemania",
    "dia de sorte": "diadesorte", "sorte": "diadesorte",
    "super sete": "supersete", "super7": "supersete",
  };

  let detectedLotteryId: string | null = null;
  for (const [key, id] of Object.entries(lotteryMap)) {
    if (lower.includes(key)) { detectedLotteryId = id; break; }
  }

  // Generate games command
  const genMatch = lower.match(/(\d+)?\s*jog[oa]s?\s*(?:para|p\/|de)?\s*/);
  const wantsGen = lower.includes("ger") || lower.includes("jogo") || lower.includes("número") || lower.includes("suggest");

  if (wantsGen && detectedLotteryId) {
    const lottery = LOTTERIES.find(l => l.id === detectedLotteryId);
    if (!lottery) return { handled: false };
    const count = genMatch ? Math.min(parseInt(genMatch[1]) || 1, 5) : 1;
    const draws = await fetchHistoricalDraws(detectedLotteryId, 20).catch(() => [] as number[][]);
    const freqs = computeFrequencies(lottery.totalNumbers, draws, lottery.startNumber ?? 1);
    const games = Array.from({ length: count }, () =>
      generateSmartNumbers(freqs, lottery.minNumbers, "mixed", lottery.totalNumbers)
    );
    return {
      handled: true,
      response: {
        type: "games",
        lottery: lottery.displayName,
        lotteryId: detectedLotteryId,
        games,
        strategy: "Misturado (quentes + frios + estatístico)",
        drawsUsed: draws.length,
      },
    };
  }

  // Heatmap command
  if ((lower.includes("mapa") || lower.includes("calor") || lower.includes("heat") || lower.includes("frequência") || lower.includes("frequencia")) && detectedLotteryId) {
    const lottery = LOTTERIES.find(l => l.id === detectedLotteryId);
    if (!lottery) return { handled: false };
    const draws = await fetchHistoricalDraws(detectedLotteryId, 20).catch(() => [] as number[][]);
    const frequencies = computeFrequencies(lottery.totalNumbers, draws, lottery.startNumber ?? 1);
    return {
      handled: true,
      response: {
        type: "heatmap",
        lottery: lottery.displayName,
        lotteryId: detectedLotteryId,
        maxNumbers: lottery.totalNumbers,
        frequencies,
        stats: {
          hot: frequencies.filter(f => f.temperature === "hot").length,
          warm: frequencies.filter(f => f.temperature === "warm").length,
          cold: frequencies.filter(f => f.temperature === "cold").length,
        },
        totalDraws: draws.length,
      },
    };
  }

  // Analysis command
  if ((lower.includes("analise") || lower.includes("análise") || lower.includes("analisa") || lower.includes("ver")) && detectedLotteryId) {
    const lottery = LOTTERIES.find(l => l.id === detectedLotteryId);
    if (!lottery) return { handled: false };
    const draws = await fetchHistoricalDraws(detectedLotteryId, 20).catch(() => [] as number[][]);
    const frequencies = computeFrequencies(lottery.totalNumbers, draws, lottery.startNumber ?? 1);
    const sorted = [...frequencies].sort((a, b) => b.frequency - a.frequency);
    return {
      handled: true,
      response: {
        type: "analysis",
        lottery: lottery.displayName,
        lotteryId: detectedLotteryId,
        mostFrequent: sorted.slice(0, 10),
        leastFrequent: [...sorted].reverse().slice(0, 10),
        sequences: [],
        totalAnalyzed: draws.length,
      },
    };
  }

  return { handled: false };
}

// POST /api/chat
router.post("/", async (req, res) => {
  const body = parseBody(chatMessageSchema, req, res);
  if (!body) return;
  const { message } = body;

  const persona = detectPersona(message);
  const systemPrompt = persona === "lek_do_black" ? LEK_PROMPT : SYSTEM_PROMPT;

  try {
    // Try to handle as a structured command first
    const cmdResult = await handleLotteryCommand(message);
    if (cmdResult.handled && cmdResult.response) {
      const cmdType = cmdResult.response.type;
      let replyText = "";
      if (cmdType === "games") {
        replyText = `🎲 **Jogos gerados para ${cmdResult.response.lottery}** (${cmdResult.response.drawsUsed} sorteios analisados):\n\n` +
          cmdResult.response.games.map((g: number[], i: number) => `**Jogo ${i + 1}:** ${g.join(" - ")}`).join("\n") +
          `\n\n*Estratégia: ${cmdResult.response.strategy}*\n⚠️ Loterias são jogos de azar. Jogue com responsabilidade.`;
      } else if (cmdType === "heatmap") {
        replyText = `🔥 **Mapa de Calor - ${cmdResult.response.lottery}**\n\nAnalisados: ${cmdResult.response.totalDraws} sorteios\n- 🔴 Quentes: ${cmdResult.response.stats.hot} números\n- 🟡 Mornos: ${cmdResult.response.stats.warm} números\n- 🔵 Frios: ${cmdResult.response.stats.cold} números`;
      } else {
        replyText = `📊 **Análise - ${cmdResult.response.lottery}**\n\nSorteios analisados: ${cmdResult.response.totalAnalyzed}`;
      }

      res.json({
        reply: replyText,
        visualizations: [cmdResult.response],
        suggestions: getSuggestions(cmdResult.response.lotteryId),
        persona,
        provider: "sistema",
      }); return;
    }

    // Conversa livre com IA gasta chave (do usuário ou de env): só com
    // login. Visitante mantém os comandos estruturados acima (gerar jogos,
    // mapa, análise — sem custo de IA), então a experiência pública segue
    // funcionando sem consumir crédito do servidor (auditoria 2026-12-12).
    const userId = getOptionalUserId(req);
    if (userId == null) {
      res.json({
        reply: "Para conversar com a IA, faça login na sua conta. Sem login você já pode pedir comandos como \"Gerar jogos mega-sena\", \"Mapa de calor lotofácil\" ou \"Analisar quina\".",
        visualizations: [],
        suggestions: ["Gerar jogos mega-sena", "Mapa de calor lotofácil", "Analisar quina"],
        persona: "normal",
        provider: "sistema",
      }); return;
    }
    if ((await countActiveProvidersForUser(userId)) === 0) {
      res.json({
        reply: "⚠️ Nenhuma IA disponível no momento. Configure suas chaves de API na página de Provedores.",
        visualizations: [],
        suggestions: ["Gerar jogos mega-sena", "Mapa de calor lotofácil", "Analisar quina"],
        persona: "normal",
        provider: "sistema",
      }); return;
    }

    const { text, provider } = await callWithFallback(message, systemPrompt, undefined, userId);

    // Extract suggestions from response
    const suggestions = getSuggestionsFromText(text);

    res.json({
      reply: text,
      visualizations: [],
      suggestions,
      persona,
      provider,
    });
  } catch {
    res.status(500).json({
      reply: "❌ Erro ao processar sua mensagem. Tente novamente em instantes.",
      visualizations: [],
      suggestions: ["Gerar jogos mega-sena", "Ver predições"],
      persona: "normal",
      provider: "erro",
    });
  }
});

function getSuggestions(lotteryId?: string): string[] {
  const base = [
    "Gerar 3 jogos para mega-sena",
    "Mostrar mapa de calor da lotofácil",
    "Ver predições do ensemble",
    "Analisar quina",
  ];
  if (lotteryId) {
    const lottery = LOTTERIES.find(l => l.id === lotteryId);
    if (lottery) {
      return [
        `Gerar mais jogos para ${lottery.displayName}`,
        `Mapa de calor da ${lottery.displayName}`,
        "Gerar jogos para mega-sena",
        "Ver análise completa",
      ];
    }
  }
  return base;
}

function getSuggestionsFromText(text: string): string[] {
  const defaults = [
    "Gerar jogos para mega-sena",
    "Mapa de calor da lotofácil",
    "Análise da quina",
    "Ver predições",
  ];
  return defaults;
}

export default router;
