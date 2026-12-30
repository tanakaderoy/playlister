// Text logic for ServiceConnectCard, PlaylistRow and TrackRow (docs/design/components.md).
import { formatCount, formatTrackDuration } from './format';
import { chipLabel, type MatchStatus, SERVICE_META, type ServiceId } from './status';

export type ConnectionState =
  | { status: 'disconnected' }
  | { status: 'connecting' }
  | { status: 'connected'; accountLabel: string; method?: 'cookie' | 'google' | 'oauth' }
  | { status: 'expired'; accountLabel?: string }
  | { status: 'error'; message: string };

const METHOD_LABELS = { cookie: 'cookie', google: 'Google', oauth: 'Spotify sign-in' } as const;

export function connectedAs(accountLabel: string, method?: keyof typeof METHOD_LABELS): string {
  const via = method ? ` · via ${METHOD_LABELS[method]}` : '';
  return `Connected as ${accountLabel}${via}`;
}

/** An unknown `trackCount` is left out, not shown as 0. */
export function playlistMeta(trackCount?: number, owner?: string): string {
  const tracks =
    trackCount === undefined
      ? undefined
      : `${formatCount(trackCount)} ${trackCount === 1 ? 'track' : 'tracks'}`;
  return [tracks, owner].filter(Boolean).join(' · ');
}

export function playlistLabel(
  name: string,
  trackCount: number | undefined,
  service: ServiceId,
  badge?: string,
  owner?: string,
): string {
  const label = [name, playlistMeta(trackCount), owner, SERVICE_META[service].name]
    .filter(Boolean)
    .join(', ');
  return badge ? `${label}, ${badge}` : label;
}

export function trackSubtitle(artist: string, durationMs?: number): string {
  const duration = formatTrackDuration(durationMs);
  return duration ? `${artist} · ${duration}` : artist;
}

/** `confidence` is included only when the row shows it. */
export function trackLabel(
  title: string,
  artist: string,
  status?: MatchStatus,
  confidence?: number,
): string {
  const label = `${title} by ${artist}`;
  return status ? `${label}, ${chipLabel(status, confidence)}` : label;
}
