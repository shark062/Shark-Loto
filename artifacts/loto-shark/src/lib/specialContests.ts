/**
 * Concursos especiais anuais da Caixa (seção "Concursos especiais" da Home).
 *
 * São quatro especiais vigentes, cada um é a edição comemorativa de uma
 * modalidade base e o prêmio principal NÃO acumula:
 * - Dupla de Páscoa        → Dupla Sena, sábado anterior ao domingo de Páscoa
 * - Quina de São João      → Quina, último sábado de junho (perto de 24/06)
 * - Lotofácil da Independência → Lotofácil, setembro (meados do mês)
 * - Mega da Virada         → Mega-Sena, 31 de dezembro
 *
 * As datas são calculadas por regra anual típica (documentada em cada
 * função) e servem como previsão: a Caixa confirma a data oficial de cada
 * edição perto do sorteio, e pode ajustar (ex.: a Mega da Virada 2026 foi
 * marcada para 01/01/2027). Na Home o especial só aparece na temporada dele
 * (janela de 45 dias antes até o dia seguinte) e, quando a fonte de
 * resultados em tempo real confirma o especial como próximo concurso, o
 * card usa prêmio/data/número reais dela; sem confirmação, prêmio é
 * "a definir" — nunca inventamos valor.
 */

export interface SpecialContest {
  id: string;
  name: string;
  /** Modalidade base no gerador existente (modelo antigo). */
  lotteryId: string;
  baseName: string;
  emoji: string;
  /** Cor de destaque (hex), no padrão visual dos cards da Home. */
  color: string;
  /** Descrição curta da época/regra, exibida no card. */
  seasonLabel: string;
}

export const SPECIAL_CONTESTS: SpecialContest[] = [
  {
    id: "dupla-de-pascoa",
    name: "Dupla de Páscoa",
    lotteryId: "duplasena",
    baseName: "Dupla Sena",
    emoji: "🐰",
    color: "#fb923c",
    seasonLabel: "Sábado anterior à Páscoa",
  },
  {
    id: "quina-de-sao-joao",
    name: "Quina de São João",
    lotteryId: "quina",
    baseName: "Quina",
    emoji: "🔥",
    color: "#fbbf24",
    seasonLabel: "Final de junho",
  },
  {
    id: "lotofacil-da-independencia",
    name: "Lotofácil da Independência",
    lotteryId: "lotofacil",
    baseName: "Lotofácil",
    emoji: "🇧🇷",
    color: "#c084fc",
    seasonLabel: "Setembro",
  },
  {
    id: "mega-da-virada",
    name: "Mega da Virada",
    lotteryId: "megasena",
    baseName: "Mega-Sena",
    emoji: "🎆",
    color: "#34d399",
    seasonLabel: "31 de dezembro",
  },
];

/** Domingo de Páscoa pelo computus gregoriano (algoritmo de Meeus/Jones/Butcher). */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = março, 4 = abril
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

/**
 * Data prevista do sorteio da edição de `year` (ano da edição).
 * Regras típicas; a Caixa confirma a data oficial perto do sorteio.
 */
export function specialContestDate(id: string, year: number): Date {
  switch (id) {
    case "dupla-de-pascoa":
      // Sábado anterior ao domingo de Páscoa (ex.: 2026 → 04/04).
      return addDays(easterSunday(year), -1);
    case "quina-de-sao-joao": {
      // Último sábado de junho (perto do dia de São João, 24/06).
      const last = new Date(year, 5, 30);
      return addDays(last, -((last.getDay() + 1) % 7));
    }
    case "lotofacil-da-independencia":
      // Meados de setembro (a Caixa varia o dia exato a cada edição).
      return new Date(year, 8, 15);
    case "mega-da-virada":
      // 31/12; exceção conhecida: a edição 2026 foi marcada para 01/01/2027.
      return year === 2026 ? new Date(2027, 0, 1) : new Date(year, 11, 31);
    default:
      throw new Error(`Concurso especial desconhecido: ${id}`);
  }
}

/**
 * Janela de temporada na Home: o especial só aparece de 45 dias antes do
 * sorteio até o dia seguinte a ele. Fora da janela de todos os especiais,
 * a seção não existe na dashboard — nada de poluir o projeto o ano inteiro.
 * 45 dias cobre o período em que a Caixa abre as vendas do especial
 * (venda paralela/exclusiva) sem antecipar demais.
 */
export const SPECIAL_WINDOW_DAYS_BEFORE = 45;
export const SPECIAL_WINDOW_DAYS_AFTER = 1;

/**
 * Estimativa oficial documentada por edição, divulgada pela Caixa na
 * abertura das apostas do especial. É o valor principal do card
 * ("PRÊMIO ESTIMADO", igual ao app oficial) enquanto a fonte em tempo real
 * ainda não publica a estimativa do especial como próximo concurso; quando
 * ela publicar valor maior/diferente, o valor dela substitui este.
 * A reserva acumulada (valorAcumuladoConcursoEspecial) NUNCA é o valor
 * principal — é só informação secundária.
 */
export interface OfficialSpecialEdition {
  contestNumber: number;
  /** Estimativa oficial inicial divulgada pela Caixa (formatada). */
  estimatedPrize: string;
  /** Horário oficial do sorteio "HH:MM" (para a contagem regressiva). */
  drawTime?: string;
  /** Fonte/data da divulgação oficial, para auditoria. */
  source: string;
}

export const OFFICIAL_SPECIAL_EDITIONS: Record<string, OfficialSpecialEdition> = {
  // Mega da Virada 2026: concurso especial 3100, apostas desde 03/11/2026,
  // sorteio 01/01/2027 às 11h, estimativa inicial oficial de R$ 1 bilhão
  // (pode subir com a arrecadação) — divulgação da Caixa em 03/11/2026.
  "mega-da-virada:2026": {
    contestNumber: 3100,
    estimatedPrize: "R$ 1.000.000.000,00",
    drawTime: "11:00",
    source: "Caixa Econômica Federal, divulgação da abertura das apostas em 03/11/2026",
  },
};

export interface UpcomingSpecial {
  contest: SpecialContest;
  /** Ano da edição (ex.: Mega da Virada sorteada em 01/01/2027 é edição 2026). */
  editionYear: number;
  drawDate: Date;
  /** Dias corridos até o sorteio (0 = hoje, -1 = foi ontem). */
  daysUntil: number;
  /**
   * Prêmio estimado real vindo da fonte (dados da Caixa) quando ela confirma
   * o especial ativo; null = "a definir". Nunca inventamos valor.
   */
  prizeEstimate: string | null;
  /**
   * Origem do valor principal exibido: "estimate" = estimativa oficial do
   * especial (documentada por edição ou publicada pela fonte em tempo
   * real); null = "a definir". A reserva acumulada nunca é o valor
   * principal.
   */
  prizeKind: "estimate" | null;
  /**
   * Reserva acumulada para o especial (valorAcumuladoConcursoEspecial da
   * Caixa) — informação secundária pequena no card, nunca o prêmio.
   */
  reserveEstimate: string | null;
  /** Horário do sorteio "HH:MM" quando oficial conhecido (contagem). */
  drawTime: string | null;
  /** A fonte de resultados confirmou o especial como próximo concurso. */
  sourceConfirmed: boolean;
  /** Número do concurso especial segundo a fonte, quando confirmado. */
  contestNumber: number | null;
  /** É o especial mais próximo (destaque na Home). */
  isNext: boolean;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function daysBetween(from: Date, to: Date): number {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / 86_400_000);
}

/** Próxima edição de um especial a partir de `now` (inclusive hoje). */
export function nextSpecialContest(contest: SpecialContest, now: Date): UpcomingSpecial {
  const today = startOfDay(now);
  let editionYear = today.getFullYear();
  let drawDate = specialContestDate(contest.id, editionYear);
  // A edição do ano anterior pode cair no começo deste ano (Mega da Virada
  // 2026 em 01/01/2027): se ela ainda não passou, é a próxima.
  const prevDate = specialContestDate(contest.id, editionYear - 1);
  if (prevDate >= today && prevDate < drawDate) {
    editionYear -= 1;
    drawDate = prevDate;
  } else if (drawDate < today) {
    editionYear += 1;
    drawDate = specialContestDate(contest.id, editionYear);
  }
  return applyOfficialEdition({
    contest,
    editionYear,
    drawDate,
    daysUntil: daysBetween(today, drawDate),
    prizeEstimate: null,
    prizeKind: null,
    reserveEstimate: null,
    drawTime: null,
    sourceConfirmed: false,
    contestNumber: null,
    isNext: false,
  });
}

/** Aplica a estimativa oficial documentada da edição, quando existir. */
export function applyOfficialEdition(special: UpcomingSpecial): UpcomingSpecial {
  const official =
    OFFICIAL_SPECIAL_EDITIONS[`${special.contest.id}:${special.editionYear}`];
  if (!official) return special;
  return {
    ...special,
    prizeEstimate: official.estimatedPrize,
    prizeKind: "estimate",
    contestNumber: official.contestNumber,
    drawTime: official.drawTime ?? special.drawTime,
    sourceConfirmed: true,
  };
}

/**
 * Item da fonte de resultados em tempo real (GET /api/lotteries/latest-all,
 * dados da Caixa via superfacil/mirror). `estimatedPrize` é a estimativa do
 * PRÓXIMO concurso da modalidade; quando o especial vira o próximo concurso
 * (venda exclusiva), é a estimativa/data/número reais do especial.
 */
export interface SpecialSourceItem {
  lotteryId: string;
  estimatedPrize?: string;
  available?: boolean;
  stale?: boolean;
  nextContestNumber?: number | null;
  nextDrawDate?: string | null;
  /** Reserva acumulada p/ o especial anual (valorAcumuladoConcursoEspecial). */
  specialPrizeReserve?: string | null;
}

/**
 * Limiar de estimativa "fora do padrão" por especial: acima dele, a
 * estimativa do próximo concurso só pode ser a do especial (prêmios comuns
 * das modalidades ficam muito abaixo). Serve como confirmação secundária
 * quando a fonte não traz a data do próximo concurso.
 */
const SPECIAL_PRIZE_THRESHOLD: Record<string, number> = {
  "mega-da-virada": 200_000_000,
  "lotofacil-da-independencia": 50_000_000,
  "quina-de-sao-joao": 50_000_000,
  "dupla-de-pascoa": 20_000_000,
};

/** "R$ 1.000.000.000,00" → 1000000000. Sem número válido → 0. */
export function parseBRL(value: string | undefined): number {
  if (!value) return 0;
  const cleaned = value.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".");
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function parseBRDate(value: string | null | undefined): Date | null {
  if (!value || !/^\d{2}\/\d{2}\/\d{4}$/.test(value)) return null;
  const [day, month, year] = value.split("/").map(Number);
  const d = new Date(year, month - 1, day);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Confirma, pelos dados reais da fonte, se o especial é o próximo concurso
 * da modalidade: dado fresco (available e não stale) e (data do próximo
 * concurso igual à data prevista do especial OU estimativa fora do padrão).
 * Confirmado → prêmio/data/número vêm da fonte. Não confirmado → card só
 * pela regra anual, prêmio "a definir".
 */
export function confirmWithSource(
  special: UpcomingSpecial,
  sourceItems: SpecialSourceItem[] | undefined,
): UpcomingSpecial {
  const item = sourceItems?.find((i) => i.lotteryId === special.contest.lotteryId);
  if (!item || item.available === false || item.stale) return special;

  // Reserva acumulada: sempre secundária, nunca o valor principal.
  const reserveValue = parseBRL(item.specialPrizeReserve ?? undefined);
  const withReserve: UpcomingSpecial =
    reserveValue > 0
      ? { ...special, reserveEstimate: item.specialPrizeReserve as string }
      : special;

  const sourceNextDate = parseBRDate(item.nextDrawDate);
  const dateMatches =
    sourceNextDate !== null && daysBetween(special.drawDate, sourceNextDate) === 0;
  const prizeValue = parseBRL(item.estimatedPrize);
  const prizeOutOfPattern = prizeValue >= (SPECIAL_PRIZE_THRESHOLD[special.contest.id] ?? Infinity);
  if (dateMatches || prizeOutOfPattern) {
    // Especial já é o próximo concurso na fonte: estimativa/data/número
    // reais dela substituem a estimativa oficial documentada (a fonte em
    // tempo real é quem atualiza o valor com a arrecadação).
    return {
      ...withReserve,
      drawDate: sourceNextDate ?? special.drawDate,
      prizeEstimate: prizeValue > 0 ? (item.estimatedPrize as string) : special.prizeEstimate,
      prizeKind: prizeValue > 0 ? "estimate" : special.prizeKind,
      sourceConfirmed: true,
      contestNumber: item.nextContestNumber ?? special.contestNumber,
    };
  }

  // Especial ainda não é o próximo concurso na fonte: vale a estimativa
  // oficial documentada da edição (se houver) como valor principal, com a
  // reserva como secundária. Sem estimativa oficial nem da fonte, o prêmio
  // fica "a definir" — nunca mostramos a reserva como se fosse o prêmio.
  return withReserve;
}

/**
 * Especiais DENTRO da janela de temporada agora (45 dias antes até o dia
 * seguinte ao sorteio), ordenados do mais próximo ao mais distante e já
 * cruzados com a fonte em tempo real. Fora de qualquer janela, lista vazia
 * e a Home não mostra seção nenhuma.
 */
export function activeSpecialContests(
  now: Date = new Date(),
  sourceItems?: SpecialSourceItem[],
): UpcomingSpecial[] {
  const today = startOfDay(now);
  const active: UpcomingSpecial[] = [];

  for (const contest of SPECIAL_CONTESTS) {
    // Edições candidatas: a do ano anterior (pode cair em janeiro, ex. Virada
    // 2026 em 01/01/2027), a deste ano e a do próximo.
    for (const editionYear of [today.getFullYear() - 1, today.getFullYear(), today.getFullYear() + 1]) {
      const drawDate = specialContestDate(contest.id, editionYear);
      const daysUntil = daysBetween(today, drawDate);
      if (daysUntil <= SPECIAL_WINDOW_DAYS_BEFORE && daysUntil >= -SPECIAL_WINDOW_DAYS_AFTER) {
        active.push(
          confirmWithSource(
            applyOfficialEdition({
              contest,
              editionYear,
              drawDate,
              daysUntil,
              prizeEstimate: null,
              prizeKind: null,
              reserveEstimate: null,
              drawTime: null,
              sourceConfirmed: false,
              contestNumber: null,
              isNext: false,
            }),
            sourceItems,
          ),
        );
        break;
      }
    }
  }

  active.sort((a, b) => a.daysUntil - b.daysUntil);
  if (active.length > 0) active[0].isNext = true;
  return active;
}

/** Texto da contagem regressiva em dias. */
export function countdownLabel(daysUntil: number): string {
  if (daysUntil < 0) return "Foi ontem";
  if (daysUntil === 0) return "É hoje!";
  if (daysUntil === 1) return "Falta 1 dia";
  return `Faltam ${daysUntil} dias`;
}
