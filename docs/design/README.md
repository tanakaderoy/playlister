# Design

Playlister's visual direction is **Ink & Indigo**: calm, honest and quick. It uses neutral ink-grey surfaces, a single indigo primary, the system font with tabular numbers for every count, and Feather icons. Service colors appear only as small dots beside the service name. The identity is original and does not reuse any streaming service's logos or UI patterns.

| Doc | What it covers |
|---|---|
| [principles.md](principles.md) | Design principles, voice and tone, and sample microcopy (connecting, matching, syncing, quota paused, errors, done) |
| [design-system.md](design-system.md) | Ready-to-paste `packages/ui/src/tokens.ts`: light/dark colors, type scale, spacing, radii, elevation, motion, breakpoints, touch target, WCAG contrast table and icon mapping |
| [components.md](components.md) | Specs for every `packages/ui` component: props interfaces, variants, states, measurements, accessibility, and web vs native differences |
| [screens.md](screens.md) | Information architecture, expo-router navigation map, and ASCII wireframes for every screen with empty, loading and error states plus wide layouts |

## Visual mock

Interactive mock of the design system plus three key screens: Home (light), Matching review (light, clickable filters and accept/skip/undo) and Sync progress (dark, with a running / paused-for-quota toggle in Tweaks):

**https://claude.ai/artifact/GfNfkHR36myWLXZBKfXF6G**

The mock is illustrative. If it disagrees with the markdown docs, the docs are the source of truth.

## Rules for implementers

- Copy `tokens.ts` from design-system.md verbatim. Never hard-code a hex value or spacing number in `apps/app`.
- Build components exactly as specified in components.md. If a spec is ambiguous, note it in the PR instead of inventing new visuals.
- Copy comes from principles.md (sample microcopy) and screens.md (per-screen strings).
