# ADR 0003 — One `MusicProvider` interface, capability flags, injected fetch

Status: accepted · Date: 2026-12-29

## Context
Three services with very different APIs (official REST, unofficial InnerTube via a function proxy, unofficial Apple catalog via a function proxy). The sync engine must not care which one it talks to, and must be unit-testable without network.

## Decision
- `packages/core` defines `MusicProvider` (exact shape in [`core-domain.md`](../core-domain.md#3-provider-interface)) with `capabilities: { canRead, canWrite, canSearch, canRemove, ... }`.
- Implementations live in `packages/core/src/providers/<id>/` and receive a `ProviderContext` (`fetch`, `getAccessToken`, `apiBaseUrl`, `now`, `sleep`, `throttle`). No global `fetch`, no platform imports.
- Unsupported operations throw `ProviderError({ code: 'unsupported' })`; the UI hides them using `capabilities` (e.g. Apple Music never appears as a target).
- Provider-specific identifiers stay opaque strings (`Track.id`, `PlaylistEntry.entryId`); cross-provider identity uses `isrc` + normalized metadata only.
- YouTube Music is **one** provider with a pluggable `YtWriteBackend` (`innertube` | `data-api`) — ADR 0004.

## Consequences
- + Engine, matching and dedupe are tested against an in-memory `FakeProvider`.
- + Adding Apple Music writes later = implement the write methods and flip `canWrite`.
- − Lowest-common-denominator API: features like Spotify snapshot ids or YouTube `setVideoId` are carried in optional fields (`Playlist.snapshot`, `PlaylistEntry.entryId`).
