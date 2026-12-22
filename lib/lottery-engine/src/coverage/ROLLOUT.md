# Relatório de rollout — Motor de Cobertura

Data de preparação: 16/12/2026
Branch integrada: `main`
Commit publicado: `42b8e4ac25565a85f1303799c8820ee9b9b41285`

## Estado de produção — piloto controlado Lotofácil

- Início do piloto: 22/12/2026.
- `ENABLE_COVERAGE_ENGINE=true`.
- `COVERAGE_ENGINE_MODALITIES=lotofacil` — nenhuma outra modalidade habilitada.
- `COVERAGE_ENGINE_FALLBACK=true` — em falha/saída inválida, retorna ao gerador legado.
- O piloto usa a carteira SA da Lotofácil, com limite interno de 4,5 s e até 20 jogos por requisição.
- A CI completa do commit `dec20164` foi aprovada antes da ativação.
- A ativação não constitui aprovação das demais modalidades nem garantia de prêmio.
- Observar por sete dias: fallback, 5xx, latência, quantidade/contrato de jogos e comportamento de geração; reverter as flags se houver regressão.

## Critérios para ativação

Cada modalidade permanece desativada até:
1. CI completo (typecheck, build, testes de unidade e caracterização).
2. Testes de garantia específicos com `guaranteeProof.verified === true`.
3. Validação de orçamento, latência e fallback.
4. Ativação isolada da modalidade e sete dias de observação sem regressão.
5. Relatório de métricas reais antes de incluir a próxima modalidade.

## Matriz atual

| Modalidade | Implementação no branch | Produção | Métricas pós-deploy |
|---|---|---|---|
| Lotofácil | SA + Greedy inicial | PILOTO ON (22/12/2026) | Pré-produção: 76,815% em 200.000 sorteios; métricas de produção ainda não disponíveis |
| Lotinha | SA + Greedy inicial | OFF | Não medidas |
| Lotomania | Wheeling | OFF | Não medidas |
| Mega-Sena | Greedy | OFF | Não medidas |
| Quina | Greedy | OFF | Não medidas |
| Dupla Sena | Greedy | OFF | Não medidas |
| Timemania | Greedy | OFF | Não medidas |
| Dia de Sorte | Greedy | OFF | Não medidas |
| Super Sete | Produto cartesiano | OFF | Não medidas |
| +Milionária | Greedy na matriz principal | OFF | Trevos ainda não incluídos na prova conjunta |
| Super 6 | Greedy | OFF | Não medidas |
| Super 5 | Greedy | OFF | Não medidas |
| Chispaloto | Greedy | OFF | Não medidas |
| Loteca | Fora do registry; fallback legado | OFF | Não aplicável |
| Lotogol | Não cadastrado no repositório | OFF | Não aplicável |

## Baselines da auditoria

Os valores 71,7%→78,0% (Lotofácil), 10,84%≈10,86% (Lotomania) e 5,8%→69,7% (cobertura do grupo Mega-Sena) são referências do relatório fornecido, não medições de produção. No CI de pré-produção da branch, a Lotofácil mediu 75,167% (153.630/200.000) para P(algum jogo ≥11), seed 20261216; superou o baseline de 71,7%, mas não atingiu o alvo de 78,0%. Evidência no workflow run 49792988909. Os demais resultados de garantia são condicionais aos grupos descritos nos testes; não equivalem a métricas de produção.

**Conclusão:** a implementação do módulo não equivale à validação de todas as modalidades em produção. Não afirmar que as melhorias estão operacionais em produção até cumprir a sequência de sete dias por modalidade.
