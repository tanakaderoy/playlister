# Playlister — agent guide

Copy/sync playlists between Spotify, YouTube Music and Apple Music. Web (Netlify) + Android APK (GitHub Releases).

## Stack
- Yarn 4 workspaces (`nodeLinker: node-modules`) + Turborepo. Never use npm/pnpm to install.
- `apps/app` Expo (expo-router, react-native-web) · `packages/core` pure TS domain logic · `packages/ui` design system · `netlify/functions` serverless TS.
- TypeScript `strict` everywhere. Biome for lint + format. Vitest for tests.

## Source of truth
- Architecture: `docs/architecture.md`, decisions in `docs/adr/`, provider details in `docs/providers/`.
- Design: `docs/design/`. Roadmap: `docs/roadmap.md`. Work items: GitHub issues.

## Workflow
- One GitHub issue → one branch `feat/<issue#>-<slug>` (or `fix/`, `chore/`, `docs/`) → one PR whose body contains `Closes #<issue#>`.
- Gitmoji + Conventional Commits: `<gitmoji> <type>(<scope>): <subject>`, e.g. `✨ feat(core): add ISRC matching`, `🐛 fix(app): …`, `💚 ci: …`, `📝 docs: …`, `♻️ refactor: …`, `✅ test: …`, `🔧 chore: …`, `⬆️ chore(deps): …`, `🎨 style: …`, `⚡️ perf: …`. Use the unicode emoji, not `:shortcode:`. PR titles follow the same format.
- Before opening a PR: `yarn turbo run lint typecheck test` must pass.
- Follow the issue's numbered steps exactly; if a step is wrong or ambiguous, note it in the PR description instead of improvising large changes.
- Never commit secrets, tokens, cookies or keystores. Config goes in `.env.example` with placeholder values.

## Conventions
- `packages/core` has no React / React Native / network-library imports; providers receive an injected `fetch`.
- UI uses tokens from `packages/ui`; no hard-coded colors or spacing in `apps/app`.
- Keep functions under Netlify's 10s limit: batch work client-side.
