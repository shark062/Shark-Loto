---
name: PIX payload e CRC16
description: Como calcular o payload PIX correto ao mudar nome/dados
---

## Regra
Qualquer mudança no nome do beneficiário ou dados do PIX exige recálculo do CRC16-CCITT.

**Why:** O payload PIX EMV tem checksum nos últimos 4 chars. Payload inválido é rejeitado pelo app de banco.

**How to apply:** Use o código JavaScript:
```js
function crc16(str) {
  let crc = 0xFFFF;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
    }
  }
  return (crc & 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
}
// base = payload completo incluindo "6304" no final, sem os 4 chars do CRC
```

## Estado atual (Alex Sousa)
- Chave PIX: `alex_sousa_062@proton.me` (e-mail)
- Nome no payload: `N` / cidade `C` (placeholders do payload gerado pelo banco; o app do pagador mostra o nome real da conta) — txid `lotoshark`
- CRC16: `2C64` (payload trocado em 2026-12-08 a pedido do Alex)
- Arquivo: `artifacts/loto-shark/src/pages/Sobre.tsx`
- QR Code gerado localmente com a lib `qrcode` (2.13, Fase 3) — sem
  api.qrserver.com. Verificado em 2026-12-08: o QR gerado decodifica para
  o payload idêntico acima.
