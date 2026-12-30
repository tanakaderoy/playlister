import { type ApiErrorBody, ProviderError, type SyncErrorCode } from '@playlister/core';
import { ZodError } from 'zod';
import { corsHeaders } from './cors';
import { createDeadline, type Deadline } from './deadline';

export const STATUS_BY_CODE: Record<SyncErrorCode, number> = {
  invalid_input: 400,
  cookie_invalid: 401,
  auth_invalid: 401,
  auth_expired: 401,
  forbidden: 403,
  not_found: 404,
  rate_limited: 429,
  quota_exceeded: 429,
  backend_unavailable: 502,
  upstream_error: 502,
  timeout: 504,
  network: 502,
  unsupported: 400,
  unknown: 500,
};

export function json(
  body: unknown,
  status = 200,
  headers?: ConstructorParameters<typeof Headers>[0],
): Response {
  const all = new Headers(headers);
  all.set('Content-Type', 'application/json; charset=utf-8');
  all.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(body), { status, headers: all });
}

export function errorResponse(
  code: SyncErrorCode,
  message: string,
  retryAfterMs?: number,
): Response {
  const body: ApiErrorBody = { error: { code, message, retryAfterMs } };
  const headers: Record<string, string> = {};
  if (retryAfterMs) headers['Retry-After'] = String(Math.ceil(retryAfterMs / 1000));
  return json(body, STATUS_BY_CODE[code], headers);
}

function describeError(e: unknown): {
  code: SyncErrorCode;
  message: string;
  retryAfterMs?: number;
} {
  if (e instanceof ZodError) {
    return { code: 'invalid_input', message: e.issues[0]?.message ?? 'Invalid input' };
  }
  if (e instanceof ProviderError) {
    return { code: e.code, message: e.message, retryAfterMs: e.retryAfterMs };
  }
  return { code: 'unknown', message: 'Internal error' };
}

/** Wraps a route with preflight, deadline, CORS, error mapping and one log line per request. */
export function handler(
  route: string,
  fn: (req: Request, ctx: { deadline: Deadline }) => Promise<Response>,
): (req: Request) => Promise<Response> {
  return async (req) => {
    const start = Date.now();
    let code: SyncErrorCode | undefined;
    let res: Response;

    if (req.method === 'OPTIONS') {
      res = new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    } else {
      try {
        res = await fn(req, { deadline: createDeadline() });
      } catch (e) {
        const error = describeError(e);
        code = error.code;
        res = errorResponse(error.code, error.message, error.retryAfterMs);
      }
    }

    // Copied because the headers of a response that came from `fetch` are immutable.
    const headers = new Headers(res.headers);
    for (const [name, value] of Object.entries(corsHeaders(req))) headers.set(name, value);

    // Never add headers, bodies or error messages here: they can carry tokens and cookies.
    console.log(JSON.stringify({ route, status: res.status, ms: Date.now() - start, code }));
    return new Response(res.body, { status: res.status, headers });
  };
}
