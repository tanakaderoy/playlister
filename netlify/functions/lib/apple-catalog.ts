import { ProviderError, type SyncErrorCode } from '@playlister/core';
import { APPLE_UA, clearAppleToken, getAppleToken } from './apple-token';
import { createDeadline, type Deadline } from './deadline';

// Apple's catalog API, called with the web player's token (docs/providers/apple-music.md §4).

const BASE_URL = 'https://amp-api.music.apple.com';
/** Cap of one catalog request. The deadline shortens it when the token was slow to get. */
const REQUEST_TIMEOUT_MS = 4000;

interface Deps {
  fetch?: typeof fetch;
  now?: () => number;
}

function fail(
  code: SyncErrorCode,
  message: string,
  extra: { status?: number; retryAfterMs?: number; cause?: unknown } = {},
): ProviderError {
  return new ProviderError({ code, provider: 'apple-music', message, ...extra });
}

const timedOut = (cause?: unknown) => fail('timeout', 'Apple Music took too long', { cause });

function errorFor(status: number): ProviderError {
  if (status === 401) return fail('backend_unavailable', 'Apple Music token rejected', { status });
  if (status === 404) return fail('not_found', 'Playlist is private or was removed', { status });
  if (status === 429) {
    return fail('rate_limited', 'Apple Music is rate limiting', { status, retryAfterMs: 30000 });
  }
  return fail('upstream_error', `Apple Music answered ${status}`, { status });
}

/**
 * The scrape has a timeout per request but none overall (two pages and a bundle), so it is raced
 * against what is left of the request's time.
 */
async function tokenWithin(deadline: Deadline, deps: Deps & { force?: boolean }): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(timedOut()), Math.max(0, deadline.remaining()));
  });
  try {
    return await Promise.race([getAppleToken(deps), expired]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * GET of a catalog path. Token and catalog requests together end within the 8 s budget, with a
 * `timeout` error at worst.
 */
export async function appleGet<T>(path: string, deps: Deps = {}): Promise<T> {
  const { fetch: fetchFn = fetch, now = Date.now } = deps;
  const deadline = createDeadline(undefined, now);

  const request = async (token: string): Promise<Response> => {
    const ms = Math.min(REQUEST_TIMEOUT_MS, deadline.remaining());
    if (ms <= 0) throw timedOut();
    return fetchFn(`${BASE_URL}${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: 'https://music.apple.com',
        Accept: 'application/json',
        'User-Agent': APPLE_UA,
      },
      signal: AbortSignal.timeout(ms),
    });
  };

  const token = await tokenWithin(deadline, { fetch: fetchFn, now });
  try {
    let res = await request(token);
    if (res.status === 401) {
      clearAppleToken();
      res = await request(await tokenWithin(deadline, { fetch: fetchFn, now, force: true }));
    }
    if (!res.ok) throw errorFor(res.status);
    // Awaited here: the timeout also aborts the body download.
    return (await res.json()) as T;
  } catch (cause) {
    if (cause instanceof ProviderError) throw cause;
    if (cause instanceof Error && cause.name === 'TimeoutError') throw timedOut(cause);
    if (cause instanceof SyntaxError) {
      throw fail('backend_unavailable', 'Apple Music sent an unreadable response', { cause });
    }
    throw fail('upstream_error', 'Could not reach Apple Music', { cause });
  }
}
