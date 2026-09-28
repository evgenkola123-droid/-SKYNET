# SKYNET

Русскоязычный мобильный-first прототип единой AI-платформы с мок-чатом, агентами, моделями, файлами, памятью, инструментами и настройками.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm --filter @workspace/skynet run dev` — run the SKYNET frontend
- `pnpm --filter @workspace/skynet run typecheck` — check the SKYNET frontend
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/skynet/src/App.tsx` — routing and screen map
- `artifacts/skynet/src/components/skynet-shell.tsx` — desktop sidebar, mobile navigation, shared header
- `artifacts/skynet/src/pages/skynet-pages.tsx` — Chat, Agents, Models, Files, Memory, Tools, Settings screens
- `artifacts/skynet/src/data/skynet.ts` — mock domain data and types
- `artifacts/skynet/src/services/mock-ai.ts` — future-facing AI provider interface and mock implementation
- `artifacts/skynet/src/index.css` — dark graphite theme, responsive layout, typography, and motion

## Architecture decisions

- The first release is frontend-only and deliberately uses mock AI responses; no provider keys, billing, or real external APIs are requested.
- Wouter routes keep each SKYNET surface addressable while a shared shell owns navigation and responsive behavior.
- The mock AI service exposes `getModels`, `sendMessage`, and `streamMessage` so real providers can be added behind the same boundary later.
- Desktop uses a fixed left navigation rail; compact screens switch to a bottom navigation bar optimized for iPhone.

## Product

SKYNET gives a user one focused workspace for chatting with a mock AI, launching specialist agents, reviewing model providers, managing contextual files and memory, exploring tools, and adjusting system preferences. All user-facing product copy is in Russian.

## User preferences

- Keep the product interface in Russian.
- Do not add real AI integrations, API-key prompts, billing, or payment functionality to the first prototype.

## Gotchas

- The SKYNET artifact workflow provides `PORT` and `BASE_PATH`; use the managed workflow rather than starting Vite from the workspace root.
- The API server and mockup sandbox are separate existing artifacts and are not required by the frontend-only prototype.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
