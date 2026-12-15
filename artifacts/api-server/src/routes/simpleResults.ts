/**
 * Simple lottery result endpoints
 * GET /api/megasena, /api/lotofacil, /api/quina, /api/lotomania, /api/todas
 *
 * Returns a lightweight format compatible with the original loto-shark-api spec.
 */

import { Router } from "express";
import { fetchLatestDraw } from "../lib/lotteryData";
import { logger } from "../lib/logger";

const router = Router();

interface SimpleResult {
  loteria: string;
  concurso: string;
  data: string;
  dezenas: string[];
  dezenasOrdemSorteio: string[];
  /** Segunda matriz da +Milionária, quando a modalidade for essa. */
  trevosSorteados?: string[];
  atualizado_em: string;
  fonte: string;
  // (4.2) true quando o dado veio de fallback estático (jun/2026) ou cache
  // expirado — o frontend deve avisar que o resultado pode estar desatualizado.
  stale: boolean;
}

interface CachedEntry {
  data: SimpleResult;
  fetchedAt: number;
}

const simpleCache: Record<string, CachedEntry> = {};
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

async function buscarResultadoSimples(tipo: string): Promise<SimpleResult & { cache: boolean }> {
  const cached = simpleCache[tipo];
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL) {
    return { ...cached.data, cache: true };
  }

  const raw = await fetchLatestDraw(tipo);
  if (!raw) throw new Error(`Dados indisponíveis para ${tipo}`);

  const dezenas: string[] = raw.dezenas ?? raw.listaDezenas ?? [];
  const ordemSorteio: string[] = raw.dezenasOrdemSorteio ?? [...dezenas];

  const result: SimpleResult = {
    loteria: tipo,
    concurso: String(raw.numero ?? raw.contestNumber ?? "Último"),
    data: raw.dataApuracao ?? new Date().toLocaleDateString("pt-BR"),
    dezenas,
    dezenasOrdemSorteio: ordemSorteio,
    ...(tipo === "maismilionaria" ? { trevosSorteados: raw.trevosSorteados ?? [] } : {}),
    atualizado_em: new Date().toISOString(),
    fonte: raw.source ?? "api_caixa",
    stale: raw.stale ?? false,
  };

  simpleCache[tipo] = { data: result, fetchedAt: Date.now() };
  return { ...result, cache: false };
}

// GET /api/megasena
router.get("/megasena", async (req, res) => {
  try {
    res.json(await buscarResultadoSimples("megasena"));
  } catch (err: unknown) {
    logger.error({ err }, "simpleResults: falha ao buscar Mega-Sena");
    res.status(500).json({ erro: "Não foi possível obter dados da Mega-Sena" });
  }
});

// GET /api/maismilionaria — dezenas e matriz separada de trevos
router.get("/maismilionaria", async (req, res) => {
  try {
    res.json(await buscarResultadoSimples("maismilionaria"));
  } catch (err: unknown) {
    logger.error({ err }, "simpleResults: falha ao buscar +Milionária");
    res.status(500).json({ erro: "Não foi possível obter dados da +Milionária" });
  }
});

// GET /api/lotofacil
router.get("/lotofacil", async (req, res) => {
  try {
    res.json(await buscarResultadoSimples("lotofacil"));
  } catch (err: unknown) {
    logger.error({ err }, "simpleResults: falha ao buscar Lotofácil");
    res.status(500).json({ erro: "Não foi possível obter dados da Lotofácil" });
  }
});

// GET /api/quina
router.get("/quina", async (req, res) => {
  try {
    res.json(await buscarResultadoSimples("quina"));
  } catch (err: unknown) {
    logger.error({ err }, "simpleResults: falha ao buscar Quina");
    res.status(500).json({ erro: "Não foi possível obter dados da Quina" });
  }
});

// GET /api/lotomania
router.get("/lotomania", async (req, res) => {
  try {
    res.json(await buscarResultadoSimples("lotomania"));
  } catch (err: unknown) {
    logger.error({ err }, "simpleResults: falha ao buscar Lotomania");
    res.status(500).json({ erro: "Não foi possível obter dados da Lotomania" });
  }
});

// GET /api/todas — all four lotteries in parallel, partial failures degrade to null
router.get("/todas", async (req, res) => {
  const [megasena, lotofacil, quina, lotomania] = await Promise.all([
    buscarResultadoSimples("megasena").catch((): null => null),
    buscarResultadoSimples("lotofacil").catch((): null => null),
    buscarResultadoSimples("quina").catch((): null => null),
    buscarResultadoSimples("lotomania").catch((): null => null),
  ]);
  res.json({ megasena, lotofacil, quina, lotomania, atualizado_em: new Date().toISOString() });
});

export default router;
