import {
  type MatchResult,
  ProviderError,
  type ProviderId,
  pickBestMatch,
  THRESHOLDS,
  type Track,
} from '@playlister/core';
import {
  Banner,
  Button,
  Icon,
  interactionStyle,
  radii,
  Sheet,
  SkeletonRow,
  space,
  Text,
  TextField,
  TrackRow,
  useTheme,
} from '@playlister/ui';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { spotifyToken } from '../../auth/spotifyToken';
import { getProvider } from '../../sync/providers';
import { serviceName } from '../job/phaseLabels';
import { artistsOf, type ReviewItem, toCandidate } from './toRowProps';

const DEBOUNCE_MS = 400;

export interface Scored {
  track: Track;
  score: number;
}

type SearchState =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; results: Scored[] }
  | { status: 'error'; message: string };

async function search(
  source: Track,
  target: ProviderId,
  text: string,
  signal: AbortSignal,
): Promise<Scored[]> {
  const provider = getProvider(target);
  const run = () =>
    provider.searchBatch(
      [{ key: 'manual', title: text, artists: [], sourceProvider: source.provider }],
      signal,
    );
  let response: Awaited<ReturnType<typeof run>>;
  try {
    response = await run();
  } catch (error) {
    // A 401 gets one token refresh, as in the sync engine.
    if (!(error instanceof ProviderError) || error.code !== 'auth_expired') throw error;
    spotifyToken.invalidate();
    response = await run();
  }
  const best = pickBestMatch(source, response.results[0]?.candidates ?? []);
  return best.target
    ? [{ track: best.target, score: best.score }, ...best.candidates]
    : best.candidates;
}

/** Searches as the user types. A query that was replaced is cancelled and its reply ignored. */
function useSearch(source: Track, target: ProviderId, text: string) {
  const query = text.trim();
  const [attempt, setAttempt] = useState(0);
  const key = `${attempt} ${query}`;
  const [done, setDone] = useState<{ key: string; state: SearchState }>();

  useEffect(() => {
    const wanted = key.slice(key.indexOf(' ') + 1);
    if (!wanted) return;
    const abort = new AbortController();
    const finish = (state: SearchState) => {
      if (!abort.signal.aborted) setDone({ key, state });
    };
    const timer = setTimeout(() => {
      search(source, target, wanted, abort.signal).then(
        (results) => finish({ status: 'ready', results }),
        (error: unknown) =>
          finish({
            status: 'error',
            message: error instanceof ProviderError ? error.message : 'The search failed.',
          }),
      );
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [key, source, target]);

  const state: SearchState = !query
    ? { status: 'idle' }
    : done?.key === key
      ? done.state
      : { status: 'loading' };
  return { state, retry: () => setAttempt((n) => n + 1) };
}

/** What the picker offers, and which of it is selected. */
export function useAlternatives(item: ReviewItem, target: ProviderId) {
  const [text, setText] = useState('');
  const [selectedKey, setSelectedKey] = useState<string>();
  const { state, retry } = useSearch(item.source, target, text);

  const option = (section: string, entry: Scored) => ({
    ...entry,
    key: `${section}:${entry.track.id}`,
  });
  const match: MatchResult | undefined = item.match;
  const suggested = (match?.candidates ?? []).slice(0, 3).map((e) => option('suggested', e));
  const found = state.status === 'ready' ? state.results.map((e) => option('found', e)) : [];
  // Undefined again once the selected result is no longer on screen.
  const selected = [...suggested, ...found].find((entry) => entry.key === selectedKey);

  return { text, setText, state, retry, suggested, found, selected, select: setSelectedKey };
}

type Option = ReturnType<typeof useAlternatives>['suggested'][number];

export function AlternativesList({
  target,
  picker,
}: {
  target: ProviderId;
  picker: ReturnType<typeof useAlternatives>;
}) {
  const { state, suggested, found, selected } = picker;
  const radios = (options: Option[], label: string) => (
    <View role="radiogroup" aria-label={label}>
      {options.map((entry) => (
        <Radio
          key={entry.key}
          entry={entry}
          checked={entry.key === selected?.key}
          onPress={() => picker.select(entry.key)}
        />
      ))}
    </View>
  );

  return (
    <View style={styles.list} testID="alternatives">
      {suggested.length > 0 ? radios(suggested, 'Alternatives') : null}
      <TextField
        label={`Search ${serviceName(target)}`}
        leadingIcon="search"
        value={picker.text}
        onChangeText={picker.setText}
      />
      {state.status === 'loading' ? (
        <View>
          <SkeletonRow variant="track" />
          <SkeletonRow variant="track" />
          <SkeletonRow variant="track" />
        </View>
      ) : state.status === 'error' ? (
        <Banner
          tone="warning"
          title={state.message}
          action={{ label: 'Try again', onPress: picker.retry }}
        />
      ) : state.status === 'ready' ? (
        found.length > 0 ? (
          radios(found, 'Search results')
        ) : (
          <Text variant="footnote" color="textMuted">
            No results.
          </Text>
        )
      ) : null}
    </View>
  );
}

function Radio({
  entry,
  checked,
  onPress,
}: {
  entry: Option;
  checked: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const { track, score } = entry;
  const candidate = toCandidate(track, score);
  const status = score >= THRESHOLDS.high ? 'matched' : 'low';

  return (
    <Pressable
      role="radio"
      aria-checked={checked}
      accessibilityLabel={`${candidate.title} by ${artistsOf(track)}, ${Math.round(score * 100)} percent`}
      onPress={onPress}
      style={(state) => [styles.radio, interactionStyle(state, theme, { radius: radii.md })]}
    >
      <Icon
        name={checked ? 'check-circle' : 'circle'}
        size={20}
        color={checked ? 'primary' : 'textMuted'}
      />
      <View style={styles.radioTrack}>
        <TrackRow
          title={candidate.title}
          artist={candidate.artist}
          durationMs={track.durationMs}
          status={status}
          confidence={score}
          showConfidence
        />
      </View>
    </Pressable>
  );
}

/** The "Other match…" sheet. Mounted per track, so that nothing carries over to the next one. */
export function AlternativesSheet({
  item,
  target,
  onClose,
  onPick,
}: {
  item: ReviewItem;
  target: ProviderId;
  onClose: () => void;
  onPick: (entry: Scored) => void;
}) {
  const picker = useAlternatives(item, target);
  const { selected } = picker;
  // Mounted only while open, so it starts closed for one frame to get its entry motion.
  const [visible, setVisible] = useState(false);
  useEffect(() => setVisible(true), []);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Choose a match"
      size="tall"
      footer={
        <Button
          label="Use selected"
          fullWidth
          disabled={!selected}
          onPress={() => selected && onPick({ track: selected.track, score: selected.score })}
        />
      }
    >
      <Text variant="footnote" color="textMuted" style={styles.for}>
        For {item.source.title} by {artistsOf(item.source)}
      </Text>
      <AlternativesList target={target} picker={picker} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.md },
  radio: { flexDirection: 'row', alignItems: 'center' },
  // The row brings its own padding, which the titles need more than the edge does on a phone.
  radioTrack: { flex: 1, minWidth: 0, marginRight: -space.md },
  for: { marginBottom: space.md },
});
