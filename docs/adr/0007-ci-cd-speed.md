# ADR 0007 — CI/CD optimized for speed (and Netlify credits)

Status: accepted · Date: 2026-12-29

## Context
Public repo ⇒ unlimited free GitHub Actions minutes on 4-vCPU `ubuntu-latest`. Many small agent PRs ⇒ CI latency dominates developer time. Netlify's credit-based free plan (checked 2026-12-29): 300 credits/month hard cap, **15 credits per production deploy**, 0 for deploy previews/branch deploys, sites are paused when credits run out.

## Decision
- **`ci.yml`**: one job; `concurrency` cancel-in-progress; restore `node_modules` from `actions/cache` keyed on `yarn.lock` (skip `yarn install` on hit); `biome ci` once at the repo root; `turbo run typecheck test --affected` on PRs (full run on `main`); `.turbo/cache` persisted with `actions/cache`.
- Shared setup in a composite action `.github/actions/setup` (Node 24 + Corepack + node_modules cache + install-on-miss).
- **`web.yml`**: build web export + deploy with the pinned `netlify-cli` from Actions (Netlify auto-builds disabled). PRs → `--alias pr-<n>` (free). Push to `main` → `--alias main` (free). **Production (`--prod`) only on `v*` tags or manual dispatch** to stay within ~20 prod deploys/month. Path filters skip docs-only changes.
- **`android-release.yml`**: on `v*` tags + manual. Temurin JDK 17, `gradle/actions/setup-gradle` with cache writes enabled, cached prebuilt `apps/app/android` keyed on native inputs, `reactNativeArchitectures=arm64-v8a`, release lint disabled, signed via config plugin + secrets, APK uploaded with `gh release`.
- TypeScript **6.0.3** (Expo SDK 58 template version). TypeScript 7.x (native compiler, much faster) is the obvious next speed win but is deferred until Expo tooling is confirmed compatible.
- Dependabot weekly, grouped (one PR for Expo SDK packages, one for dev tooling) to keep caches warm.

## Consequences
- + Target: warm CI < 1 min, web deploy < 2 min, warm APK 6–8 min.
- + Netlify credits spent mostly on bandwidth/compute, not deploys.
- − Production web lags `main` until a tag is cut (main alias is always current).
- − `--affected` needs full git history (`fetch-depth: 0`); fine for a small repo.
- − Cached `android/` can go stale if a native input is missing from the cache key; a manual `workflow_dispatch` input `clean: true` bypasses the cache.
