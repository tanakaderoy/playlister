# ADR 0002 — Expo (managed) for web + Android, no EAS

Status: accepted · Date: 2026-12-29

## Context
We need a website and an Android APK from one TypeScript codebase, free to build and host.

## Decision
- **Expo SDK 58** (`expo@58.1.5`, React Native 0.88.2, React 19.3.0, react-native-web 0.21.4) with **expo-router 58.1.2** (file-based routes in `apps/app/src/app/`).
- **Web**: `expo export --platform web` with `web.output = "single"` (SPA; one `index.html` + Netlify rewrite `/* → /index.html 200`). SDK 58 changed the default output to `"server"`, so the value must be set explicitly. Hosted as static files on Netlify.
- **Android**: Continuous Native Generation. `android/` is never committed (already in `.gitignore`); CI runs `expo prebuild --platform android --no-install` and `./gradlew assembleRelease` (ADR 0007). No EAS account or EAS Build.
- App identity: name "Playlister", scheme `playlister`, Android package `com.tanakaderoy.playlister`.
- Native release signing and Gradle tweaks are applied by a local config plugin `apps/app/plugins/withAndroidRelease.js` so prebuild output stays reproducible.
- iOS is out of scope (no Apple developer account), but nothing iOS-hostile is introduced.

## Consequences
- + One UI codebase; web and Android share all logic in `packages/core`.
- + Free: GitHub Actions minutes (public repo) + Netlify static hosting.
- − Web-only APIs (e.g. `window.location` OAuth redirects) and native-only APIs (SecureStore) need small platform adapters (`*.web.ts` / `*.native.ts` file suffixes).
- − No OTA updates (no EAS Update); a new APK must be installed for native or JS changes on Android. Acceptable for a personal tool.
- − R8 minification is on by default for release builds in SDK 58; reflection-heavy libs may need keep rules (none expected).
