import { describe, expect, it, vi } from 'vitest';
import { ProviderError, type SyncErrorCode } from '../errors';
import {
  createTokenGetter,
  parseStoredToken,
  type RefreshResult,
  type StoredToken,
} from './tokens';

const NOW = 1_000_000;
const EXPIRING: StoredToken = {
  accessToken: 'old-access',
  refreshToken: 'old-refresh',
  expiresAt: NOW + 30_000,
  scope: 'a b',
  userId: 'u1',
};
const REFRESHED: RefreshResult = {
  accessToken: 'new-access',
  expiresIn: 3600,
  refreshToken: 'new-refresh',
};

const fail = (code: SyncErrorCode) => new ProviderError({ code, message: code });

function setup(initial: StoredToken | null, refreshed: RefreshResult = REFRESHED) {
  const store = { token: initial };
  const save = vi.fn(async (t: StoredToken) => {
    store.token = t;
  });
  const refresh = vi.fn(async (_token: string) => refreshed);
  const getter = createTokenGetter({
    provider: 'spotify',
    load: async () => store.token,
    save,
    refresh,
    now: () => NOW,
  });
  return { store, save, refresh, getter };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createTokenGetter', () => {
  it('returns a fresh token without refreshing', async () => {
    const { getter, refresh } = setup({ ...EXPIRING, expiresAt: NOW + 60_001 });
    await expect(getter.get()).resolves.toBe('old-access');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('refreshes an expiring token and saves the rotated refresh token', async () => {
    const { getter, refresh, store } = setup(EXPIRING);
    await expect(getter.get()).resolves.toBe('new-access');
    expect(refresh).toHaveBeenCalledExactlyOnceWith('old-refresh');
    expect(store.token).toEqual({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
      expiresAt: NOW + 3_600_000,
      scope: 'a b',
      userId: 'u1',
    });
  });

  it('keeps the old refresh token when none is returned', async () => {
    const { getter, store } = setup(EXPIRING, { accessToken: 'new-access', expiresIn: 3600 });
    await getter.get();
    expect(store.token?.refreshToken).toBe('old-refresh');
  });

  it('shares one refresh between concurrent calls', async () => {
    const { getter, refresh } = setup(EXPIRING);
    const tokens = await Promise.all([getter.get(), getter.get(), getter.get()]);
    expect(tokens).toEqual(['new-access', 'new-access', 'new-access']);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('does not hand out the new token before it is saved', async () => {
    const { getter, save } = setup(EXPIRING);
    const saving = deferred<void>();
    save.mockImplementationOnce(() => saving.promise);
    let done = false;
    const result = getter.get().then(() => {
      done = true;
    });
    await vi.waitFor(() => expect(save).toHaveBeenCalled());
    expect(done).toBe(false);
    saving.resolve();
    await result;
  });

  it('refreshes again after invalidate()', async () => {
    const { getter, refresh } = setup({ ...EXPIRING, expiresAt: NOW + 3_600_000 });
    getter.invalidate();
    await expect(getter.get()).resolves.toBe('new-access');
    await getter.get();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('never overlaps two refreshes when invalidated mid-refresh', async () => {
    const { getter, refresh } = setup(EXPIRING);
    const first = deferred<RefreshResult>();
    refresh.mockImplementationOnce(() => first.promise);
    const a = getter.get();
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    getter.invalidate();
    const b = getter.get();
    await Promise.resolve();
    expect(refresh).toHaveBeenCalledTimes(1);
    first.resolve(REFRESHED);
    await Promise.all([a, b]);
    expect(refresh).toHaveBeenLastCalledWith('new-refresh');
  });

  it('throws auth_invalid without a stored token', async () => {
    await expect(setup(null).getter.get()).rejects.toMatchObject({ code: 'auth_invalid' });
  });

  it('throws auth_invalid when expired without a refresh token', async () => {
    const { getter } = setup({ accessToken: 'old-access', expiresAt: NOW });
    await expect(getter.get()).rejects.toMatchObject({ code: 'auth_invalid' });
  });

  it.each<SyncErrorCode>(['invalid_input', 'auth_expired', 'auth_invalid'])(
    'turns a rejected refresh (%s) into auth_invalid',
    async (code) => {
      const { getter, refresh, save } = setup(EXPIRING);
      refresh.mockRejectedValueOnce(fail(code));
      await expect(getter.get()).rejects.toMatchObject({ code: 'auth_invalid' });
      expect(save).not.toHaveBeenCalled();
    },
  );

  it.each<SyncErrorCode>(['network', 'timeout', 'upstream_error', 'rate_limited'])(
    'passes %s through and recovers on the next call',
    async (code) => {
      const { getter, refresh, store } = setup(EXPIRING);
      refresh.mockRejectedValueOnce(fail(code));
      await expect(getter.get()).rejects.toMatchObject({ code });
      expect(store.token).toEqual(EXPIRING);
      await expect(getter.get()).resolves.toBe('new-access');
    },
  );

  it('does not restore a token removed during the refresh', async () => {
    const { getter, refresh, save, store } = setup(EXPIRING);
    refresh.mockImplementationOnce(async () => {
      store.token = null;
      return REFRESHED;
    });
    await expect(getter.get()).rejects.toMatchObject({ code: 'auth_invalid' });
    expect(save).not.toHaveBeenCalled();
    expect(store.token).toBeNull();
  });

  it('uses the token another tab rotated when its own refresh token is rejected', async () => {
    const { getter, refresh, store } = setup(EXPIRING);
    refresh.mockImplementationOnce(async () => {
      store.token = { ...EXPIRING, accessToken: 'tab-access', refreshToken: 'tab-refresh' };
      throw fail('auth_invalid');
    });
    await expect(getter.get()).resolves.toBe('tab-access');
  });
});

describe('parseStoredToken', () => {
  it('accepts a stored record and ignores anything else', () => {
    expect(parseStoredToken(JSON.stringify(EXPIRING))).toEqual(EXPIRING);
    for (const raw of [null, '', 'nope', 'null', '{}', '{"accessToken":"a"}']) {
      expect(parseStoredToken(raw)).toBeNull();
    }
  });
});
