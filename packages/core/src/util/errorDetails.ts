import { ProviderError, type SyncErrorCode } from '../errors';
import type { ProviderId } from '../model';

/** What may be shown and copied about an error. Holds no secrets. */
export interface ErrorDetails {
  code: SyncErrorCode;
  provider?: ProviderId;
  status?: number;
  message: string;
}

const MAX_LENGTH = 500;
const HIDDEN = '[hidden]';

const RULES: [RegExp, string][] = [
  // A URL keeps its host and path: query, fragment and sign-in part can all carry credentials.
  [/\b([a-z][a-z0-9+.-]*:\/\/)(?:[^\s/?#"'<>]*@)?([^\s?#"'<>]*)(?:[?#][^\s"'<>]*)?/gi, '$1$2'],
  // The same for a bare path.
  [/[?#][^\s"'<>?#]*=[^\s"'<>]*/g, ''],
  [/\b(bearer|basic|sapisidhash)\s+[^\s"',;]+/gi, `$1 ${HIDDEN}`],
  // A Cookie header holds several secrets, so the rest of its line goes.
  [/\b((?:set-)?cookie["']?\s*[:=]\s*).+/gi, `$1${HIDDEN}`],
  [
    /\b((?:access_?token|refresh_?token|id_?token|token|code_?verifier|code|client_?secret|password|authorization|[a-z0-9_-]*(?:sapisid|sid))["']?\s*[:=]\s*["']?)(?!\[)[^\s"',;&}]+/gi,
    `$1${HIDDEN}`,
  ],
  // Anything else long and random enough to be a key.
  [/(?<![\w.~+/=-])(?=[\w.~+/=-]*\d)(?=[\w.~+=-]*[a-z])[\w.~+=-]{32,}/gi, HIDDEN],
];

export function redactSecrets(text: string): string {
  const clean = RULES.reduce((out, [pattern, by]) => out.replace(pattern, by), text);
  return clean.length > MAX_LENGTH ? `${clean.slice(0, MAX_LENGTH)}…` : clean;
}

/** Takes anything that was thrown, or the error stored on a job. */
export function errorDetails(error: unknown): ErrorDetails {
  const known = isErrorInfo(error) ? error : undefined;
  const message =
    known?.message ?? (error instanceof Error ? `${error.name}: ${error.message}` : String(error));
  return {
    code: known?.code ?? 'unknown',
    provider: known?.provider,
    status: known?.status,
    message: redactSecrets(message),
  };
}

function isErrorInfo(error: unknown): error is Omit<ErrorDetails, 'message'> & { message: string } {
  if (error instanceof ProviderError) return true;
  // A stored `SyncErrorInfo` is a plain object; `DOMException` also has a `code`, a number.
  if (typeof error !== 'object' || error === null || error instanceof Error) return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return typeof code === 'string' && typeof message === 'string';
}
