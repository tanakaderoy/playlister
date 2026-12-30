import { describe, expect, it, vi } from 'vitest';
import { readAuthorizationResult, refreshSpotifyToken, SPOTIFY_AUTH, safeReturnTo } from './auth';

const json = (body: unknown, status = 200, headers?: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers });

const TOKEN = { access_token: 'new-access', expires_in: 3600, refresh_token: 'new', scope: 'a b' };

describe('refreshSpotifyToken', () => {
  it('posts the refresh grant as a form and maps the answer', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => json(TOKEN));
    await expect(refreshSpotifyToken(fetchFn, 'client', 'r+/=')).resolves.toEqual({
      accessToken: 'new-access',
      expiresIn: 3600,
      refreshToken: 'new',
      scope: 'a b',
    });
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe(SPOTIFY_AUTH.tokenEndpoint);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    });
    expect(init?.body).toBe('grant_type=refresh_token&refresh_token=r%2B%2F%3D&client_id=client');
  });

  it('throws auth_invalid for invalid_grant', async () => {
    const fetchFn = async () => json({ error: 'invalid_grant' }, 400);
    await expect(refreshSpotifyToken(fetchFn, 'client', 'r')).rejects.toMatchObject({
      code: 'auth_invalid',
      status: 400,
    });
  });

  it.each([
    [400, 'invalid_request'],
    [400, 'invalid_client'],
    [401, 'invalid_client'],
  ])('does not treat %i %s as a sign-out', async (status, error) => {
    const fetchFn = async () => json({ error }, status);
    await expect(refreshSpotifyToken(fetchFn, 'client', 'r')).rejects.toMatchObject({
      code: 'unknown',
    });
  });

  it('keeps tokens out of the error for an unreadable answer', async () => {
    const fetchFn = async () => new Response('secret-token <html>');
    const error = await refreshSpotifyToken(fetchFn, 'client', 'r').catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'unknown', cause: undefined });
    expect(String((error as Error).message)).not.toContain('secret');
  });

  it('rejects an answer without an access token', async () => {
    const fetchFn = async () => json({ expires_in: 3600 });
    await expect(refreshSpotifyToken(fetchFn, 'client', 'r')).rejects.toMatchObject({
      code: 'unknown',
    });
  });

  it('retries a server error', async () => {
    vi.useFakeTimers();
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({}, 503, { 'Retry-After': '1' }))
      .mockResolvedValueOnce(json(TOKEN));
    const result = refreshSpotifyToken(fetchFn, 'client', 'r');
    await vi.runAllTimersAsync();
    await expect(result).resolves.toMatchObject({ accessToken: 'new-access' });
    vi.useRealTimers();
  });

  it('reports a network failure as network', async () => {
    vi.useFakeTimers();
    const fetchFn = async () => {
      throw new TypeError('Failed to fetch');
    };
    const result = expect(refreshSpotifyToken(fetchFn, 'client', 'r')).rejects.toMatchObject({
      code: 'network',
    });
    await vi.runAllTimersAsync();
    await result;
    vi.useRealTimers();
  });
});

describe('readAuthorizationResult', () => {
  const ok = { state: 's', code: 'c' };

  it('returns the code when the state matches', () => {
    expect(readAuthorizationResult({ type: 'success', params: ok }, 's')).toEqual({
      type: 'code',
      code: 'c',
    });
  });

  it.each(['cancel', 'dismiss', 'locked'])('treats %s as cancelled', (type) => {
    expect(readAuthorizationResult({ type }, 's')).toEqual({ type: 'cancelled' });
  });

  it('treats access_denied as cancelled', () => {
    const params = { state: 's', error: 'access_denied' };
    expect(readAuthorizationResult({ type: 'error', params }, 's')).toEqual({ type: 'cancelled' });
  });

  it.each<{ type: string; params: Record<string, string> }>([
    { type: 'success', params: { ...ok, state: 'other' } },
    { type: 'success', params: { code: 'c' } },
    { type: 'error', params: { state: 'other', error: 'access_denied' } },
    { type: 'error', params: { state: 's', error: 'server_error' } },
    { type: 'success', params: { state: 's' } },
  ])('rejects %j', (result) => {
    expect(readAuthorizationResult(result, 's')).toEqual({ type: 'error' });
  });
});

describe('safeReturnTo', () => {
  it('follows only paths inside the app', () => {
    expect(safeReturnTo('/dev/ui?a=1', '/x')).toBe('/dev/ui?a=1');
    for (const bad of [
      undefined,
      ['/a'],
      'https://evil.test',
      '//evil.test',
      '/\\evil.test',
      'a',
    ]) {
      expect(safeReturnTo(bad, '/x')).toBe('/x');
    }
  });
});
