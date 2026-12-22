import test from "node:test";
import assert from "node:assert/strict";
import { extractInfo } from "../../artifacts/api-server/src/lib/alternativeLotteryData.ts";

test("Super 6 cotação continua disponível quando a fonte omite o próximo concurso", () => {
  const rows = [
    [14, "8.000"], [15, "6.000"], [16, "4.000"], [17, "2.500"],
    [18, "1.500"], [19, "1.000"], [20, "750"], [25, "170"],
    [30, "52"], [35, "19"], [40, "10"], [50, "2"],
  ].map(([numbers, prize]) => `<p>${numbers} dezenas | R$${prize}</p>`).join("");

  const html = `
    <h1>Cotação da Super 6</h1>
    <p>Prêmio máximo por modalidade e cliente: R$ 75.000</p>
    <p>APOSTAS A PARTIR DE R$ 1,00</p>
    <p>Escolha de 14 a 50 números (de 01 até 60)</p>
    ${rows}
  `;

  const info = extractInfo(html, "super6");
  assert.equal(info.contestNumber, "");
  assert.equal(info.drawDate, null);
  assert.equal(info.stale, true);
  assert.equal(info.quotes.length, 12);
  assert.equal(info.quotes[0].markedNumbers, 14);
  assert.equal(info.quotes[0].prizeForBaseBet, 8000);
  assert.equal(info.quotes.at(-1)?.markedNumbers, 50);
});
