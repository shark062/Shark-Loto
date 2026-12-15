import test from "node:test";
import assert from "node:assert/strict";
import { adaptAcheConcursosQuina, adaptHerokuLatest, adaptRioDePremiosSuperSete, adaptUolQuina } from "../../artifacts/api-server/src/lib/lotteryData";

const page = `
<html><body>
<h1>Resultado da Quina de hoje, concurso 7186 (14/12/2026): 22, 23, 39, 41, 72.</h1>
<p>Ninguém acertou a faixa principal: o prêmio acumulou.</p>
<section>
  <h2>Próximo concurso</h2>
  <p>Próximo concurso 7187 terça-feira, 15/12, às 21h</p>
  <p>Prêmio estimado R$ 16,3 milhões</p>
</section>
<p>Conteúdo adicional da página para simular o HTML completo e evitar aceitar respostas truncadas.</p>
${"conteúdo informativo ".repeat(100)}
</body></html>`;

test("adapta o resultado atual da Quina e preserva concurso, dezenas e próximo prêmio", () => {
  const result = adaptAcheConcursosQuina(page);
  assert.ok(result);
  assert.equal(result.numero, 7186);
  assert.deepEqual(result.dezenas, ["22", "23", "39", "41", "72"]);
  assert.equal(result.dataApuracao, "14/12/2026");
  assert.equal(result.acumulado, true);
  assert.equal(result.numeroConcursoProximo, 7187);
  assert.equal(result.dataProximoConcurso, "15/12/2026");
  assert.equal(result.valorEstimadoProximoConcurso, 16_300_000);
});

test("rejeita resultado da Quina com dezenas repetidas ou fora do intervalo", () => {
  const repeated = page.replace("22, 23, 39, 41, 72", "22, 23, 39, 41, 41");
  const outOfRange = page.replace("22, 23, 39, 41, 72", "22, 23, 39, 41, 81");
  assert.equal(adaptAcheConcursosQuina(repeated), null);
  assert.equal(adaptAcheConcursosQuina(outOfRange), null);
});

const uolPage = `
<html><head><title>Quina acumula, e prêmio sobe para R$ 16,3 milhões; confira dezenas</title></head><body>
<p>A Caixa realizou hoje o sorteio do concurso 7186 da Quina.</p>
<p>Os números sorteados foram 22-23-39-41-72.</p>
<p>O prêmio é de R$ 15.086.711,57.</p>
<p>Texto adicional de contexto para simular a matéria completa.</p>
${"informação complementar ".repeat(100)}
</body></html>`;

test("adapta o fallback UOL apenas para o concurso esperado da Quina", () => {
  const expectedDate = new Date(Date.UTC(2026, 11, 14));
  const result = adaptUolQuina(uolPage, expectedDate, 7186);
  assert.ok(result);
  assert.equal(result.numero, 7186);
  assert.deepEqual(result.dezenas, ["22", "23", "39", "41", "72"]);
  assert.equal(result.dataApuracao, "14/12/2026");
  assert.equal(result.valorEstimadoProximoConcurso, 16_300_000);
  assert.equal(result.numeroConcursoProximo, 7187);
  assert.equal(result.dataProximoConcurso, "15/12/2026");
  assert.equal(adaptUolQuina(uolPage, expectedDate, 7187), null);
});

test("adapta o endpoint Heroku /latest sem confundir objeto com histórico", () => {
  const result = adaptHerokuLatest({
    concurso: 7186,
    data: "14/12/2026",
    dezenas: ["22", "23", "39", "41", "72"],
    acumulou: true,
    proximoConcurso: 7187,
    dataProximoConcurso: "15/12/2026",
    valorEstimadoProximoConcurso: 16_300_000,
  });
  assert.ok(result);
  assert.equal(result.numero, 7186);
  assert.deepEqual(result.dezenas, ["22", "23", "39", "41", "72"]);
  assert.equal(result.dataApuracao, "14/12/2026");
  assert.equal(result.numeroConcursoProximo, 7187);
  assert.equal(result.dataProximoConcurso, "15/12/2026");
  assert.equal(result.valorEstimadoProximoConcurso, 16_300_000);
});

const superSetePage = `
<html><body>
<h1>Resultado da Super Sete</h1>
<p>Super Sete Concurso 934 · 14/12/2026 Acumulou!</p>
<p>0 3 8 0 0 8 4</p>
<p>Próximo concurso: Concurso 935, previsto para quarta-feira, 16 de dezembro de 2026, com prêmio estimado em R$ 1,4 milhões.</p>
${"conteúdo adicional de resultados oficiais " .repeat(100)}
</body></html>`;

test("adapta o espelho secundário do Super Sete mantendo sete colunas e concurso", () => {
  const result = adaptRioDePremiosSuperSete(superSetePage);
  assert.ok(result);
  assert.equal(result.numero, 934);
  assert.deepEqual(result.dezenas, ["0", "3", "8", "0", "0", "8", "4"]);
  assert.equal(result.dataApuracao, "14/12/2026");
  assert.equal(result.acumulado, true);
  assert.equal(result.numeroConcursoProximo, 935);
  assert.equal(result.valorEstimadoProximoConcurso, 1_400_000);
});

test("rejeita espelho do Super Sete sem sete colunas válidas", () => {
  const invalid = superSetePage.replace("0 3 8 0 0 8 4", "0 3 8 0 0 8");
  assert.equal(adaptRioDePremiosSuperSete(invalid), null);
});
