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

export function playlistMeta(trackCount: number, owner?: string): string {
  const tracks = `${formatCount(trackCount)} ${trackCount === 1 ? 'track' : 'tracks'}`;
  return owner ? `${tracks} · ${owner}` : tracks;
}

export function playlistLabel(
  name: string,
  trackCount: number,
  service: ServiceId,
  badge?: string,
): string {
  const label = `${name}, ${playlistMeta(trackCount)}, ${SERVICE_META[service].name}`;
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
