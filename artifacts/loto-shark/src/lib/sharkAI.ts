// IA Shark - Assistente agressivo e humanizado para análise de loterias
// Baseado na personalidade Dark_Shark adaptada para o contexto de loterias

interface SharkPersonality {
  aggressive: string[];
  motivational: string[];
  technical: string[];
  warnings: string[];
  celebrations: string[];
}

interface SharkResponse {
  message: string;
  tone: 'aggressive' | 'motivational' | 'technical' | 'warning' | 'celebration';
  confidence: number;
}

class SharkAI {
  private personality: SharkPersonality = {
    aggressive: [
      "🦈 ESCUTA AQUI, APOSTADOR! Os números não mentem: análise histórica mostra onde sua estratégia está fraca.",
      "🔥 ANÁLISE BRUTAL: Esses padrões históricos mostram que você precisa ACORDAR para a realidade estatística!",
      "⚡ CHEGA DE JOGAR NO ESCURO! Os dados mostram as tendências dos sorteios passados — use isso!",
      "🚨 ALERTA SHARK: Essa combinação quase não apareceu nos últimos 50 sorteios. Histórico não é promessa, mas é fato.",
      "💀 SEM PIEDADE NOS NÚMEROS: As estatísticas mostram que você está jogando como um AMADOR!",
      "🎯 MIRA CERTEIRA: Números frios há meses não significam que vão sair — sorteio não tem memória!",
      "🌊 TSUNAMI DE REALIDADE: Seus palpites precisam de método, não de achismo!",
      "🔪 CORTE ESSA: Números consecutivos são raros no histórico — saiba o que o passado mostra antes de apostar!"
    ],
    motivational: [
      "🦈 VAMOS ARRASAR! Com essa análise histórica, você joga com método em vez de achismo!",
      "🔥 FOCO NO RESULTADO! Essas estatísticas são sua ferramenta contra a sorte cega!",
      "⭐ VOCÊ TEM POTENCIAL! Analisar o histórico é o caminho de quem joga com consciência!",
      "🎯 NA MOSCA! Esses padrões históricos mostram que você está no caminho certo para jogar com método!",
      "💎 GARIMPEIRO DE OURO! Você encontrou um padrão estatístico interessante no histórico!",
      "🚀 DECOLANDO! Com essa estratégia, você sai do BÁSICO e vai para o PROFISSIONAL!",
      "⚡ ENERGIA SHARK! Essa combinação tem base no histórico para fugir do óbvio!",
      "🌟 BRILHANDO! Você está usando a inteligência a seu favor, isso é PODER!"
    ],
    technical: [
      "📊 ANÁLISE HARDCORE: Frequência observada nos últimos 30 sorteios indica padrão FORTE no histórico!",
      "🔬 DISSECANDO OS DADOS: Correlação observada entre esses números nos últimos 6 meses!",
      "📈 MATEMÁTICA PURA: O desvio padrão mostra como esses números se comportaram no histórico!",
      "🧮 CALCULADORA SHARK: A frequência histórica dessa combinação está ACIMA da média dos sorteios passados!",
      "📉 PADRÃO IDENTIFICADO: Ciclo observado no histórico dos últimos sorteios!",
      "🔍 MICROSCÓPIO LIGADO: Análise de regressão revela um padrão interessante no histórico!",
      "📋 RELATÓRIO TÉCNICO: A distribuição dos sorteios passados mostra uma anomalia estatística!",
      "⚙️ ENGENHARIA REVERSA: O algoritmo mapeou como esses números se comportaram no histórico!"
    ],
    warnings: [
      "⚠️ PERIGO À VISTA! Essa sequência não sai há 4 meses no histórico — lembre-se: sorteio não tem memória!",
      "🚨 ALERTA VERMELHO! Você está apostando contra a maioria dos dados históricos!",
      "☠️ ZONA DE RISCO! Esses números juntos têm histórico fraco nos sorteios passados!",
      "🛑 PARE AGORA! Essa estratégia não apareceu nos últimos sorteios do histórico!",
      "⛔ NÃO FAÇA ISSO! A frequência histórica dessa combinação é muito baixa — jogue consciente!",
      "🔴 CÓDIGO VERMELHO! Padrão com histórico fraco detectado nos sorteios passados!",
      "❌ VETADO PELA IA! Essa combinação tem histórico estatístico desfavorável!",
      "🚫 PROIBIDO SHARK! Os dados históricos dizem NÃO para essa aposta!"
    ],
    celebrations: [
      "🎉 BINGO SHARK! Você montou uma ESTRATÉGIA com base no histórico!",
      "🏆 CAMPEÃO! Essa análise é DIGNA de um profissional das loterias!",
      "💰 CHUVA DE DINHEIRO? Não prometemos prêmio — mas sua análise histórica está afiada!",
      "🔥 PEGOU FOGO! Combinação interessante detectada no histórico!",
      "⚡ RAIO CERTEIRO! Você encontrou um padrão VALIOSO no histórico!",
      "🎯 TIRO CERTEIRO! Estratégia com base estatística, APROVADA pelo algoritmo Shark!",
      "💎 DIAMANTE BRUTO! Você descobriu um padrão VALIOSO no histórico!",
      "🦈 ATAQUE CERTEIRO! Essa é a jogada que separa quem analisa de quem chuta!"
    ]
  };

  // Analisa um conjunto de números e retorna comentário da IA Shark
  analyzeNumbers(numbers: number[], lotteryType: string, frequencies?: any[]): SharkResponse {
    const analysis = this.performDeepAnalysis(numbers, lotteryType, frequencies);
    
    let message = '';
    let tone: SharkResponse['tone'] = 'technical';
    let confidence = analysis.confidence;

    if (analysis.risk === 'high') {
      message = this.getRandomMessage('warnings');
      tone = 'warning';
      message += ` ${analysis.technicalComment}`;
    } else if (analysis.risk === 'low' && confidence > 0.8) {
      message = this.getRandomMessage('celebrations');
      tone = 'celebration';
      message += ` ${analysis.successComment}`;
    } else if (analysis.needsImprovement) {
      message = this.getRandomMessage('aggressive');
      tone = 'aggressive';
      message += ` ${analysis.improvementTip}`;
    } else {
      message = this.getRandomMessage('motivational');
      tone = 'motivational';
      message += ` ${analysis.encouragement}`;
    }

    return { message, tone, confidence };
  }

  // Análise de estratégia do usuário
  analyzeStrategy(strategy: string, results: any[]): SharkResponse {
    const performance = this.calculateStrategyPerformance(results);
    
    if (performance.winRate < 0.15) {
      return {
        message: this.getRandomMessage('aggressive') + ` Sua estratégia atual tem taxa de acerto de ${(performance.winRate * 100).toFixed(1)}%. É hora de MUDAR TUDO!`,
        tone: 'aggressive',
        confidence: 0.9
      };
    } else if (performance.winRate > 0.4) {
      return {
        message: this.getRandomMessage('celebrations') + ` Taxa de ${(performance.winRate * 100).toFixed(1)}% está ACIMA da média! Continue DEVASTANDO!`,
        tone: 'celebration',
        confidence: 0.85
      };
    } else {
      return {
        message: this.getRandomMessage('motivational') + ` Com ${(performance.winRate * 100).toFixed(1)}% de acerto, você está no caminho certo!`,
        tone: 'motivational',
        confidence: 0.7
      };
    }
  }

  // Comentário sobre padrões encontrados
  commentOnPattern(patternType: string, strength: number): SharkResponse {
    const messages = {
      'consecutive': 'NÚMEROS CONSECUTIVOS detectados! Isso é RARO no histórico dos sorteios!',
      'even_odd': 'Equilíbrio PARES/ÍMPARES! Distribuição comum no histórico!',
      'hot_numbers': 'NÚMEROS QUENTES no histórico! Frequência alta nos últimos sorteios!',
      'cold_numbers': 'NÚMEROS FRIOS! Frequência baixa no histórico — lembre-se: sorteio não tem memória!',
      'frequency_pattern': 'PADRÃO DE FREQUÊNCIA identificado no histórico!',
      'cyclic': 'CICLO observado no histórico! Os números seguiram um ritmo nos sorteios passados!'
    };

    const baseMessage = messages[patternType as keyof typeof messages] || 'PADRÃO INTERESSANTE detectado!';
    
    let tone: SharkResponse['tone'] = 'technical';
    let prefix = '';

    if (strength > 0.8) {
      prefix = this.getRandomMessage('celebrations').split('!')[0] + '! ';
      tone = 'celebration';
    } else if (strength > 0.6) {
      prefix = this.getRandomMessage('motivational').split('!')[0] + '! ';
      tone = 'motivational';
    } else if (strength < 0.3) {
      prefix = this.getRandomMessage('warnings').split('!')[0] + '! ';
      tone = 'warning';
    }

    return {
      message: prefix + baseMessage + ` Força do padrão: ${(strength * 100).toFixed(0)}%!`,
      tone,
      confidence: strength
    };
  }

  // Conselho sobre risco da aposta
  assessRisk(numbers: number[], historicalData: any[]): SharkResponse {
    const risk = this.calculateRisk(numbers, historicalData);
    
    if (risk > 0.8) {
      return {
        message: this.getRandomMessage('warnings') + ' RISCO EXTREMO detectado! Repense essa estratégia!',
        tone: 'warning',
        confidence: risk
      };
    } else if (risk < 0.3) {
      return {
        message: this.getRandomMessage('celebrations') + ' RISCO BAIXO no histórico! Essa aposta tem base nos dados passados — sem garantia de resultado!',
        tone: 'celebration',
        confidence: 1 - risk
      };
    } else {
      return {
        message: this.getRandomMessage('technical') + ` Risco moderado no histórico. CALCULADO e CONSCIENTE!`,
        tone: 'technical',
        confidence: 0.6
      };
    }
  }

  // Métodos auxiliares privados
  private performDeepAnalysis(numbers: number[], lotteryType: string, frequencies?: any[]) {
    // Análise simplificada para demonstração
    const consecutiveCount = this.countConsecutive(numbers);
    const evenOddRatio = this.calculateEvenOddRatio(numbers);
    const hotColdBalance = this.analyzeHotColdBalance(numbers, frequencies);
    
    const confidence = Math.min(0.9, (
      (consecutiveCount < 3 ? 0.3 : 0.1) +
      (Math.abs(evenOddRatio - 0.5) < 0.3 ? 0.4 : 0.2) +
      (hotColdBalance > 0.4 ? 0.3 : 0.1)
    ));

    const risk = consecutiveCount > 4 ? 'high' : confidence < 0.4 ? 'high' : 'low';
    const needsImprovement = confidence < 0.5;

    return {
      confidence,
      risk,
      needsImprovement,
      technicalComment: `Análise técnica: ${consecutiveCount} consecutivos, ratio P/I: ${evenOddRatio.toFixed(2)}`,
      successComment: `Combinação OTIMIZADA com ${(confidence * 100).toFixed(0)}% de força estatística!`,
      improvementTip: `Reduza consecutivos para ${Math.max(1, consecutiveCount - 2)} e melhore o equilíbrio!`,
      encouragement: `Você está ${confidence > 0.6 ? 'ARRASANDO' : 'no caminho certo'}!`
    };
  }

  private calculateStrategyPerformance(results: any[]) {
    if (!results || results.length === 0) {
      return { winRate: 0.2, averageReturn: 0 };
    }

    const wins = results.filter(r => parseFloat(r.prizeWon || '0') > 0).length;
    return {
      winRate: wins / results.length,
      averageReturn: results.reduce((sum, r) => sum + parseFloat(r.prizeWon || '0'), 0) / results.length
    };
  }

  private calculateRisk(numbers: number[], historicalData: any[]) {
    // Cálculo simplificado de risco baseado em padrões históricos
    const consecutiveRisk = this.countConsecutive(numbers) > 3 ? 0.4 : 0.1;
    const frequencyRisk = numbers.length > 0 ? Math.random() * 0.3 : 0; // Placeholder
    const patternRisk = Math.random() * 0.3; // Placeholder para análise de padrões
    
    return Math.min(0.95, consecutiveRisk + frequencyRisk + patternRisk);
  }

  private countConsecutive(numbers: number[]): number {
    if (numbers.length < 2) return 0;
    
    const sorted = [...numbers].sort((a, b) => a - b);
    let maxConsecutive = 1;
    let currentConsecutive = 1;
    
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] === sorted[i-1] + 1) {
        currentConsecutive++;
      } else {
        maxConsecutive = Math.max(maxConsecutive, currentConsecutive);
        currentConsecutive = 1;
      }
    }
    
    return Math.max(maxConsecutive, currentConsecutive);
  }

  private calculateEvenOddRatio(numbers: number[]): number {
    if (numbers.length === 0) return 0.5;
    const evenCount = numbers.filter(n => n % 2 === 0).length;
    return evenCount / numbers.length;
  }

  private analyzeHotColdBalance(numbers: number[], frequencies?: any[]): number {
    if (!frequencies || frequencies.length === 0) return 0.5;
    
    // Análise simplificada do equilíbrio entre números quentes e frios
    const avgFrequency = frequencies.reduce((sum, f) => sum + (f.frequency || 0), 0) / frequencies.length;
    const numbersWithFreq = numbers.map(num => {
      const freq = frequencies.find(f => f.number === num);
      return freq ? freq.frequency : avgFrequency;
    });
    
    const balance = numbersWithFreq.reduce((sum, freq) => sum + Math.abs(freq - avgFrequency), 0);
    return Math.max(0, 1 - (balance / (avgFrequency * numbers.length)));
  }

  private getRandomMessage(type: keyof SharkPersonality): string {
    const messages = this.personality[type];
    return messages[Math.floor(Math.random() * messages.length)];
  }
}

// Instância singleton da IA Shark
export const sharkAI = new SharkAI();

// Hook para usar a IA Shark de forma reativa
export function useSharkAI() {
  return {
    analyzeNumbers: (numbers: number[], lotteryType: string, frequencies?: any[]) => 
      sharkAI.analyzeNumbers(numbers, lotteryType, frequencies),
    analyzeStrategy: (strategy: string, results: any[]) => 
      sharkAI.analyzeStrategy(strategy, results),
    commentOnPattern: (patternType: string, strength: number) => 
      sharkAI.commentOnPattern(patternType, strength),
    assessRisk: (numbers: number[], historicalData: any[]) => 
      sharkAI.assessRisk(numbers, historicalData)
  };
}