# ADR 0006 — Client-orchestrated, resumable sync in small batches

Status: accepted · Date: 2026-12-29

## Context
Syncing 800+ tracks needs ~100 upstream requests. We have no database, no queue and no long-running server. Netlify's free plan bills function compute by GB-hours from a 300-credit monthly pool. Netlify's docs (checked 2026-12-29) list a 60 s synchronous function limit, but the project budgets for the historical **10 s** limit (CLAUDE.md) to stay safe on slow mobile networks and to keep each call cheap.

## Decision
- The sync engine (`packages/core/src/sync/`) runs **in the client**. It is a step function: `step(job, deps) → job'`; each step performs at most one network batch and the runner persists the job after every step.
- Function calls are bounded: ≤ 10 InnerTube searches, ≤ 100 adds, ≤ 100 removes, 1 page of reads. Every function enforces an internal **8 s deadline** and returns partial results + `remaining` instead of timing out.
- Job state is persisted (`job:<id>` in AsyncStorage/localStorage). On app start the runner lists non-terminal jobs and offers "Resume". Jobs in `waiting_quota` auto-resume when `now >= resumeAt` and the app is open.
- Android: the job runs only while the app is in the foreground (no background tasks in v1); `expo-keep-awake` keeps the screen on during a sync. Leaving the app pauses at the next step boundary; nothing is lost.
- Concurrency: one active job per target provider at a time (avoids interleaved writes to the same account).

## Consequences
- + No server state, no database, free hosting; crash/close-safe.
- + Each function call is small and idempotent-ish (adds are guarded by re-reading the target on resume).
- − Sync speed is bounded by client round-trips (~2–4 min for 800 tracks). Acceptable.
- − Closing the tab/app pauses the sync. Clearly communicated in the progress UI.
- − Resume after a crash between "upstream add succeeded" and "job persisted" could double-add one batch; the `verifying` phase re-reads the target and the next run's dedupe removes it.
