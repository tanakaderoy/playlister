import { ProviderError } from '@playlister/core';

// Scrapes the developer token of the music.apple.com web player (docs/providers/apple-music.md §3,
// ADR 0005). Never log the token or the bundle it comes from.

export const APPLE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

const ORIGIN = 'https://music.apple.com';
const PAGES = [`${ORIGIN}/us/browse`, `${ORIGIN}/us/new`];
/** A cached token with less than this left is replaced. */
const REFRESH_MARGIN_MS = 24 * 60 * 60 * 1000;
/** A stalled request must fail before the platform kills the function. */
const REQUEST_TIMEOUT_MS = 4000;

let cached: { token: string; exp: number } | null = null;

export function extractBundlePath(html: string): string | null {
  return /src="(\/assets\/index[~-][A-Za-z0-9_-]+\.js)"/.exec(html)?.[1] ?? null;
}

export function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  const part = jwt.split('.')[1];
  if (!part) return null;
  try {
    const payload: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
    return payload as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function findWebPlayToken(js: string): { token: string; exp: number } | null {
  for (const [token] of js.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g)) {
    const payload = decodeJwtPayload(token);
    if (payload?.iss === 'AMPWebPlay' && typeof payload.exp === 'number') {
      return { token, exp: payload.exp };
    }
  }
  return null;
}

/** Body of a successful GET, or null when Apple answers with an error status. */
async function getText(url: string, fetchFn: typeof fetch): Promise<string | null> {
  try {
    const res = await fetchFn(url, {
      headers: { 'User-Agent': APPLE_UA },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return res.ok ? await res.text() : null;
  } catch (cause) {
    throw new ProviderError({
      code: 'upstream_error',
      provider: 'apple-music',
      message: 'Could not reach Apple Music',
      cause,
    });
  }
}

/** The web-player token, cached for the life of the function instance. `force` skips the cache. */
export async function getAppleToken(
  deps: { fetch?: typeof fetch; now?: () => number; force?: boolean } = {},
): Promise<string> {
  const { fetch: fetchFn = fetch, now = Date.now, force = false } = deps;
  if (!force && cached && cached.exp * 1000 - now() > REFRESH_MARGIN_MS) return cached.token;

  for (const page of PAGES) {
    const html = await getText(page, fetchFn);
    const path = html && extractBundlePath(html);
    if (!path) continue;
    const js = await getText(`${ORIGIN}${path}`, fetchFn);
    const found = js && findWebPlayToken(js);
    if (found) {
      cached = found;
      return found.token;
    }
  }

  throw new ProviderError({
    code: 'backend_unavailable',
    provider: 'apple-music',
    message: 'Apple Music token not found',
  });
}

export function clearAppleToken(): void {
  cached = null;
}
