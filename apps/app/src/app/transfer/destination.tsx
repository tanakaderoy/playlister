import {
  isSourcePlaylist,
  normalizePlaylistName,
  type Playlist,
  type ProviderId,
} from '@playlister/core';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  formatCount,
  Icon,
  PlaylistRow,
  radii,
  SERVICE_META,
  Sheet,
  SkeletonRow,
  space,
  Text,
  TextField,
  useTheme,
} from '@playlister/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { toServiceId } from '../../lib/services';
import { useConnections } from '../../state/connections';
import { type TransferDraft, useTransferDraft } from '../../transfer/draft';
import { useExistingCopy } from '../../transfer/useExistingCopy';
import { useListedCount } from '../../transfer/useListedCount';
import { usePlaylists } from '../../transfer/usePlaylists';
import { WizardScreen } from '../../transfer/WizardScreen';

const TITLE = 'Where should it go?';

type Kind = NonNullable<TransferDraft['destination']>['kind'];

const trackLabel = (count: number) => (count === 1 ? '1 track' : `${formatCount(count)} tracks`);

export default function DestinationScreen() {
  const { draft } = useTransferDraft();
  const { sourceProvider, sourcePlaylist, targetProvider } = draft;
  // `WizardScreen` redirects to the missing step right after this render.
  if (!sourceProvider || !sourcePlaylist || !targetProvider) {
    return (
      <WizardScreen step={4} title={TITLE}>
        {null}
      </WizardScreen>
    );
  }
  return (
    <DestinationStep
      // A different source or target starts over, so no earlier choice survives.
      key={`${sourceProvider}:${sourcePlaylist.id}:${targetProvider}`}
      sourceProvider={sourceProvider}
      sourcePlaylist={sourcePlaylist}
      targetProvider={targetProvider}
    />
  );
}

function DestinationStep({
  sourceProvider,
  sourcePlaylist,
  targetProvider,
}: {
  sourceProvider: ProviderId;
  sourcePlaylist: Playlist;
  targetProvider: ProviderId;
}) {
  const router = useRouter();
  const { draft, update } = useTransferDraft();
  const spotify = useConnections((state) => state.spotify.status);
  const connection = targetProvider === 'spotify' ? spotify : 'connected';
  const connected = connection === 'connected';
  const source = {
    provider: sourceProvider,
    playlistId: sourcePlaylist.id,
    name: sourcePlaylist.name,
  };
  const copy = useExistingCopy(source, targetProvider, connected);
  const sameService = sourceProvider === targetProvider;
  const targetName = SERVICE_META[toServiceId(targetProvider)].name;

  const saved = draft.destination;
  const [kind, setKind] = useState<Kind | undefined>(saved?.kind);
  const [picked, setPicked] = useState(saved?.kind === 'existing' ? saved.playlist : undefined);
  const [name, setName] = useState(
    saved?.kind === 'create'
      ? saved.name
      : sameService
        ? `${sourcePlaylist.name} (copy)`
        : sourcePlaylist.name,
  );
  const [picking, setPicking] = useState(false);

  const existing = copy.status === 'ready' ? copy.existing : undefined;
  const listedCount = useListedCount(targetProvider);
  const existingCount = existing && listedCount(existing);
  const pickedCount = picked && listedCount(picked);
  const fallback: Kind = existing ? 'update' : 'create';
  const choice =
    !kind || (kind === 'update' && !existing) || (kind === 'existing' && !picked) ? fallback : kind;

  function nameError() {
    if (copy.status !== 'ready') return undefined;
    const wanted = normalizePlaylistName(name);
    if (!wanted) return 'Enter a name.';
    const taken = [existing, ...copy.byName, sameService ? sourcePlaylist : undefined];
    if (taken.some((other) => other && normalizePlaylistName(other.name) === wanted)) {
      return 'A playlist with this name already exists. Choose Update or use a different name.';
    }
    return undefined;
  }
  const error = choice === 'create' ? nameError() : undefined;
  const ready = connected && copy.status === 'ready' && !error;

  function destination(): TransferDraft['destination'] {
    if (choice === 'update' && existing) return { kind: 'update', playlist: existing };
    if (choice === 'existing' && picked) return { kind: 'existing', playlist: picked };
    return { kind: 'create', name: name.trim() };
  }

  function next() {
    update({ destination: destination() });
    router.push('/transfer/confirm');
  }

  const connect = () => router.push('/settings/connections?returnTo=/transfer/destination');

  function content() {
    if (!connected) {
      const expired = connection === 'expired';
      return (
        <EmptyState
          icon={expired ? 'alert-circle' : 'link'}
          title={expired ? `Reconnect ${targetName}` : `${targetName} isn't connected`}
          body={expired ? `Your ${targetName} sign-in expired.` : 'Connect it to go on.'}
          action={{ label: expired ? 'Reconnect' : `Connect ${targetName}`, onPress: connect }}
        />
      );
    }
    if (copy.status === 'loading') {
      return (
        <>
          <Text variant="footnote" color="textMuted">
            {`Checking ${targetName} for an existing copy…`}
          </Text>
          <SkeletonRow variant="card" />
        </>
      );
    }
    if (copy.status === 'error') {
      return (
        <Banner
          tone="danger"
          title={`Couldn't check ${targetName} for an existing copy`}
          body="Nothing has been copied. Try again to continue."
          action={{ label: 'Try again', onPress: copy.retry }}
        />
      );
    }
    return (
      <>
        {existing ? (
          <Banner
            tone="success"
            title={`Found on ${targetName}`}
            body={`"${existing.name}" already exists${
              existingCount === undefined ? '' : ` (${trackLabel(existingCount)})`
            }. We'll add only what's missing.`}
          />
        ) : null}
        <View role="radiogroup" aria-label="Destination" style={styles.choices}>
          {existing ? (
            <Choice
              title={`Update "${existing.name}"`}
              chip="RECOMMENDED"
              body="Adds missing tracks. Keeps your order."
              selected={choice === 'update'}
              onPress={() => setKind('update')}
            />
          ) : null}
          <Choice
            title="Create a new playlist"
            body="Make a fresh copy."
            selected={choice === 'create'}
            onPress={() => setKind('create')}
          />
          {choice === 'create' ? (
            <TextField label="Name" value={name} onChangeText={setName} errorText={error} />
          ) : null}
          <Choice
            title="Pick another existing playlist ›"
            body={
              choice === 'existing' && picked
                ? `"${picked.name}"${
                    pickedCount === undefined ? '' : ` · ${trackLabel(pickedCount)}`
                  }`
                : undefined
            }
            selected={choice === 'existing'}
            onPress={() => setPicking(true)}
          />
        </View>
        {picking ? (
          <PlaylistPicker
            source={source}
            target={targetProvider}
            initial={choice === 'existing' ? picked : undefined}
            onClose={() => setPicking(false)}
            onPick={(playlist) => {
              setPicked(playlist);
              setKind('existing');
              setPicking(false);
            }}
          />
        ) : null}
      </>
    );
  }

  return (
    <WizardScreen
      step={4}
      title={TITLE}
      bottomBar={<Button label="Next" disabled={!ready} onPress={next} />}
    >
      {content()}
    </WizardScreen>
  );
}

/** One of the three radio cards. */
function Choice({
  title,
  chip,
  body,
  selected,
  onPress,
}: {
  title: string;
  chip?: string;
  body?: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();

  return (
    <Card
      role="radio"
      selected={selected}
      onPress={onPress}
      accessibilityLabel={[title, chip?.toLowerCase(), body].filter(Boolean).join(', ')}
    >
      <View style={styles.choice}>
        <View style={styles.choiceText}>
          <View style={styles.titleLine}>
            <Text variant="bodyStrong" style={styles.title}>
              {title}
            </Text>
            {chip ? (
              <View style={[styles.chip, { backgroundColor: colors.primarySoft }]}>
                <Text variant="caption" color="onPrimarySoft">
                  {chip}
                </Text>
              </View>
            ) : null}
          </View>
          {body ? (
            <Text variant="footnote" color="textMuted">
              {body}
            </Text>
          ) : null}
        </View>
        {/* Keeps its width when empty, so that selecting does not move the text. */}
        <View style={styles.check}>
          {selected ? <Icon name="check-circle" size={24} color="primary" /> : null}
        </View>
      </View>
    </Card>
  );
}

/** The sheet of the target's editable playlists, without the source itself. */
function PlaylistPicker({
  source,
  target,
  initial,
  onClose,
  onPick,
}: {
  source: { provider: ProviderId; playlistId: string };
  target: ProviderId;
  initial?: Playlist;
  onClose: () => void;
  onPick: (playlist: Playlist) => void;
}) {
  const { status, playlists, retry } = usePlaylists(target);
  const listedCount = useListedCount(target);
  const [selected, setSelected] = useState(initial?.id);
  const choices = playlists.filter(
    (playlist) => playlist.isOwned && !isSourcePlaylist(source, target, playlist.id),
  );
  const chosen = choices.find((playlist) => playlist.id === selected);

  function content() {
    if (status === 'loading') {
      return [1, 2, 3, 4].map((row) => <SkeletonRow key={row} variant="playlist" />);
    }
    if (status === 'error') {
      return (
        <EmptyState
          icon="alert-triangle"
          title="Couldn't load your playlists"
          action={{ label: 'Try again', onPress: retry }}
        />
      );
    }
    if (choices.length === 0) {
      return <EmptyState icon="list" title="No other playlists you can edit" />;
    }
    return (
      <View role="radiogroup" aria-label="Your playlists">
        {choices.map((playlist) => (
          <PlaylistRow
            key={playlist.id}
            role="radio"
            name={playlist.name}
            trackCount={listedCount({ ...playlist, trackCount: playlist.trackCount ?? 0 })}
            service={toServiceId(target)}
            artworkUrl={playlist.imageUrl}
            selected={playlist.id === selected}
            onPress={() => setSelected(playlist.id)}
          />
        ))}
      </View>
    );
  }

  return (
    <Sheet
      visible
      onClose={onClose}
      title="Choose a playlist"
      size="tall"
      footer={
        <Button
          label="Use selected"
          disabled={!chosen}
          onPress={() => chosen && onPick(chosen)}
          fullWidth
        />
      }
    >
      {content()}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  choices: { gap: space.md },
  choice: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  choiceText: { flex: 1, minWidth: 0, gap: space.xxs },
  titleLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  title: { flexShrink: 1 },
  chip: { paddingHorizontal: space.sm, paddingVertical: space.xxs, borderRadius: radii.pill },
  check: { width: 24 },
});
