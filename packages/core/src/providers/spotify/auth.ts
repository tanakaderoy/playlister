import type { RefreshResult } from '../../auth/tokens';
import { ProviderError, toProviderError } from '../../errors';
import { requestJson } from '../../util/http';
import { defaultSleep, THROTTLE_PRESETS, Throttle } from '../../util/throttle';
import type { ProviderContext } from '../types';

export const SPOTIFY_AUTH = {
  authorizationEndpoint: 'https://accounts.spotify.com/authorize',
  tokenEndpoint: 'https://accounts.spotify.com/api/token',
} as const;

export const SPOTIFY_SCOPES = [
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-public',
  'playlist-modify-private',
];

interface TokenBody {
  access_token?: unknown;
  expires_in?: unknown;
  refresh_token?: unknown;
  scope?: unknown;
}

const optionalString = (value: unknown) => (typeof value === 'string' ? value : undefined);

/**
 * PKCE refresh grant (no secret). Throws `auth_invalid` only when Spotify answers `invalid_grant`,
 * so that an outage or a configuration mistake never signs the user out.
 */
export async function refreshSpotifyToken(
  fetchFn: typeof fetch,
  clientId: string,
  refreshToken: string,
): Promise<RefreshResult> {
  let revoked = false;
  const ctx: ProviderContext = {
    // `errorFromResponse` does not keep the OAuth `error` string, so read it on the way through.
    fetch: async (input, init) => {
      const res = await fetchFn(input, init);
      if (res.status === 400) {
        const body = (await res
          .clone()
          .json()
          .catch(() => null)) as { error?: unknown } | null;
        revoked = body?.error === 'invalid_grant';
      }
      return res;
    },
    apiBaseUrl: '',
    now: Date.now,
    sleep: defaultSleep,
    throttle: new Throttle({ ...THROTTLE_PRESETS.spotify, now: Date.now, sleep: defaultSleep }),
  };

  // A fixed message and no `cause`: parse errors quote the response, which can hold tokens.
  const failure = (code: ProviderError['code'], from?: ProviderError) =>
    new ProviderError({
      code,
      provider: 'spotify',
      message: 'Could not refresh the Spotify sign-in',
      status: from?.status,
      retryAfterMs: from?.retryAfterMs,
    });

  let body: TokenBody | undefined;
  try {
    body = await requestJson<TokenBody>(ctx, 'spotify', SPOTIFY_AUTH.tokenEndpoint, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: clientId,
      }),
      retry: true,
    });
  } catch (e) {
    const error = toProviderError(e, 'spotify');
    if (revoked) throw failure('auth_invalid', error);
    const rejectionCode = ['invalid_input', 'auth_expired', 'auth_invalid'].includes(error.code);
    throw failure(rejectionCode ? 'unknown' : error.code, error);
  }

  if (typeof body?.access_token !== 'string' || typeof body.expires_in !== 'number') {
    throw failure('unknown');
  }
  return {
    accessToken: body.access_token,
    expiresIn: body.expires_in,
    refreshToken: optionalString(body.refresh_token),
    scope: optionalString(body.scope),
  };
}

export type AuthorizationOutcome =
  { type: 'code'; code: string } | { type: 'cancelled' } | { type: 'error' };

/** What an authorization prompt ended with. `expectedState` is the one sent with the request. */
export function readAuthorizationResult(
  result: { type: string; params?: Record<string, string> },
  expectedState: string,
): AuthorizationOutcome {
  // The window or tab was closed, or another prompt is already open.
  if (['cancel', 'dismiss', 'locked'].includes(result.type)) return { type: 'cancelled' };
  const params = result.params ?? {};
  if (params.state !== expectedState) return { type: 'error' };
  // "Cancel" on Spotify's consent page.
  if (params.error === 'access_denied') return { type: 'cancelled' };
  if (result.type !== 'success' || !params.code) return { type: 'error' };
  return { type: 'code', code: params.code };
}

/** `returnTo` comes from the URL, so only a path inside the app is followed. */
export function safeReturnTo(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^\/(?![/\\])[^\\\s]*$/.test(value) ? value : fallback;
}
