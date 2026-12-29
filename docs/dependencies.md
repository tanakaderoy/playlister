# Dependencies

Versions resolved with `npm view` on 2026-12-29. Pin **exact** versions (no `^`) for tooling; for Expo SDK packages use the `~` ranges Expo itself pins (from `expo@58.1.5` `bundledNativeModules.json`) and let `npx expo install --check` keep them aligned. Expo SDK 59 is in beta (`expo-template-default@sdk-59`); stay on **SDK 58** (`latest`).

## Runtime toolchain
| Tool | Version | Where | Why |
|---|---|---|---|
| Node.js | 24 (LTS) via `.nvmrc` | everywhere | Expo SDK 58 supports `^22.13 \|\| ^24.3 \|\| >=26`; Node 24 still bundles Corepack; Netlify/Lambda `nodejs24.x`. |
| Yarn | 4.19.0 (`packageManager`, already set) | root | Workspaces, `nodeLinker: node-modules`. |
| JDK | Temurin 17 | CI (Android) | AGP 8/9 + RN 0.88 Gradle builds. Switch to 21 only if the generated Gradle wrapper demands it. |

## Root (`package.json` devDependencies)
| Package | Version | Why |
|---|---|---|
| `turbo` | 2.11.18 | Task orchestration + caching. |
| `@biomejs/biome` | 2.6.12 | Lint + format (one Rust binary). |
| `lefthook` | 2.3.3 | Git hooks (pre-commit Biome on staged files). |
| `typescript` | 6.0.3 | Single TS version for all workspaces (Expo SDK 58 template pins `~6.0.3`; TS 7.1.2 is latest but deferred, ADR 0007). |
| `netlify-cli` | 27.33.0 | `netlify dev` locally; `netlify deploy` in CI (node ≥ 22.13). |

## `packages/core` (`@playlister/core`)
| Package | Version | Type | Why |
|---|---|---|---|
| — | — | dependencies | **None.** Pure TS. |
| `vitest` | 5.1.2 | dev | Tests (node ≥ 22.12). |
| `vite` | 8.4.6 | dev | Required peer of Vitest 5 (`^6 \|\| ^7 \|\| ^8`). |
| `@vitest/coverage-v8` | 5.1.2 | dev | Coverage for core logic. |

## `packages/ui` (`@playlister/ui`)
| Package | Version | Type | Why |
|---|---|---|---|
| `react` | 19.3.0 | peer + dev | Components. |
| `react-native` | 0.88.2 | peer + dev | Primitives (`View`, `Text`, `Pressable`). |
| `@types/react` | 19.3.4 | dev | Types (template range `~19.3.0`). |
| `vitest`, `vite` | 5.1.2, 8.4.6 | dev | Token/util tests only (no component rendering in v1). |

Visual decisions (fonts, icons, animation libs) are owned by `docs/design/`; any extra package the designer needs is added to this table by the ticket that introduces it.

## `apps/app` (`@playlister/app`)
| Package | Version | Why |
|---|---|---|
| `expo` | ~58.1.5 | SDK. |
| `react` / `react-dom` | 19.3.0 / 19.3.0 | Expo SDK 58 pins. |
| `react-native` | 0.88.2 | Expo SDK 58 pin. |
| `react-native-web` | ~0.21.4 | Expo SDK 58 pin (0.22.0 exists on npm; do **not** take it). |
| `expo-router` | ~58.1.2 | File-based routing, web + native. |
| `@expo/metro-runtime` | ~58.0.19 | expo-router peer for web. |
| `react-native-screens` | ~4.31.0 | expo-router peer. |
| `react-native-safe-area-context` | ~5.11.1 | expo-router peer (web insets now via CSS `env()`). |
| `expo-linking` | ~58.0.18 | Deep links (`playlister://`). |
| `expo-constants` | ~58.0.16 | expo-router peer, app config at runtime. |
| `expo-status-bar` | ~58.0.6 | Status bar styling. |
| `expo-system-ui` | ~58.0.7 | Root background color (dark mode). |
| `expo-auth-session` | ~58.0.21 | OAuth PKCE (Spotify, Google). |
| `expo-crypto` | ~58.0.9 | PKCE hashing (used by auth-session) + random ids. |
| `expo-web-browser` | ~58.1.0 | Auth sessions on Android (`openAuthSessionAsync`). |
| `expo-secure-store` | ~58.0.4 | Tokens + YT cookie on Android. |
| `@react-native-async-storage/async-storage` | 2.2.0 | Jobs, links, match cache (web: localStorage). Exact pin per Expo (3.x exists; do not take it). |
| `expo-keep-awake` | ~58.0.4 | Keep screen on during a sync. |
| `expo-clipboard` | ~58.0.4 | Paste cookie / share links. |
| `expo-build-properties` | ~58.0.12 | Android build tweaks (`reactNativeArchitectures`, minify flag). |
| `zustand` | 5.1.1 | Small app state store (active job, connections). |
| `@playlister/core`, `@playlister/ui` | workspace:* | Internal. |
| dev: `@types/react` | ~19.3.0 (resolves 19.3.4) | Types. |
| dev: `babel-preset-expo` | ~58.0.32 | Only if a custom `babel.config.js` is needed (default works without). |

Not used (deliberately): `react-native-reanimated`, `react-native-gesture-handler`, `react-native-worklets`, `@expo/ui`, `expo-symbols` (optional peers of expo-router 58; add only if the design requires them), EAS packages, `expo-updates`.

## `netlify/functions` (`@playlister/functions`)
| Package | Version | Type | Why |
|---|---|---|---|
| `youtubei.js` | 18.3.0 | dep | InnerTube client (ESM, Node-compatible, pure JS). |
| `zod` | 4.6.7 | dep | Input validation. |
| `@playlister/core` | workspace:* | dep | Wire types, mappers, error codes. |
| `@netlify/functions` | 7.1.1 | dev | `Config`/`Context` types (node ≥ 22.12). |
| `@types/node` | 24.19.5 | dev | Match Node 24 runtime. |
| `vitest`, `vite` | 5.1.2, 8.4.6 | dev | Handler tests. |

## GitHub Actions (major tags, latest releases on 2026-12-29)
| Action | Version |
|---|---|
| `actions/checkout` | v7 (7.0.1) |
| `actions/setup-node` | v7 (7.2.0) |
| `actions/cache` | v6 (6.1.0) |
| `actions/setup-java` | v6 (6.3.0) |
| `gradle/actions/setup-gradle` | v6 (6.5.0) |
| `android-actions/setup-android` | v4 (4.0.4) — only if the runner's preinstalled SDK lacks the required platform |

Pin actions to major tags; Dependabot (`github-actions` ecosystem) bumps them weekly.
