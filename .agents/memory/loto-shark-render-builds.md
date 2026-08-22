---
name: Loto-Shark Render builds
description: Decisões duráveis para compilar o monorepo pnpm no Render
---

O blueprint do Render deve instalar dependências na raiz com `pnpm install --frozen-lockfile` e então executar o build com filtro do workspace. Não usar `npm install` dentro de `artifacts/*`, pois os manifests usam dependências `workspace:*`.

**Why:** O npm não resolve os protocolos `workspace:*` deste monorepo, e `corepack enable` não pode criar links no `/nix/store` do ambiente Nix.

**How to apply:** Ao alterar o `render.yaml`, mantenha os comandos baseados no `pnpm` já declarado em `package.json` e deixe segredos de banco/IA como variáveis configuradas no serviço, nunca no repositório.