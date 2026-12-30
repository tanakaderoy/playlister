import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import health, { config } from '../handlers/health.mjs';

const URL = 'http://127.0.0.1:8888/api/health';

const preflight = (origin: string) =>
  health(new Request(URL, { method: 'OPTIONS', headers: { Origin: origin } }));

beforeEach(() => {
  vi.stubEnv('COMMIT_REF', undefined);
  vi.stubEnv('ALLOWED_ORIGINS', undefined);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('health', () => {
  it('answers GET with the version', async () => {
    const res = await health(new Request(URL));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, version: 'dev' });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(config.path).toBe('/api/health');
  });

  it('reports the deployed commit', async () => {
    vi.stubEnv('COMMIT_REF', 'abc123');

    const res = await health(new Request(URL));

    expect(await res.json()).toEqual({ ok: true, version: 'abc123' });
  });

  it('answers a preflight from an allowed origin', async () => {
    const res = await preflight('http://127.0.0.1:8081');

    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://127.0.0.1:8081');
    expect(res.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type, X-YT-Cookie');
    expect(res.headers.get('Vary')).toBe('Origin');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('does not allow other origins', async () => {
    const res = await preflight('https://evil.example');

    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(res.headers.get('Vary')).toBe('Origin');
  });

  it('takes the allowed origins from the environment', async () => {
    vi.stubEnv('ALLOWED_ORIGINS', 'https://a.example, https://b.example');

    const allowed = await preflight('https://b.example');
    const refused = await preflight('http://127.0.0.1:8081');

    expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe('https://b.example');
    expect(refused.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});
