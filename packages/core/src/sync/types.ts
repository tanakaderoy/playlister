import type { SyncErrorInfo } from '../errors';
import type { MatchResult } from '../match/types';
import type { PlaylistEntry, ProviderId, Track } from '../model';
import type { MusicProvider, RemoveTarget } from '../providers/types';
import type { KeyValueStore, MatchCacheStore } from '../storage';

export interface SyncTarget {
  provider: ProviderId;
  playlistId?: string;
  name: string;
  create: boolean;
  resolvedBy?: 'link' | 'name' | 'created' | 'user';
  /**
   * With `create`: playlists that already had this name when the job started. The create guard must
   * not use them, since the user asked for a new one.
   */
  sameNameIds?: string[];
}

export interface SyncPlan {
  toAdd: string[];
  toRemove: RemoveTarget[];
  reinserts: Array<{ trackId: string; position: number }>;
  unmatched: MatchResult[];
  flagged: MatchResult[];
  alreadyPresent: number;
  sourceCount: number;
}

export interface SyncOptions {
  reviewBeforeApply: boolean;
  aggressiveDedupe: boolean;
  /** D4: "Remove duplicates in target" switch on the confirm screen. Default false. false => plan has no removals. */
  removeDuplicates: boolean;
}

export interface PlaylistLink {
  /** D6: stable id (newId()), used by /history/[linkId]. */
  id: string;
  source: { provider: ProviderId; playlistId: string };
  target: { provider: ProviderId; playlistId: string };
  name: string;
  targetName?: string;
  /** D6: Apple share URL, reused by "Sync again". */
  sourceUrl?: string;
  options?: SyncOptions;
  lastSyncedAt?: number;
  lastJobId?: string;
}

export type SyncPhase =
  | 'resolving_target'
  | 'reading_source'
  | 'reading_target'
  | 'matching'
  | 'planning'
  | 'awaiting_review'
  | 'removing'
  | 'adding'
  | 'verifying'
  | 'completed'
  | 'paused'
  | 'waiting_quota'
  | 'needs_auth'
  | 'failed'
  | 'cancelled';

export interface SyncJob {
  v: 1;
  id: string;
  createdAt: number;
  updatedAt: number;
  phase: SyncPhase;
  resumePhase?: SyncPhase;
  source: { provider: ProviderId; playlistId: string; name: string };
  target: SyncTarget;
  ytBackend?: 'innertube' | 'data-api';
  options: SyncOptions;
  /** D6 */
  linkId?: string;
  /** D6: share URL of the source (Apple), saved on the link for "Sync again". */
  sourceUrl?: string;

  sourceCursor: string | null;
  sourceTracks: Track[];
  targetCursor: string | null;
  targetEntries: PlaylistEntry[];

  matchQueue: string[];
  matches: Record<string, MatchResult>;
  plan?: SyncPlan;

  removeCursor: number;
  reinsertCursor: number;
  /** D24: reinserts not yet confirmed. Persisted before the first DELETE. */
  pendingReinserts?: SyncPlan['reinserts'];
  /** D24: cancelled mid-removal; restore missing tracks, then become 'cancelled'. */
  cancelRequested?: boolean;
  addCursor: number;
  /** When a write was last attempted, whether or not it succeeded. Reads wait for it to settle. */
  lastWriteAt?: number;

  resumeAt?: number;
  quota?: { day: string; unitsUsed: number };
  consecutiveBackendFailures: number;
  error?: SyncErrorInfo;
  stats: { added: number; removed: number; unmatched: number; requests: number };
  /**
   * Every id this job has planned to add to its target. Those found in the target are the ones it
   * added, also when the reply to a write was lost. Missing on jobs that were planned
   * before it existed, which keep counting their successful writes.
   */
  plannedAdds?: string[];
  /** How many entries the target had before this job wrote to it. */
  targetSizeBefore?: number;
  /**
   * The playlist `plannedAdds` and `targetSizeBefore` are about; unset while it is to be created.
   * They start over only when another existing playlist becomes the target.
   */
  countedTargetId?: string;

  /** D13: set by confirmReview(); planning never re-enters awaiting_review once true. */
  reviewDone?: boolean;
  /** D13: verifying re-queues missing tracks at most once. */
  verifyRetried?: boolean;
  /** D13: verifying found tracks missing and is reading the target a second time. */
  verifyReread?: boolean;
  /** D13: target not_found during adding restarts resolution at most once. */
  notFoundRestarted?: boolean;
  /** D13: when true, the next reading_target -> matching -> planning pass rebuilds the plan from stored matches. */
  rebuildPlan?: boolean;
}

/** D6: persisted under `history` (last 50, newest first). */
export interface HistoryEntry {
  jobId: string;
  linkId?: string;
  source: { provider: ProviderId; playlistId: string; name: string };
  target: { provider: ProviderId; playlistId?: string; name: string };
  startedAt: number;
  finishedAt: number;
  outcome: 'completed' | 'cancelled' | 'failed';
  stats: SyncJob['stats'];
  alreadyPresent: number;
  created: boolean;
}

/** D8: persisted under `settings`. */
export interface AppSettings {
  v: 1;
  theme: 'system' | 'light' | 'dark';
  ytWriteBackend: 'innertube' | 'data-api';
  /** "Switch automatically if cookie stops working" (design Settings). */
  ytAutoFallback: boolean;
  /** Default for SyncOptions.reviewBeforeApply ("Ask about uncertain matches"). */
  reviewUncertain: boolean;
  /** No UI in v1 (D5). */
  aggressiveDedupe: boolean;
  onboardingDismissed: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  v: 1,
  theme: 'system',
  ytWriteBackend: 'innertube',
  ytAutoFallback: true,
  reviewUncertain: true,
  aggressiveDedupe: false,
  onboardingDismissed: false,
};

export type EngineEvent =
  | { type: 'backend_switched'; jobId: string; to: 'data-api' }
  | { type: 'job_finished'; jobId: string; outcome: HistoryEntry['outcome'] };

/** D13: replaces `providers: Record<ProviderId, MusicProvider>` so the YouTube backend can be chosen per job. */
export interface EngineDeps {
  getProvider(id: ProviderId, opts?: { ytBackend?: 'innertube' | 'data-api' }): MusicProvider;
  store: KeyValueStore;
  matchCache: MatchCacheStore;
  now: () => number;
  /** True when Google is connected AND settings.ytAutoFallback is on. */
  canSwitchToDataApi: () => Promise<boolean>;
  onEvent?: (event: EngineEvent) => void;
  /** Abortable wait. Defaults to a timer. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}
