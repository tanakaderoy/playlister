import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProviderContext } from '../providers/types';
import { requestJson } from './http';
import { Throttle } from './throttle';

const URL_ = 'https://example.test/items';

const noSleep = async () => {};

function setup(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const res of responses) fetch.mockResolvedValueOnce(res);
  const ctx: ProviderContext = {
    fetch,
    apiBaseUrl: '',
    now: () => 0,
    sleep: noSleep,
    throttle: new Throttle({ ratePerSec: 1, burst: 100, now: () => 0, sleep: noSleep }),
  };
  return { ctx, fetch };
}

/** A fetch that only settles when its signal aborts, rejecting with a bare AbortError. */
const hangingFetch: typeof globalThis.fetch = (_url, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () =>
      reject(new DOMException('Aborted', 'AbortError')),
    );
  });

describe('requestJson', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('parses a 200 JSON body', async () => {
    const { ctx, fetch } = setup(Response.json({ a: 1 }));
    await expect(requestJson(ctx, 'spotify', URL_)).resolves.toEqual({ a: 1 });
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ method: 'GET', headers: {} });
  });

  it.each([
    ['204', new Response(null, { status: 204 })],
    ['an empty 200', new Response('', { status: 200 })],
  ])('returns undefined for %s', async (_name, res) => {
    const { ctx } = setup(res);
    await expect(requestJson(ctx, 'spotify', URL_)).resolves.toBeUndefined();
  });

  it('retries a 503', async () => {
    const { ctx, fetch } = setup(new Response('', { status: 503 }), Response.json({ ok: true }));
    await expect(requestJson(ctx, 'spotify', URL_)).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('does not retry when retry is false', async () => {
    const { ctx, fetch } = setup(new Response('', { status: 503 }));
    await expect(requestJson(ctx, 'spotify', URL_, { retry: false })).rejects.toMatchObject({
      code: 'upstream_error',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a 503', () => Promise.resolve(new Response('', { status: 503 })), 'upstream_error'],
    ['a lost connection', () => Promise.reject(new TypeError('Failed to fetch')), 'network'],
  ])('does not resend a POST after %s, which may have succeeded', async (_name, respond, code) => {
    const { ctx, fetch } = setup();
    fetch.mockImplementation(respond);
    await expect(requestJson(ctx, 'spotify', URL_, { method: 'POST' })).rejects.toMatchObject({
      code,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('retries a rate-limited POST', async () => {
    const { ctx, fetch } = setup(new Response('', { status: 429 }), Response.json({ ok: true }));
    await expect(requestJson(ctx, 'spotify', URL_, { method: 'POST' })).resolves.toEqual({
      ok: true,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('retries a 503 POST when retry is true', async () => {
    const { ctx, fetch } = setup(new Response('', { status: 503 }), Response.json({ ok: true }));
    await requestJson(ctx, 'spotify', URL_, { method: 'POST', retry: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('throws not_found for a 404 after one call', async () => {
    const { ctx, fetch } = setup(new Response('{}', { status: 404 }));
    await expect(requestJson(ctx, 'spotify', URL_)).rejects.toMatchObject({
      code: 'not_found',
      provider: 'spotify',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('sends an object body as JSON', async () => {
    const { ctx, fetch } = setup(Response.json({}));
    await requestJson(ctx, 'spotify', URL_, { method: 'POST', body: { name: 'x' } });
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"name":"x"}',
    });
  });

  it('sends URLSearchParams form-encoded', async () => {
    const { ctx, fetch } = setup(Response.json({}));
    const body = new URLSearchParams({ grant_type: 'refresh_token' });
    await requestJson(ctx, 'spotify', URL_, { method: 'POST', body });
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: 'grant_type=refresh_token',
    });
  });

  it('keeps a content type set by the caller', async () => {
    const { ctx, fetch } = setup(Response.json({}));
    const headers = { 'content-type': 'text/plain' };
    await requestJson(ctx, 'spotify', URL_, { method: 'PUT', headers, body: { a: 1 } });
    expect(fetch.mock.calls[0]?.[1]?.headers).toEqual(headers);
  });

  it('rejects with AbortError when the caller aborts mid-request', async () => {
    const { ctx } = setup();
    ctx.fetch = vi.fn(hangingFetch);
    const controller = new AbortController();
    const request = requestJson(ctx, 'spotify', URL_, { signal: controller.signal });
    await vi.waitFor(() => expect(ctx.fetch).toHaveBeenCalled());
    controller.abort();

    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    expect(ctx.fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects with AbortError without fetching when already aborted', async () => {
    const { ctx, fetch } = setup();
    const signal = AbortSignal.abort('paused');
    await expect(requestJson(ctx, 'spotify', URL_, { signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('maps its own timeout to a timeout error', async () => {
    vi.useFakeTimers();
    const { ctx } = setup();
    ctx.fetch = hangingFetch;
    const result = expect(
      requestJson(ctx, 'spotify', URL_, { retry: false, timeoutMs: 100 }),
    ).rejects.toMatchObject({ code: 'timeout', retryable: true });

    await vi.advanceTimersByTimeAsync(100);
    await result;
  });

  it('maps a fetch failure to network', async () => {
    const { ctx, fetch } = setup();
    fetch.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(requestJson(ctx, 'spotify', URL_)).rejects.toMatchObject({ code: 'network' });
    expect(fetch).toHaveBeenCalledTimes(5);
  });
});
