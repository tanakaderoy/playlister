import { describe, expect, it } from 'vitest';
import { errorFromResponse, type SyncErrorCode, toProviderError } from './errors';

interface Case {
  status: number;
  body: string;
  headers?: Record<string, string>;
  code: SyncErrorCode;
  retryable?: boolean;
  retryAfterMs?: number;
  message?: string;
}

const cases: Case[] = [
  {
    status: 429,
    body: '{"error":{"status":429,"message":"x"}}',
    headers: { 'Retry-After': '3' },
    code: 'rate_limited',
    retryable: true,
    retryAfterMs: 3000,
  },
  {
    status: 429,
    body: '{"error":{"status":429,"reason":"QUOTA_EXCEEDED"}}',
    code: 'quota_exceeded',
    retryable: false,
  },
  {
    status: 403,
    body: '{"error":{"code":403,"errors":[{"reason":"quotaExceeded"}]}}',
    code: 'quota_exceeded',
  },
  {
    status: 403,
    body: '{"error":{"code":403,"errors":[{"reason":"rateLimitExceeded"}]}}',
    code: 'rate_limited',
    retryable: true,
  },
  {
    status: 403,
    body: '{"error":{"status":403,"message":"User not registered"}}',
    code: 'forbidden',
    retryable: false,
  },
  { status: 401, body: '{}', code: 'auth_expired' },
  { status: 404, body: 'not json', code: 'not_found', message: 'HTTP 404' },
  {
    status: 502,
    body: '{"error":{"code":"backend_unavailable","message":"parse"}}',
    code: 'backend_unavailable',
    retryable: false,
  },
  { status: 503, body: '', code: 'upstream_error', retryable: true },
  {
    status: 400,
    body: '{"error":{"code":"invalid_input","message":"bad"}}',
    code: 'invalid_input',
    message: 'bad',
  },
];

describe('errorFromResponse', () => {
  it.each(cases)('maps $status $body to $code', async (c) => {
    const res = new Response(c.body, { status: c.status, headers: c.headers });
    const error = await errorFromResponse(res, 'spotify');

    expect(error.code).toBe(c.code);
    expect(error.status).toBe(c.status);
    expect(error.provider).toBe('spotify');
    if (c.retryable !== undefined) expect(error.retryable).toBe(c.retryable);
    if (c.retryAfterMs !== undefined) expect(error.retryAfterMs).toBe(c.retryAfterMs);
    if (c.message !== undefined) expect(error.message).toBe(c.message);
  });
});

describe('toProviderError', () => {
  it('maps a fetch TypeError to network', () => {
    expect(toProviderError(new TypeError('Failed to fetch'), 'spotify').code).toBe('network');
  });

  it('rethrows aborts', () => {
    const abortErr = new DOMException('Aborted', 'AbortError');
    expect(() => toProviderError(abortErr, 'spotify')).toThrow(abortErr);
  });
});
