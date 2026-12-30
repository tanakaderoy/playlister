import { ProviderError, type SyncErrorCode } from '../errors';
import type { ProviderId } from '../model';

export interface StoredToken {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  scope?: string;
  userId?: string;
  displayName?: string;
}

export interface RefreshResult {
  accessToken: string;
  expiresIn: number;
  refreshToken?: string;
  scope?: string;
}

/** The stored record, or null when there is none or it cannot be used. */
export function parseStoredToken(raw: string | null): StoredToken | null {
  if (!raw) return null;
  try {
    const token = JSON.parse(raw) as Partial<StoredToken> | null;
    if (typeof token?.accessToken !== 'string' || typeof token.expiresAt !== 'number') return null;
    return token as StoredToken;
  } catch {
    return null;
  }
}

/** Refresh failures that mean the sign-in is gone. Anything else may work on a later try. */
const REJECTED: ReadonlySet<SyncErrorCode> = new Set([
  'invalid_input',
  'auth_expired',
  'auth_invalid',
]);

export function createTokenGetter(opts: {
  provider: ProviderId;
  load(): Promise<StoredToken | null>;
  save(t: StoredToken): Promise<void>;
  refresh(refreshToken: string): Promise<RefreshResult>;
  now(): number;
  skewMs?: number; // default 60_000
}): { get(): Promise<string>; invalidate(): void } {
  const { provider, load, save, refresh, now, skewMs = 60_000 } = opts;
  let requested = 0; // invalidate() calls so far
  let handled = 0; // of those, how many a refresh has answered
  let flight: { promise: Promise<string>; requested: number } | undefined;

  const signedOut = () =>
    new ProviderError({ code: 'auth_invalid', provider, message: 'Sign in again' });

  async function read(wanted: number): Promise<string> {
    const token = await load();
    if (!token) throw signedOut();
    if (wanted === handled && token.expiresAt - now() > skewMs) return token.accessToken;
    const used = token.refreshToken;
    if (!used) throw signedOut();

    let result: RefreshResult | undefined;
    try {
      result = await refresh(used);
    } catch (e) {
      if (!(e instanceof ProviderError && REJECTED.has(e.code))) throw e;
    }

    // Storage can change during the request: a disconnect, a new sign-in, or another tab that
    // rotated the refresh token first (which is why ours was rejected). Never overwrite that.
    const current = await load();
    if (!current) throw signedOut();
    if (current.refreshToken !== used) {
      handled = wanted;
      return current.accessToken;
    }
    if (!result) throw signedOut();

    const next: StoredToken = {
      ...current,
      accessToken: result.accessToken,
      expiresAt: now() + result.expiresIn * 1000,
      refreshToken: result.refreshToken ?? used,
      scope: result.scope ?? current.scope,
    };
    // Saved before anyone gets the new token: a rotated refresh token must not be lost.
    await save(next);
    handled = wanted;
    return next.accessToken;
  }

  return {
    // The whole read is shared, not only the request: a caller that loaded the old record while
    // another was saving would otherwise refresh a second time with a spent refresh token.
    get() {
      if (flight && flight.requested === requested) return flight.promise;
      const wanted = requested;
      // After an invalidate(), wait for the older read so that two refreshes never overlap.
      const start = flight
        ? flight.promise.then(
            () => read(wanted),
            () => read(wanted),
          )
        : read(wanted);
      const promise: Promise<string> = start.finally(() => {
        if (flight?.promise === promise) flight = undefined;
      });
      flight = { promise, requested: wanted };
      return promise;
    },
    invalidate() {
      requested += 1;
    },
  };
}
