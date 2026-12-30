// Pure data and helpers for the status components. No react-native imports, so it stays testable in Node.
import type { FeatherName } from './components/Icon/Icon';
import { percent } from './format';

export type ServiceId = 'spotify' | 'youtubeMusic' | 'appleMusic';

export const SERVICE_META: Record<
  ServiceId,
  { name: string; icon: FeatherName; readOnly: boolean }
> = {
  spotify: { name: 'Spotify', icon: 'disc', readOnly: false },
  youtubeMusic: { name: 'YouTube Music', icon: 'play-circle', readOnly: false },
  appleMusic: { name: 'Apple Music', icon: 'music', readOnly: true },
};

export type MatchStatus =
  'matched' | 'low' | 'notFound' | 'skipped' | 'duplicate' | 'pending' | 'added';

const STATUS_LABELS: Record<MatchStatus, string> = {
  matched: 'Matched',
  added: 'Added',
  low: 'Check',
  notFound: 'Not found',
  skipped: 'Skipped',
  duplicate: 'Already there',
  pending: 'Waiting',
};

/** Maps a core match confidence to a chip status. The thresholds themselves live in core. */
export function statusForConfidence(
  confidence: 'exact' | 'high' | 'medium' | 'none',
): 'matched' | 'low' | 'notFound' {
  if (confidence === 'none') return 'notFound';
  return confidence === 'medium' ? 'low' : 'matched';
}

/** `confidence` is 0–1 and only shown for `matched` and `low`. */
export function chipLabel(status: MatchStatus, confidence?: number): string {
  const label = STATUS_LABELS[status];
  const showsConfidence = status === 'matched' || status === 'low';
  return showsConfidence && confidence !== undefined ? `${label} · ${percent(confidence)}` : label;
}
