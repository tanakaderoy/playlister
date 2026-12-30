# CI/CD

Reference workflows for the M0 CI tickets (copy them into `.github/` verbatim, then adjust only what the ticket says). Rationale: ADR 0007. Root configs (`turbo.json`, `biome.json`, …) are in [`repo-layout.md`](repo-layout.md).

## 1. Overview

| Workflow | Trigger | Does | Target time (warm) |
|---|---|---|---|
| `ci.yml` | PR, push `main` | `biome ci`, `turbo typecheck test` (affected on PRs) | < 1 min |
| `web.yml` | PR / push `main` (app/functions paths), `v*` tags, manual | Expo web export + `netlify deploy` (PR alias / `main` alias / prod) | < 2 min |
| `android-release.yml` | `v*` tags, manual | prebuild + Gradle `assembleRelease` (arm64 only), sign, attach APK to Release | 6–8 min warm, ~15 min cold |

Caching layers:
1. **`node_modules`** (`actions/cache`, key = OS + Node major + `hashFiles(yarn.lock, .yarnrc.yml)`): hit ⇒ no `yarn install` at all.
2. **Turbo local cache** `.turbo/cache` (`actions/cache`, key per job + SHA, restore by prefix): unchanged packages replay `typecheck`/`test`/`export:web` instantly.
3. **Gradle** (`gradle/actions/setup-gradle`: wrapper, dependencies, build cache) + **prebuilt `apps/app/android/`** (key = native inputs) + **NDK** dir.

Cache hygiene: GitHub evicts after 7 days unused / 10 GB per repo. Turbo cache keys are per-SHA, so old entries age out naturally.

## 2. Composite action `.github/actions/setup/action.yml`
```yaml
name: Setup
description: Node 24 + Yarn via Corepack + cached node_modules
runs:
  using: composite
  steps:
    - uses: actions/setup-node@v7
      with:
        node-version-file: .nvmrc

    - name: Enable Corepack
      shell: bash
      run: corepack enable

    - name: Restore node_modules
      id: nm
      uses: actions/cache@v6
      with:
        path: |
          node_modules
          */*/node_modules
          .yarn/install-state.gz
        key: nm-${{ runner.os }}-node24-${{ hashFiles('yarn.lock', '.yarnrc.yml') }}

    - name: Install
      if: steps.nm.outputs.cache-hit != 'true'
      shell: bash
      run: yarn install --immutable
```
No `restore-keys` on purpose: a partial `node_modules` would be stale; a miss means one clean install (~40–60 s) that then gets cached.

## 3. `.github/workflows/ci.yml`
```yaml
name: CI

on:
  pull_request:
  push:
    branches: [main]

concurrency:
  group: ci-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

env:
  TURBO_TELEMETRY_DISABLED: 1
  DO_NOT_TRACK: 1
  FORCE_COLOR: 1

jobs:
  verify:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0 # turbo --affected needs the merge base; repo is small

      - uses: ./.github/actions/setup

      - name: Restore Turbo cache
        uses: actions/cache@v6
        with:
          path: .turbo/cache
          key: turbo-ci-${{ runner.os }}-${{ github.sha }}
          restore-keys: turbo-ci-${{ runner.os }}-

      - name: Biome
        run: yarn biome ci --reporter=github .

      - name: Typecheck + test (affected)
        if: github.event_name == 'pull_request'
        env:
          TURBO_SCM_BASE: ${{ github.event.pull_request.base.sha }}
          TURBO_SCM_HEAD: ${{ github.sha }}
        run: yarn turbo run typecheck test --affected --output-logs=errors-only

      - name: Typecheck + test (all)
        if: github.event_name == 'push'
        run: yarn turbo run typecheck test --output-logs=errors-only
```
Notes:
- `web.yml` below uses a YAML anchor (`&web_paths` / `*web_paths`); GitHub Actions has accepted anchors since 2025. If the parser rejects it, duplicate the list.
- `biome ci` runs once over the whole repo (Rust, < 3 s) — cheaper than per-package `lint` tasks. The per-package `lint` scripts exist for local `yarn turbo run lint typecheck test` (CLAUDE.md).
- Changes to root configs (`tsconfig.base.json`, `turbo.json`, `yarn.lock`) mark all packages affected.
- Make `verify` a **required status check** on `main` (branch protection) once it's green.

## 4. `.github/workflows/web.yml`
```yaml
name: Web

on:
  pull_request:
    paths: &web_paths
      - 'apps/app/**'
      - '!apps/app/plugins/**'
      - 'packages/**'
      - 'netlify/**'
      - 'netlify.toml'
      - 'package.json'
      - 'yarn.lock'
      - 'turbo.json'
      - '.github/workflows/web.yml'
      - '.github/actions/**'
  push:
    branches: [main]
    paths: *web_paths
    tags: ['v*'] # path filters are not evaluated for tag pushes
  workflow_dispatch:
    inputs:
      production:
        description: Deploy to production (costs 15 Netlify credits)
        type: boolean
        default: false

concurrency:
  group: web-${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read
  pull-requests: write

env:
  TURBO_TELEMETRY_DISABLED: 1
  DO_NOT_TRACK: 1

jobs:
  deploy:
    # Secrets are not available to fork PRs.
    if: github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    timeout-minutes: 15
    env:
      NETLIFY_AUTH_TOKEN: ${{ secrets.NETLIFY_AUTH_TOKEN }}
      NETLIFY_SITE_ID: ${{ secrets.NETLIFY_SITE_ID }}
      EXPO_PUBLIC_SPOTIFY_CLIENT_ID: ${{ vars.EXPO_PUBLIC_SPOTIFY_CLIENT_ID }}
      EXPO_PUBLIC_GOOGLE_CLIENT_ID: ${{ vars.EXPO_PUBLIC_GOOGLE_CLIENT_ID }}
      EXPO_PUBLIC_API_BASE_URL: '' # same origin on web
      EXPO_PUBLIC_WEB_ORIGIN: ${{ vars.WEB_ORIGIN }}
      NODE_ENV: production
    steps:
      - uses: actions/checkout@v7

      - uses: ./.github/actions/setup

      - name: Restore Turbo cache
        uses: actions/cache@v6
        with:
          path: .turbo/cache
          key: turbo-web-${{ runner.os }}-${{ github.sha }}
          restore-keys: turbo-web-${{ runner.os }}-

      - name: Export web
        run: yarn turbo run export:web --filter=@playlister/app --output-logs=errors-only

      - name: Choose deploy target
        id: target
        run: |
          if [[ "$GITHUB_REF" == refs/tags/v* || "${{ inputs.production }}" == "true" ]]; then
            echo "args=--prod" >> "$GITHUB_OUTPUT"
          elif [[ "$GITHUB_EVENT_NAME" == "pull_request" ]]; then
            echo "args=--alias pr-${{ github.event.pull_request.number }}" >> "$GITHUB_OUTPUT"
          else
            echo "args=--alias main" >> "$GITHUB_OUTPUT"
          fi

      # The CLI sees a monorepo and needs --filter. That makes it resolve --functions from
      # netlify/functions (but --dir still from the repo root), hence the absolute path.
      - name: Deploy to Netlify
        id: deploy
        run: |
          yarn netlify deploy \
            --filter @playlister/functions \
            --no-build \
            --dir apps/app/dist \
            --functions "$GITHUB_WORKSPACE/netlify/functions/handlers" \
            --site "$NETLIFY_SITE_ID" \
            --message "${GITHUB_SHA::7} ${GITHUB_REF_NAME}" \
            ${{ steps.target.outputs.args }} \
            --json > deploy.json
          url=$(node -p "const d=require('./deploy.json'); d.deploy_url || d.url")
          echo "url=$url" >> "$GITHUB_OUTPUT"
          echo "### Deployed: $url" >> "$GITHUB_STEP_SUMMARY"

      # A wrong functions path only makes the CLI warn, so check that the functions are live.
      - name: Check the deployed functions
        run: curl -fsS --retry 5 --retry-delay 3 --retry-all-errors "${{ steps.deploy.outputs.url }}/api/health"

      - name: Comment preview URL
        if: github.event_name == 'pull_request'
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          gh pr comment ${{ github.event.pull_request.number }} \
            --edit-last --create-if-none \
            --body "Preview: ${{ steps.deploy.outputs.url }} (OAuth logins don't work on previews; use main-- or production)"
```
Netlify site setup (once): create the site **without linking the Git repo** (`yarn netlify sites:create --name <site>` or UI "Deploy manually"), so Netlify never auto-builds. If it was linked, set Build settings → **Stop builds**. Then `netlify env:set` the variables from `functions.md` §5.

Why not `--prod` on every `main` push: free plan = 300 credits/month, each production deploy costs 15, and all sites pause when credits run out. Draft/alias deploys cost 0.

## 5. `.github/workflows/android-release.yml`
```yaml
name: Android release

on:
  push:
    tags: ['v*']
  workflow_dispatch:
    inputs:
      clean:
        description: Ignore the cached prebuilt android/ directory
        type: boolean
        default: false

concurrency:
  group: android-${{ github.ref }}
  cancel-in-progress: false

permissions:
  contents: write # create/upload GitHub Release

env:
  TURBO_TELEMETRY_DISABLED: 1
  EXPO_NO_TELEMETRY: 1
  NODE_ENV: production
  EXPO_PUBLIC_SPOTIFY_CLIENT_ID: ${{ vars.EXPO_PUBLIC_SPOTIFY_CLIENT_ID }}
  EXPO_PUBLIC_GOOGLE_CLIENT_ID: ${{ vars.EXPO_PUBLIC_GOOGLE_CLIENT_ID }}
  # Test builds use the `main` deploy: production only changes with a release.
  EXPO_PUBLIC_API_BASE_URL: ${{ startsWith(github.ref, 'refs/tags/v') && vars.WEB_ORIGIN || 'https://main--playlister-app.netlify.app' }}
  EXPO_PUBLIC_WEB_ORIGIN: ${{ vars.WEB_ORIGIN }}
  GRADLE_OPTS: -Dorg.gradle.jvmargs="-Xmx6g -XX:MaxMetaspaceSize=1g" -Dorg.gradle.workers.max=4

jobs:
  apk:
    runs-on: ubuntu-latest
    timeout-minutes: 45
    steps:
      - uses: actions/checkout@v7

      - uses: ./.github/actions/setup

      - uses: actions/setup-java@v6
        with:
          distribution: temurin
          java-version: '17'

      - uses: gradle/actions/setup-gradle@v6
        with:
          cache-read-only: false # tags are not the default branch; allow writes
          cache-cleanup: on-success

      - name: Version
        run: |
          if [[ "$GITHUB_REF" == refs/tags/v* ]]; then V="${GITHUB_REF_NAME#v}"; else V="0.0.0-dev.${GITHUB_RUN_NUMBER}"; fi
          {
            echo "APP_VERSION=$V"
            echo "ORG_GRADLE_PROJECT_PLAYLISTER_VERSION_NAME=$V"
            echo "ORG_GRADLE_PROJECT_PLAYLISTER_VERSION_CODE=$((GITHUB_RUN_NUMBER + 100))"
          } >> "$GITHUB_ENV"

      - name: Restore prebuilt android/
        id: prebuild
        if: ${{ !inputs.clean }}
        uses: actions/cache@v6
        with:
          path: |
            apps/app/android
            !apps/app/android/app/build
            !apps/app/android/app/.cxx
            !apps/app/android/build
            !apps/app/android/.gradle
          key: android-prebuild-${{ hashFiles('apps/app/app.config.ts', 'apps/app/plugins/**', 'apps/app/package.json', 'apps/app/assets/**', 'yarn.lock') }}

      - name: Expo prebuild
        if: steps.prebuild.outputs.cache-hit != 'true'
        working-directory: apps/app
        run: yarn expo prebuild --platform android --no-install --clean

      - name: Detect NDK version
        id: ndk
        run: |
          V=$(grep -oE '^ndkVersion\s*=\s*"[^"]+"' node_modules/react-native/gradle/libs.versions.toml | grep -oE '[0-9][0-9.]+' || true)
          echo "version=$V" >> "$GITHUB_OUTPUT"
          if [[ -n "$V" && -d "$ANDROID_HOME/ndk/$V" ]]; then echo "preinstalled=true" >> "$GITHUB_OUTPUT"; fi

      - name: Restore Android NDK
        # Only cache when the runner image doesn't already ship this NDK (preinstalled NDKs are free).
        if: steps.ndk.outputs.version != '' && steps.ndk.outputs.preinstalled != 'true'
        uses: actions/cache@v6
        with:
          path: /usr/local/lib/android/sdk/ndk/${{ steps.ndk.outputs.version }}
          key: ndk-${{ runner.os }}-${{ steps.ndk.outputs.version }}

      - name: Decode keystore
        env:
          ANDROID_KEYSTORE_BASE64: ${{ secrets.ANDROID_KEYSTORE_BASE64 }}
        run: echo "$ANDROID_KEYSTORE_BASE64" | base64 -d > "$RUNNER_TEMP/upload.keystore"

      - name: Gradle assembleRelease (arm64-v8a)
        working-directory: apps/app/android
        env:
          ORG_GRADLE_PROJECT_PLAYLISTER_UPLOAD_STORE_FILE: ${{ runner.temp }}/upload.keystore
          ORG_GRADLE_PROJECT_PLAYLISTER_UPLOAD_STORE_PASSWORD: ${{ secrets.ANDROID_KEYSTORE_PASSWORD }}
          ORG_GRADLE_PROJECT_PLAYLISTER_UPLOAD_KEY_ALIAS: ${{ secrets.ANDROID_KEY_ALIAS }}
          ORG_GRADLE_PROJECT_PLAYLISTER_UPLOAD_KEY_PASSWORD: ${{ secrets.ANDROID_KEY_PASSWORD }}
        run: |
          ./gradlew assembleRelease \
            -PreactNativeArchitectures=arm64-v8a \
            --build-cache --parallel --no-daemon \
            -x lint

      - name: Collect APK
        run: |
          OUT="playlister-${APP_VERSION}-arm64-v8a.apk"
          cp apps/app/android/app/build/outputs/apk/release/app-release.apk "$OUT"
          echo "APK=$OUT" >> "$GITHUB_ENV"
          rm -f "$RUNNER_TEMP/upload.keystore"

      - name: Publish GitHub Release
        if: startsWith(github.ref, 'refs/tags/v')
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          gh release view "$GITHUB_REF_NAME" >/dev/null 2>&1 \
            || gh release create "$GITHUB_REF_NAME" --verify-tag --generate-notes --title "Playlister $GITHUB_REF_NAME"
          gh release upload "$GITHUB_REF_NAME" "$APK" --clobber

      - name: Upload artifact (manual runs)
        if: ${{ !startsWith(github.ref, 'refs/tags/v') }}
        uses: actions/upload-artifact@v7
        with:
          path: ${{ env.APK }}
          archive: false # a plain .apk that a phone can install, not a zip
          retention-days: 7

      - name: Remove keystore
        if: always() # also after a failed or cancelled build
        run: rm -f "$RUNNER_TEMP/upload.keystore"

      # The android/ cache is saved after the last step and must not include build outputs.
      - name: Remove build outputs
        if: always()
        working-directory: apps/app
        run: rm -rf android/build android/app/build android/app/.cxx android/.gradle
```
Speed levers used: arm64-only (≈ ¼ of native compile), no lint-vital, Gradle build cache + dependency cache, cached prebuild, cached NDK (otherwise Gradle downloads ~1 GB on each run if the runner image lacks the exact `ndkVersion`), `--no-daemon` (single build per job). `-x lint` is a no-op safety; the config plugin also disables `checkReleaseBuilds`.

Optional `android-check` (later ticket): same job on PRs with `paths: ['apps/app/app.config.ts', 'apps/app/plugins/**', 'apps/app/package.json']`, building `assembleRelease` without signing secrets (falls back to debug signing) and without publishing.

## 6. Secrets and variables

Repository **secrets** (`gh secret set NAME`):

| Name | Value |
|---|---|
| `NETLIFY_AUTH_TOKEN` | Netlify personal access token (User settings → Applications) |
| `NETLIFY_SITE_ID` | Site → Configuration → Site details → Site ID |
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 playlister-upload.keystore` |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | `playlister` |
| `ANDROID_KEY_PASSWORD` | key password (same as store password for PKCS12) |

Repository **variables** (`gh variable set NAME --body …`; public values):

| Name | Value |
|---|---|
| `EXPO_PUBLIC_SPOTIFY_CLIENT_ID` | Spotify client id |
| `EXPO_PUBLIC_GOOGLE_CLIENT_ID` | Google Web client id |
| `WEB_ORIGIN` | `https://<site>.netlify.app` |

Google client secret is **not** a GitHub secret; it lives only in Netlify env (functions.md §5).

### Keystore generation (once, on the maintainer's machine; never commit the file)
```sh
keytool -genkeypair -v \
  -storetype PKCS12 \
  -keystore playlister-upload.keystore \
  -alias playlister \
  -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=Playlister, O=Playlister, C=US"
# prompts for a password (PKCS12 uses the same password for store and key)

base64 -w0 playlister-upload.keystore | gh secret set ANDROID_KEYSTORE_BASE64
gh secret set ANDROID_KEYSTORE_PASSWORD   # paste password
gh secret set ANDROID_KEY_PASSWORD        # same password
gh secret set ANDROID_KEY_ALIAS --body playlister
```
Back the keystore up in a password manager: losing it means users must uninstall to update (signature mismatch).

## 7. `.github/dependabot.yml`
```yaml
version: 2
updates:
  - package-ecosystem: npm
    directory: /
    schedule: { interval: weekly, day: monday }
    open-pull-requests-limit: 5
    groups:
      expo-sdk:
        patterns: ['expo', 'expo-*', '@expo/*', 'react', 'react-dom', 'react-native', 'react-native-*', '@react-native-async-storage/*', '@types/react']
      tooling:
        patterns: ['turbo', '@biomejs/biome', 'typescript', 'vitest', 'vite', '@vitest/*', 'lefthook', 'netlify-cli', '@netlify/*', '@types/node']
      runtime:
        patterns: ['youtubei.js', 'zod', 'zustand']
    ignore:
      # Expo SDK upgrades are done deliberately with `npx expo install --fix`
      - dependency-name: 'expo'
        update-types: ['version-update:semver-major']
      - dependency-name: 'react-native'
        update-types: ['version-update:semver-minor', 'version-update:semver-major']
  - package-ecosystem: github-actions
    directory: /
    schedule: { interval: weekly, day: monday }
    groups:
      actions: { patterns: ['*'] }
```
Dependabot supports Yarn 4 lockfiles. Expo-SDK group PRs must be validated with `npx expo install --check` before merge.

## 8. How to cut a release
1. Ensure `main` is green.
2. `git checkout main && git pull`
3. `git tag v0.1.0 -m "v0.1.0" && git push origin v0.1.0`
4. This triggers **android-release** (APK → GitHub Release `v0.1.0`, notes auto-generated from PR titles) and **web** (production deploy).
5. Versioning: SemVer tags; `versionName` = tag without `v`; `versionCode` = workflow run number + 100 (monotonic).
6. A failed release: fix on `main`, then tag the next patch version (don't move tags).

## 9. Target timings & how to verify
| Scenario | Target | Check |
|---|---|---|
| CI, warm (no code change in a package) | < 1 min | Turbo prints `FULL TURBO`; node_modules cache hit |
| CI, cold (lockfile change) | < 3 min | |
| Web deploy, warm | < 2 min | |
| APK, warm (prebuild + Gradle caches hit) | 6–8 min | |
| APK, cold | ~15 min | |
