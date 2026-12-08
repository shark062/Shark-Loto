# @workspace/lottery-engine — motor estatístico de loterias (Fase 4)

TypeScript puro, 100% offline, sem dependência de rede, banco ou modelo.
O mesmo código roda no servidor (Node) e no navegador.

## O que faz

- **Regras das modalidades** (`rules.ts`) — fonte única de verdade:
  universo, tamanho do jogo, dezenas sorteadas por concurso, grade do
  volante, dias de sorteio, acertos mínimos. `lotteryData.ts` (servidor) e o
  frontend importam daqui; não duplique as regras.
- **Motor** (`engine.ts`) — `analyzeDraws(rule, draws)` calcula, a partir de
  uma lista de sorteios: frequência (contagem, desvio vs esperado, z-score),
  atraso, quentes/frias, paridade, soma (mín/máx/média/mediana/p10/p90),
  linhas/colunas/diagonais/zonas da grade, pares que somam N (generalizado:
  26 na Lotofácil, 99 na Lotomania), primos, repetição do concurso anterior,
  consecutivos, amplitude, duplas e trios mais frequentes, janela recente
  (últimos 10 vs anteriores), esqueleto posicional, 3 jogos sugeridos
  (lógicas diferentes, validados) e o mapa de calor (desvio normalizado +
  janela recente ponderada + atraso).
- **Aprendizado** (`learning.ts`) — re-pesa a mistura das 3 lógicas a partir
  dos acertos conferidos vs o esperado (hipergeométrico). Ajuste lento, com
  travas. Nunca afirma aumentar a chance de acerto futuro.

## Honestidade

Nenhum texto do motor afirma prever sorteios. Os jogos são construídos a
partir de padrões históricos; cada combinação tem a mesma probabilidade de
ser sorteada e cada sorteio é independente.

## Validação contra dados reais

```
esbuild scripts/validate-real-data.ts --bundle --platform=node \
  --format=esm --outfile=/tmp/validate-engine.mjs && node /tmp/validate-engine.mjs
```

Confere os valores conhecidos nos últimos 30 sorteios reais de Lotofácil
(concursos 3817–3846) e Lotomania (2978–3007), em
`/home/hatch/workspace/lotofacil/lotofacil-all.json` e
`/home/hatch/workspace/lotomania/lotomania-all.json`, mais smoke tests das
outras modalidades e casos-limite (0 e 1 sorteio).
