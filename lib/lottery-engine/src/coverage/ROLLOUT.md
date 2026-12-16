# Relatório de rollout — Motor de Cobertura

Data de preparação: 16/12/2026
Branch: `feat/unified-coverage-phase0`

## Estado de produção

- `ENABLE_COVERAGE_ENGINE=false` no `render.yaml`.
- `COVERAGE_ENGINE_MODALITIES=` vazio.
- `COVERAGE_ENGINE_FALLBACK=true`.
- Nenhuma modalidade foi ativada em produção por esta implementação.
- Nenhum deploy de produção foi executado por esta branch.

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
| Lotofácil | SA + Greedy inicial | OFF | Não medidas |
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

Os valores 71,7%→78,0% (Lotofácil), 10,84%≈10,86% (Lotomania) e 5,8%→69,7% (cobertura do grupo Mega-Sena) são referências do relatório fornecido, não medições de produção deste branch. O teste Monte Carlo de 200 mil sorteios está opt-in e não foi executado no CI comum.

**Conclusão:** a implementação do módulo não equivale à validação de todas as modalidades em produção. Não afirmar que as melhorias estão operacionais em produção até cumprir a sequência de sete dias por modalidade.
