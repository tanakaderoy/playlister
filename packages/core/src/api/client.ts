import type { ProviderId } from '../model';
import type { ProviderContext } from '../providers/types';
import { type RequestJsonInit, requestJson } from '../util/http';
import type { Throttle } from '../util/throttle';
import type { ApiRoute } from './types';

export interface CallFunctionInit {
  method?: 'GET' | 'POST';
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  ytCookie?: string | null; // sent as X-YT-Cookie
  signal?: AbortSignal;
  throttle?: Throttle;
  timeoutMs?: number; // default 15000
  /** See `RequestJsonInit.retry`: POSTs that only read must pass `true`. */
  retry?: RequestJsonInit['retry'];
}

function buildUrl(base: string, query: CallFunctionInit['query']): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined) params.append(name, String(value));
  }
  const search = params.toString();
  return search ? `${base}?${search}` : base;
}

/** Calls one of our Netlify functions on behalf of `provider`. */
export function callFunction<T>(
  ctx: ProviderContext,
  provider: ProviderId,
  route: ApiRoute,
  init: CallFunctionInit = {},
): Promise<T> {
  const { query, body, ytCookie, signal, throttle, timeoutMs, retry } = init;
  const { method = body === undefined ? 'GET' : 'POST' } = init;

  return requestJson<T>(ctx, provider, buildUrl(ctx.apiBaseUrl + route, query), {
    method,
    headers: ytCookie ? { 'X-YT-Cookie': ytCookie } : undefined,
    body,
    signal,
    throttle,
    timeoutMs,
    retry,
  });
}
