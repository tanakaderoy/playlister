import type { ProviderId } from './model';

export type SyncErrorCode =
  | 'network' // fetch threw / offline                      retryable
  | 'timeout' // client abort after 15 s or function deadline retryable
  | 'rate_limited' // HTTP 429 (no quota reason)                 retryable (Retry-After)
  | 'quota_exceeded' // Spotify 429 reason QUOTA_EXCEEDED, YT 403 quotaExceeded → waiting_quota
  | 'auth_expired' // 401; engine refreshes once then needs_auth
  | 'auth_invalid' // refresh failed / revoked                   → needs_auth
  | 'cookie_invalid' // InnerTube says not logged in / 401         → fallback or needs_auth
  | 'forbidden' // 403 other (not owner, Spotify user not allowlisted)
  | 'not_found' // playlist deleted/unavailable
  | 'backend_unavailable' // InnerTube/Apple scrape broke (parse error, unexpected shape)
  | 'unsupported' // capability missing
  | 'invalid_input' // bad URL, validation failure (400)
  | 'upstream_error' // 5xx                                         retryable
  | 'unknown';

export interface SyncErrorInfo {
  code: SyncErrorCode;
  provider?: ProviderId;
  message: string; // human-readable, no secrets
  status?: number;
  retryAfterMs?: number;
  at: number;
}

export const SYNC_ERROR_CODES: readonly SyncErrorCode[] = [
  'network',
  'timeout',
  'rate_limited',
  'quota_exceeded',
  'auth_expired',
  'auth_invalid',
  'cookie_invalid',
  'forbidden',
  'not_found',
  'backend_unavailable',
  'unsupported',
  'invalid_input',
  'upstream_error',
  'unknown',
];

export function isSyncErrorCode(x: unknown): x is SyncErrorCode {
  return (SYNC_ERROR_CODES as readonly unknown[]).includes(x);
}

const RETRYABLE: ReadonlySet<SyncErrorCode> = new Set([
  'network',
  'timeout',
  'rate_limited',
  'upstream_error',
]);

export class ProviderError extends Error {
  readonly code: SyncErrorCode;
  readonly provider?: ProviderId;
  readonly retryable: boolean;
  readonly status?: number;
  readonly retryAfterMs?: number;

  constructor(init: Omit<SyncErrorInfo, 'at'> & { retryable?: boolean; cause?: unknown }) {
    super(init.message, { cause: init.cause });
    this.name = 'ProviderError';
    this.code = init.code;
    this.provider = init.provider;
    this.retryable = init.retryable ?? RETRYABLE.has(init.code);
    this.status = init.status;
    this.retryAfterMs = init.retryAfterMs;
  }
}

export function toErrorInfo(e: ProviderError, now: number): SyncErrorInfo {
  return {
    code: e.code,
    provider: e.provider,
    message: e.message,
    status: e.status,
    retryAfterMs: e.retryAfterMs,
    at: now,
  };
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null;
}

function asRecord(x: unknown): Record<string, unknown> {
  return isRecord(x) ? x : {};
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function codeFromStatus(status: number, body: Record<string, unknown>): SyncErrorCode {
  const error = asRecord(body.error);
  if (status === 429) {
    const quota = body.reason === 'QUOTA_EXCEEDED' || error.reason === 'QUOTA_EXCEEDED';
    return quota ? 'quota_exceeded' : 'rate_limited';
  }
  if (status === 403) {
    const first = Array.isArray(error.errors) ? asRecord(error.errors[0]) : {};
    if (first.reason === 'quotaExceeded' || first.reason === 'dailyLimitExceeded') {
      return 'quota_exceeded';
    }
    return first.reason === 'rateLimitExceeded' ? 'rate_limited' : 'forbidden';
  }
  if (status === 400) return 'invalid_input';
  if (status === 401) return 'auth_expired';
  if (status === 404) return 'not_found';
  if (status === 409 || (status >= 500 && status < 600)) return 'upstream_error';
  return 'unknown';
}

/** Maps an HTTP response to a ProviderError (shared by all providers and the functions client). */
export async function errorFromResponse(
  res: Response,
  provider: ProviderId,
): Promise<ProviderError> {
  const { status } = res;
  const body = asRecord(parseJson(await res.text()));
  const error = asRecord(body.error);
  const errorMessage = typeof error.message === 'string' ? error.message : undefined;

  // Error body of our own Netlify functions: the code is already classified.
  if (isSyncErrorCode(error.code)) {
    return new ProviderError({
      code: error.code,
      provider,
      status,
      message: errorMessage ?? `HTTP ${status}`,
      retryAfterMs: typeof error.retryAfterMs === 'number' ? error.retryAfterMs : undefined,
    });
  }

  const retryAfter = Number(res.headers.get('Retry-After'));
  const description =
    typeof body.error_description === 'string' ? body.error_description : undefined;

  return new ProviderError({
    code: codeFromStatus(status, body),
    provider,
    status,
    message: errorMessage ?? description ?? `HTTP ${status}`,
    retryAfterMs: retryAfter > 0 ? retryAfter * 1000 : undefined,
  });
}

/** Wraps anything thrown by a provider call. Aborts are rethrown: callers treat them as pause. */
export function toProviderError(e: unknown, provider: ProviderId): ProviderError {
  if (e instanceof ProviderError) return e;
  const name = isRecord(e) ? e.name : undefined;
  if (name === 'AbortError') throw e;
  const code: SyncErrorCode =
    name === 'TimeoutError' ? 'timeout' : e instanceof TypeError ? 'network' : 'unknown';
  const message = e instanceof Error ? e.message : 'Unknown error';
  return new ProviderError({ code, provider, message, cause: e });
}
