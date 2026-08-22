# Loto-Shark Workspace

## Regras Obrigatórias do Projeto

> **Estas regras devem ser seguidas antes de qualquer alteração, sem exceção.**

### Antes de alterar qualquer coisa

1. Identificar o arquivo, componente ou rota **realmente usada** pela aplicação — não assumir.
2. Não criar arquivos novos sem confirmar que serão importados e usados em algum lugar.
3. Não alterar layout, telas, navegação, cores ou estrutura visual sem instrução explícita do usuário.
4. Não alterar lógica de negócio, rotas, banco ou engine fora do escopo pedido.
5. Responder **sempre em português**.

### Após alterar código

- Verificar se o componente está conectado ao fluxo principal (importado e renderizado).
- Confirmar se a mudança aparece na tela em execução (screenshot ou teste de API).
- Sempre informar:
  - **Arquivos modificados**
  - **O que foi alterado**
  - **Como validar a alteração**

### Ao modificar interface

- Não alterar apenas CSS sem verificar se existe outro CSS sobrescrevendo.
- Verificar responsividade após mudanças visuais.
- Garantir consistência entre Preview do Replit e navegador.

### Ao modificar lógica

- Testar o fluxo completo — não considerar concluído só porque o código compilou.
- Validar via chamada real à API ou navegação na tela.

### Se uma alteração não aparecer

Investigar nesta ordem antes de concluir que não funcionou:
1. Cache do Vite ou do navegador
2. Import incorreto ou faltando
3. Componente duplicado (ex: pasta `src/src/`)
4. Rota diferente da esperada

---



## Overview

pnpm workspace monorepo usando TypeScript. O projeto principal é o **Loto-Shark** — uma plataforma de análise de loterias brasileiras com IA integrada.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **Frontend**: React + Vite + TailwindCSS (artifacts/loto-shark)
- **API framework**: Express 5 (artifacts/api-server)
- **Database**: PostgreSQL + Drizzle ORM (lib/db)
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **UI**: shadcn/ui + framer-motion (design futurista/cyberpunk)

## Artifacts

- **loto-shark** (`artifacts/loto-shark`) — Frontend React + Vite na raiz `/`
- **api-server** (`artifacts/api-server`) — Backend Express em `/api`

## Database

A tabela `user_games` foi criada no PostgreSQL para persistir todos os jogos gerados. Os jogos são salvos automaticamente ao serem gerados — não se perdem ao reiniciar o servidor.

## Schema da tabela user_games

- `id` — serial primary key
- `lottery_id` — tipo de loteria (ex: megasena, lotofacil)
- `selected_numbers` — array de números sorteados (jsonb)
- `strategy` — estratégia usada
- `confidence`, `reasoning`, `data_source` — metadados da geração
- `shark_score`, `shark_origem`, `shark_contexto` — dados do Motor Shark
- `matches`, `prize_won` — resultado da conferência
- `status` — pending | won | lost
- `hits` — número de acertos
- `created_at` — data de criação

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally
- `pnpm --filter @workspace/loto-shark run dev` — run frontend locally

## Database — Neon PostgreSQL

O projeto usa **Neon** como banco de dados principal. A URL é lida via `NEON_DATABASE_URL` (secret do Replit). O `DATABASE_URL` é usado como fallback.

### Tabela ai_providers

Armazena as chaves de API dos provedores de IA de forma persistente no banco:

- `id` — UUID text primary key
- `type` — tipo de provider (openai, anthropic, groq, etc.)
- `name` — nome exibido
- `api_key` — chave de API completa (armazenada no banco Neon, nunca exposta ao cliente)
- `model`, `base_url`, `enabled`, `priority` — configuração
- `success_rate`, `total_calls`, `success_calls`, `avg_latency_ms` — métricas de uso
- `last_used`, `last_error`, `created_at`, `updated_at`

Na inicialização, o servidor carrega os providers do banco. Se o banco estiver vazio, semeia a partir das variáveis de ambiente (`ANTHROPIC_API_KEY`, `GROQ_API_KEY`, etc.) e persiste no banco. Após o primeiro boot, as env vars não são mais necessárias.

## Shark Engine v2

Motor de geração de jogos em `artifacts/api-server/src/core/sharkEngine.ts`:
- Classifica números como quentes (frequência recente, últimos 10 sorteios) e frios (atraso acumulado)
- 6 estratégias: impulso, compensacao, variacao_pura, peso, rep_alta, rep_baixa
- Desdobramento interno automático
- Sistema de pontuação com bônus de variação

## Workflows Configurados

- **API Server** — porta 8080, console. Comando: `PORT=8080 bash scripts/start-api.sh` (faz build + start automaticamente)
- **Start application** — porta 5000, webview. Comando: `PORT=5000 pnpm --filter @workspace/loto-shark run dev`
- O Vite proxy redireciona `/api` → `http://localhost:8080` automaticamente.

## Deploy no Render

- O blueprint está em `render.yaml` e mantém frontend estático e API como serviços separados.
- Os builds usam `pnpm install --frozen-lockfile` na raiz do workspace; não usar `npm install` nas subpastas.
- No serviço da API, configure os valores reais de `NEON_DATABASE_URL` e `SESSION_SECRET`; as chaves opcionais de IA podem ser adicionadas para habilitar o ensemble.
- O healthcheck da API é `GET /api/health`.

## Correções Realizadas

- **Workflows configurados**: App agora inicia automaticamente com API na porta 8080 e frontend na 5000.
- **Script de rebuild**: `scripts/start-api.sh` faz build do TypeScript antes de iniciar — garante que mudanças no código sejam aplicadas.
- **Persistência de jogos**: O backend usa PostgreSQL. Os jogos gerados são salvos automaticamente no banco.
- **Persistência de providers de IA**: Chaves de API salvas no Neon — não precisam ser reconfiguradas após restart.
- **Polling excessivo**: O hook `useNextDrawInfo` foi ajustado para 30s de intervalo de refetch. O countdown é calculado no frontend.
- **Bug duplicate key**: Corrigida entrada duplicada "lotofacil" em `routes/chat.ts`.
- **PIX/Doação**: Página `/sobre` com chave PIX copia-e-cola integrada e QR Code via api.qrserver.com.
