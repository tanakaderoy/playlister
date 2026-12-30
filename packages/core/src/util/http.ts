import { errorFromResponse, ProviderError, toProviderError } from '../errors';
import type { ProviderId } from '../model';
import type { ProviderContext } from '../providers/types';
import { withRetry } from './retry';
import type { Throttle } from './throttle';

export interface RequestJsonInit {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  headers?: Record<string, string>;
  body?: unknown; // JSON-encoded when not a string/URLSearchParams
  signal?: AbortSignal;
  timeoutMs?: number; // default 15000
  throttle?: Throttle; // default ctx.throttle
  /**
   * `true` retries every retryable error. `'rate-limited'` retries only 429s, where the request was
   * refused, so a write that may have succeeded is never sent twice. Default: `'rate-limited'` for
   * POST, otherwise `true`. Pass `true` for POSTs that are safe to repeat (search, token refresh).
   */
  retry?: boolean | 'rate-limited';
}

function encodeRequest(init: RequestJsonInit): { headers: Record<string, string>; body?: string } {
  const headers = { ...init.headers };
  const { body } = init;
  if (body === undefined) return { headers };
  if (typeof body === 'string') return { headers, body };

  const form = body instanceof URLSearchParams;
  if (!Object.keys(headers).some((name) => name.toLowerCase() === 'content-type')) {
    headers['Content-Type'] = form
      ? 'application/x-www-form-urlencoded;charset=UTF-8'
      : 'application/json';
  }
  return { headers, body: form ? body.toString() : JSON.stringify(body) };
}

/** The caller's abort as an AbortError, whatever reason it was aborted with. */
function abortError(signal: AbortSignal): unknown {
  const reason: unknown = signal.reason;
  if (reason instanceof Error || reason instanceof DOMException) {
    if (reason.name === 'AbortError') return reason;
  }
  return new DOMException('Aborted', 'AbortError');
}

/** JSON request over the injected `fetch`, with throttling, timeout, error mapping and retry. */
export async function requestJson<T>(
  ctx: ProviderContext,
  provider: ProviderId,
  url: string,
  init: RequestJsonInit = {},
): Promise<T> {
  const { method = 'GET', signal, timeoutMs = 15_000, throttle = ctx.throttle } = init;
  const { retry = method === 'POST' ? 'rate-limited' : true } = init;
  const { headers, body } = encodeRequest(init);

  const attempt = async (): Promise<T> => {
    await throttle.acquire(signal);

    const controller = new AbortController();
    const timeout = new DOMException('timeout', 'TimeoutError');
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(timeout);
    }, timeoutMs);
    const onAbort = () => controller.abort(signal?.reason);
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });

    try {
      // Unbound call: browsers reject `fetch` invoked as a method of another object.
      const { fetch } = ctx;
      const res = await fetch(url, { method, headers, body, signal: controller.signal });
      if (!res.ok) throw await errorFromResponse(res, provider);
      const text = res.status === 204 ? '' : await res.text();
      return (text === '' ? undefined : JSON.parse(text)) as T;
    } catch (e) {
      // Not every fetch rejects with the abort reason, so report our own timeout explicitly.
      throw toProviderError(timedOut ? timeout : e, provider);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  };

  try {
    if (retry === false) return await attempt();
    const shouldRetry =
      retry === 'rate-limited'
        ? (e: unknown) => e instanceof ProviderError && e.code === 'rate_limited'
        : undefined;
    return await withRetry(attempt, { sleep: ctx.sleep, signal, shouldRetry });
  } catch (e) {
    if (signal?.aborted) throw abortError(signal);
    throw e;
  }
}
