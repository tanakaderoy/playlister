import { ProviderError } from '@playlister/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createDeadline } from '../lib/deadline';
import { errorResponse, handler } from '../lib/http';

const log = vi.fn();

beforeEach(() => {
  log.mockReset();
  vi.spyOn(console, 'log').mockImplementation(log);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const request = () =>
  new Request('http://127.0.0.1:8888/api/test', {
    method: 'POST',
    headers: { 'X-YT-Cookie': 'secret-cookie' },
    body: 'secret-body',
  });

const throwing = (error: unknown) =>
  handler('test', async () => {
    throw error;
  })(request());

describe('errorResponse', () => {
  it('sets the status and Retry-After', async () => {
    const res = errorResponse('rate_limited', 'x', 30000);

    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('30');
    expect(await res.json()).toEqual({
      error: { code: 'rate_limited', message: 'x', retryAfterMs: 30000 },
    });
  });
});

describe('handler', () => {
  it('maps a zod error to invalid_input', async () => {
    const res = await handler('test', async () => {
      z.string().parse(1);
      return new Response();
    })(request());

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_input' } });
  });

  it('keeps the code of a ProviderError', async () => {
    const res = await throwing(new ProviderError({ code: 'not_found', message: 'Gone' }));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: 'not_found', message: 'Gone' } });
  });

  it('hides unexpected errors', async () => {
    const res = await throwing(new Error('secret-detail'));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { code: 'unknown', message: 'Internal error' } });
  });

  it('logs one line without headers, bodies or messages', async () => {
    await throwing(new ProviderError({ code: 'forbidden', message: 'secret-detail' }));

    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0]?.[0]);
    expect(JSON.parse(line)).toEqual({
      route: 'test',
      status: 403,
      ms: expect.any(Number),
      code: 'forbidden',
    });
    expect(line).not.toContain('secret');
  });
});

describe('createDeadline', () => {
  it('stops with less than 1.5 s left', () => {
    let time = 1000;
    const deadline = createDeadline(8000, () => time);

    expect(deadline.at).toBe(9000);
    time = 7500;
    expect(deadline.shouldStop()).toBe(false);
    time = 7501;
    expect(deadline.remaining()).toBe(1499);
    expect(deadline.shouldStop()).toBe(true);
  });
});
