# ADR 0001 — Monorepo with Yarn 4 workspaces + Turborepo

Status: accepted · Date: 2026-12-29

## Context
One repo holds an Expo app, a pure-TS domain library, a UI kit and Netlify functions. They share types and must be linted/tested together quickly in CI. Metro (Expo's bundler) does not support Yarn Plug'n'Play.

## Decision
- **Yarn 4.19.0** pinned via `packageManager` (Corepack). `.yarnrc.yml`: `nodeLinker: node-modules`, `enableTelemetry: false`. Install only with `yarn` (never npm/pnpm).
- Workspaces: `apps/*`, `packages/*`, `netlify/*` (already in root `package.json`).
- **Turborepo 2.11.18** runs `lint`, `typecheck`, `test`, `export:web` per workspace with local caching (`.turbo/cache`), persisted in CI via `actions/cache`.
- Libraries (`@playlister/core`, `@playlister/ui`) publish **TypeScript source** through `exports`; consumers transpile. No library build step.
- Node **24 LTS** everywhere (`.nvmrc` = `24`); Node 24 still bundles Corepack and is a supported AWS Lambda runtime (Netlify functions).
- Workspace protocol for internal deps: `"@playlister/core": "workspace:*"`.

## Consequences
- + Single `yarn install`, single lockfile, atomic cross-package changes, cache hits skip untouched packages.
- + No `dist/` for libraries ⇒ no "forgot to rebuild" bugs, faster CI.
- − Libraries can only use syntax both Metro (Babel) and esbuild understand (plain TS; no `const enum`, no decorators, no `namespace`). Enforced with `isolatedModules` + `verbatimModuleSyntax`.
- − Hoisted `node_modules` can hide undeclared deps; Biome's `noUndeclaredDependencies` rule is enabled to catch them.
