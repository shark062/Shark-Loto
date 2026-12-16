# Motor unificado de cobertura

O módulo é uma camada de otimização combinatória e não um previsor de sorteios. Ele opera sobre um grupo explícito de dezenas e mede cobertura condicional dentro desse grupo. `unionCoverage` significa a fração dos sorteios possíveis que está contida na união de todas as dezenas dos bilhetes; não significa acertos mínimos por bilhete. `coveredSubsets/totalSubsets` seguem essa mesma definição quando a enumeração é exata. O score de otimização por faixa de acertos é medido separadamente e nunca vira garantia sem prova exaustiva.

## Arquitetura

- `types.ts`: contratos de entrada, carteira, métricas e prova.
- `facade.ts`: feature flags, roteamento e fallback legado.
- `directives.ts`: diretrizes por modalidade e justificativa (`rationale`).
- `registry.ts`: valida estratégia permitida e despacha a implementação.
- `strategies/greedy.ts`: seleção gulosa de jogos por cobertura marginal.
- `strategies/simulatedAnnealing.ts`: refinamento SA limitado por iterações e timeout.
- `strategies/wheeling.ts`: integração com o fechamento existente.
- `strategies/cartesianProduct.ts`: modelo posicional próprio do Super Sete.
- `guarantee/verifier.ts`: verificação exaustiva até 100.000 sorteios; acima disso, amostra nunca é marcada como prova verificada.

## Feature flags

`ENABLE_COVERAGE_ENGINE=false` mantém o motor legado.
`COVERAGE_ENGINE_MODALITIES=` lista IDs separados por vírgula.
`COVERAGE_ENGINE_FALLBACK=true` faz fallback ao legado em erro.
O módulo só pode ser ativado depois de testes e monitoramento por modalidade.

## Diretrizes por modalidade

| ID | Estratégia | Grupo | Garantia-alvo | Observação |
|---|---:|---:|---:|---|
| lotofacil | SA | 18 | 13 | Relatório mediu P(≥11) 71,7%→78,0%; não é previsão. |
| lotomania | wheeling | 50 | 15 | Sem ganho material em faixas ≥15 com 10 jogos. |
| megasena | greedy | 12 | 4 | Cobertura do grupo reportada 5,8%→69,7%; sem ganho na sena. |
| quina | greedy | 10 | 3 | C(80,5) é grande; cobertura é condicionada ao grupo. |
| duplasena | greedy | 12 | 4 | Dois sorteios; matriz adicional ainda não modelada. |
| timemania | greedy | 10 | 3 | Volante fixo de 10 dezenas. |
| diadesorte | greedy | 12 | 4 | Grupo limitado ao universo 1–31. |
| supersete | cartesian | 10 | 1 | Sete colunas, dígitos repetíveis; não usar Greedy/SA. |
| maismilionaria | greedy | 12 | 3 | Nesta versão, trevos não entram na prova conjunta. |
| super6 | greedy | 20 | 4 | Modalidade alternativa; grupo limitado. |
| super5 | greedy | 20 | 3 | Modalidade alternativa; grupo limitado. |
| lotinha | SA | 18 | 13 | Estrutura semelhante à Lotofácil; exige validação própria. |
| chispaloto | greedy | 12 | 3 | Universo 1–28, jogo 6, sorteio 5. |

Loteca não tem regra de geração cadastrada no motor e permanece no caminho legado/fora do registry. Lotogol não está cadastrado no repositório.

## Resultados medidos e limites

**Lotofácil — medição desta implementação:** 150.334 sucessos em 200.000 sorteios independentes, seed fixa `20261216`, carteira SA de 10 jogos no universo completo: **75,167%** com pelo menos um jogo em 11+ acertos. O baseline informado pela auditoria é 71,7%; o alvo de 78,0% do PoC não foi reproduzido nesta execução. Evidência: GitHub Actions run `49792184370`, artefato `lotofacil-coverage-monte-carlo`. A medição é experimental, não previsão nem garantia.

- Lotofácil: a métrica de cobertura do grupo não equivale a P(algum jogo ≥11); são objetivos distintos. O teste exaustivo para 18 dezenas e seis jogos verifica a garantia condicional de 13 acertos. A prova só é emitida após enumeração exaustiva.
- Lotomania: teste de fechamento confirma a garantia condicional dentro do grupo selecionado de 50 dezenas; isso não implica ganho material em faixas ≥15 no universo completo.
- Mega-Sena: teste exaustivo confirma que a partição do grupo de 12 dezenas cobre pelo menos um acerto em qualquer sorteio dentro do grupo; o teste de carteira mede `unionCoverage` separadamente.
- Super Sete: a média de melhor acerto de aproximadamente 2,22 decorre da distribuição exata de ocupação das sete colunas no design transversal.
- Lotomania: não prometer ganho em faixas ≥15 com dez jogos.
- Mega-Sena: cobertura de grupo não aumenta probabilidade de sena.
- Super Sete: a prova é construtiva por índice de coluna; não é uma seleção de subconjuntos.
- +Milionária e Dupla Sena: segunda matriz/segundo sorteio ainda precisam ser incorporados à avaliação conjunta.

## Ranqueamento legado e indicadores

A seleção de jogos não usa frequência, atraso, quente/frio, moldura, posição, paridade, soma histórica, coocorrência, momentum, periodicidade, centralidade, decaimento ou confiança de IA como pontuação de qualidade. Shark Master, Advanced e Ensemble usam propostas uniformes; os scores finais mantêm apenas a penalidade de popularidade. O motor compartilhado gera pools uniformes e aplica penalidade de popularidade; o motor estatístico conserva suas dimensões históricas apenas como diagnóstico. A seleção final continua usando diversidade, limite de sobreposição e uso balanceado. O frontend informa que indicadores históricos são descritivos e não preditivos.

## Proteções

- Timeout e máximo de iterações limitam SA.
- Métricas exatas recusam espaços com mais de 100.000 subconjuntos, em vez de reportar silenciosamente uma enumeração truncada.
- SA usa o universo completo para otimizar a métrica de 11+ acertos quando não é fornecido grupo/garantia; o grupo recomendado de 18 é aplicado em pedidos condicionais explícitos.
- Orçamento é aplicado antes de adicionar cada bilhete.
- Provas amostradas retornam `verified: false`.
- Nenhuma garantia deve ser apresentada quando `guaranteeProof.verified !== true`.
- Custo por bilhete deve vir do chamador; zero nas diretrizes significa preço não configurado, não gratuidade.

## O que não fazer

Não usar frequência histórica, atraso, quente/frio, moldura, tendência posicional, coocorrência, color-coding, FWH/T/zetas ou poda por soma como preditores ou critérios de ranqueamento. Esses indicadores podem permanecer em painéis descritivos. Não afirmar que o motor prevê o sorteio ou aumenta a chance matemática de uma combinação individual.
