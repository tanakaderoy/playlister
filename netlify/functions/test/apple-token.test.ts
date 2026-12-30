import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  APPLE_UA,
  clearAppleToken,
  decodeJwtPayload,
  extractBundlePath,
  findWebPlayToken,
  getAppleToken,
} from '../lib/apple-token';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/apple/${name}`, import.meta.url), 'utf8');

const html = fixture('browse.html');
const bundle = fixture('index-bundle.js');

const EXP = 1773000000;
const HOUR_MS = 60 * 60 * 1000;
const BROWSE = 'https://music.apple.com/us/browse';
const NEW = 'https://music.apple.com/us/new';
const BUNDLE = 'https://music.apple.com/assets/index~a1B2c3.js';

/** Serves `pages` by URL; any other URL is a 404. */
const fakeFetch = (pages: Record<string, string>) =>
  vi.fn<typeof fetch>(async (input) => {
    const body = pages[String(input)];
    return body === undefined ? new Response('', { status: 404 }) : new Response(body);
  });

const urls = (fetchMock: ReturnType<typeof fakeFetch>) =>
  fetchMock.mock.calls.map(([input]) => String(input));

const hoursBeforeExpiry = (hours: number) => () => EXP * 1000 - hours * HOUR_MS;

beforeEach(() => {
  clearAppleToken();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('extractBundlePath', () => {
  it('finds the bundle in the page', () => {
    expect(extractBundlePath(html)).toBe('/assets/index~a1B2c3.js');
  });

  it('accepts the index- form', () => {
    expect(extractBundlePath('<script src="/assets/index-Ab_9-z.js"></script>')).toBe(
      '/assets/index-Ab_9-z.js',
    );
  });

  it('returns null when there is no bundle', () => {
    expect(extractBundlePath('<script src="/assets/vendor~a1.js"></script>')).toBeNull();
  });
});

describe('decodeJwtPayload', () => {
  it('returns null for anything that is not a JSON object', () => {
    const encode = (text: string) => `x.${Buffer.from(text).toString('base64url')}.y`;

    expect(decodeJwtPayload('no-dots')).toBeNull();
    expect(decodeJwtPayload(encode('not json'))).toBeNull();
    expect(decodeJwtPayload(encode('42'))).toBeNull();
    expect(decodeJwtPayload(encode('{"iss":"a"}'))).toEqual({ iss: 'a' });
  });
});

describe('findWebPlayToken', () => {
  it('skips tokens of other issuers', () => {
    const found = findWebPlayToken(bundle);

    expect(found?.exp).toBe(EXP);
    expect(decodeJwtPayload(found!.token)?.iss).toBe('AMPWebPlay');
  });

  it('returns null without a web-player token', () => {
    expect(findWebPlayToken('const a = 1;')).toBeNull();
  });
});

describe('getAppleToken', () => {
  const token = findWebPlayToken(bundle)!.token;
  const working = () => fakeFetch({ [BROWSE]: html, [BUNDLE]: bundle });

  it('scrapes once, then serves the cache', async () => {
    const fetchMock = working();
    const deps = { fetch: fetchMock, now: hoursBeforeExpiry(48) };

    expect(await getAppleToken(deps)).toBe(token);
    expect(urls(fetchMock)).toEqual([BROWSE, BUNDLE]);
    expect(fetchMock.mock.calls.map(([, init]) => init?.headers)).toEqual([
      { 'User-Agent': APPLE_UA },
      { 'User-Agent': APPLE_UA },
    ]);

    expect(await getAppleToken(deps)).toBe(token);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uses the global fetch by default', async () => {
    const fetchMock = working();
    vi.stubGlobal('fetch', fetchMock);

    expect(await getAppleToken({ now: hoursBeforeExpiry(48) })).toBe(token);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('scrapes again within 24 h of expiry', async () => {
    const fetchMock = working();
    await getAppleToken({ fetch: fetchMock, now: hoursBeforeExpiry(48) });
    await getAppleToken({ fetch: fetchMock, now: hoursBeforeExpiry(23) });

    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('scrapes again when forced or cleared', async () => {
    const fetchMock = working();
    const deps = { fetch: fetchMock, now: hoursBeforeExpiry(48) };
    await getAppleToken(deps);
    await getAppleToken({ ...deps, force: true });
    expect(fetchMock).toHaveBeenCalledTimes(4);

    clearAppleToken();
    await getAppleToken(deps);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('falls back to /us/new when /us/browse has no bundle', async () => {
    const fetchMock = fakeFetch({ [BROWSE]: '<html></html>', [NEW]: html, [BUNDLE]: bundle });

    expect(await getAppleToken({ fetch: fetchMock })).toBe(token);
    expect(urls(fetchMock)).toEqual([BROWSE, NEW, BUNDLE]);
  });

  it('reports backend_unavailable when both pages fail', async () => {
    const fetchMock = fakeFetch({ [BROWSE]: '<html></html>' });

    await expect(getAppleToken({ fetch: fetchMock })).rejects.toMatchObject({
      code: 'backend_unavailable',
      provider: 'apple-music',
      message: 'Apple Music token not found',
    });
    expect(urls(fetchMock)).toEqual([BROWSE, NEW]);
  });

  it('reports upstream_error on a network failure', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'));

    await expect(getAppleToken({ fetch: fetchMock })).rejects.toMatchObject({
      code: 'upstream_error',
      provider: 'apple-music',
    });
  });
});
