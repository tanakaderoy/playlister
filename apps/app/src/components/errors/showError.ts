import { type ErrorDetails, errorDetails, ProviderError } from '@playlister/core';
import type { ToastApi } from '@playlister/ui';
import { router } from 'expo-router';
import { create } from 'zustand';
import { useConnections } from '../../state/connections';
import { serviceName } from '../job/phaseLabels';

const UNKNOWN = 'Something went wrong. Try again.';
// Nothing retries what these toasts report, so they ask the user to (#62).
const OFFLINE = "You're offline. Try again when you're back. Nothing was lost.";
const SLOW_DOWN = 'The service asked us to slow down. Try again in a moment.';
const GONE = "We couldn't find that playlist. It may have been deleted or made private.";

/** What `fetch` itself throws in the browsers and on Android. */
const FETCH_FAILED = /failed to fetch|network request failed|networkerror|load failed/i;

export interface ShowErrorOptions {
  /** What was being done, such as "Couldn't save that setting. Try again." */
  message?: string;
  /** For a missing or refused sign-in, when the default text does not say what it is needed for. */
  signIn?: (expired: boolean) => string;
  /** Where connecting from the toast leads back to. */
  returnTo?: string;
}

/** The details sheet's content. Kept while the sheet closes. */
export const useErrorDetails = create<{ details?: ErrorDetails; open: boolean }>()(() => ({
  open: false,
}));

export function openErrorDetails(error: unknown): void {
  useErrorDetails.setState({ details: errorDetails(error), open: true });
}

const isAbort = (error: unknown) => error instanceof Error && error.name === 'AbortError';

function codeOf(error: unknown) {
  if (error instanceof ProviderError) return error.code;
  return error instanceof TypeError && FETCH_FAILED.test(error.message) ? 'network' : 'unknown';
}

/** Messages that core writes for the user, such as a busy target. Those of a service are not. */
const isOurOwn = (error: ProviderError) =>
  error.status === undefined && (error.code === 'invalid_input' || error.code === 'unsupported');

/** The text for an error, for places that show it inline. */
export function errorText(error: unknown, fallback = UNKNOWN): string {
  switch (codeOf(error)) {
    case 'network':
      return OFFLINE;
    case 'rate_limited':
      return SLOW_DOWN;
    case 'not_found':
      return GONE;
    default:
      return error instanceof ProviderError && isOurOwn(error) ? error.message : fallback;
  }
}

/** A toast for anything a `catch` got. Unknown errors can be opened for their details. */
export function showError(error: unknown, toast: ToastApi, options: ShowErrorOptions = {}): void {
  if (isAbort(error)) return;
  const code = codeOf(error);
  const show = (message: string, action?: { label: string; onPress: () => void }) =>
    toast.show({ message, tone: 'danger', action });

  if (error instanceof ProviderError && (code === 'auth_invalid' || code === 'auth_expired')) {
    const expired = useConnections.getState().spotify.status === 'expired';
    const service = serviceName(error.provider ?? 'spotify');
    const fallback = expired ? `Your ${service} sign-in expired.` : `Connect ${service} first.`;
    const { returnTo } = options;
    show(options.signIn?.(expired) ?? fallback, {
      label: expired ? 'Reconnect' : 'Connect',
      onPress: () =>
        router.push(
          returnTo
            ? `/settings/connections?returnTo=${encodeURIComponent(returnTo)}`
            : '/settings/connections',
        ),
    });
    return;
  }

  const text = errorText(error, '');
  if (text) show(text);
  else {
    show(options.message ?? UNKNOWN, {
      label: 'Details',
      onPress: () => openErrorDetails(error),
    });
  }
}
