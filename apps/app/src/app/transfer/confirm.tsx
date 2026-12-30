import {
  isSourcePlaylist,
  ProviderError,
  type SyncOptions,
  type SyncTarget,
} from '@playlister/core';
import {
  Button,
  Card,
  formatCount,
  formatEta,
  Icon,
  ListRow,
  SERVICE_META,
  SectionHeading,
  ServiceBadge,
  Switch,
  space,
  Text,
  useToast,
} from '@playlister/ui';
import { type Href, useNavigation } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { showError } from '../../components/errors/showError';
import { toServiceId } from '../../lib/services';
import { useConnections } from '../../state/connections';
import { useSettings } from '../../state/settings';
import { createAndStartJob } from '../../sync/createAndStartJob';
import { getProvider } from '../../sync/providers';
import { currentDraft, useTransferDraft } from '../../transfer/draft';
import { estimateSeconds } from '../../transfer/estimate';
import { whyCannotRun } from '../../transfer/runningTransfer';
import { useListedCount } from '../../transfer/useListedCount';
import { signedInCall } from '../../transfer/usePlaylists';
import { WizardScreen } from '../../transfer/WizardScreen';

const SUFFIX = { update: 'update', create: 'new', existing: 'existing' } as const;

/** Why the chosen playlist cannot be written to. The message is for the user. */
class TargetRefused extends Error {}

/** Outside React, so that a second copy of this screen cannot start the same transfer. */
let starting = false;

export default function ConfirmTransferScreen() {
  const navigation = useNavigation();
  const toast = useToast();
  const { draft } = useTransferDraft();
  const settings = useSettings((state) => state.settings);
  const spotify = useConnections((state) => state.spotify.status);
  const [removeDuplicates, setRemoveDuplicates] = useState(false);
  const [review, setReview] = useState(settings.reviewUncertain);
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<Href>();
  const listedCount = useListedCount(draft.sourceProvider ?? 'spotify');
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const { sourceProvider, sourcePlaylist, sourceUrl, targetProvider, destination } = draft;
  // `WizardScreen` redirects to the missing step right after this render.
  if (!sourceProvider || !sourcePlaylist || !targetProvider || !destination) {
    return (
      <WizardScreen step={5} title="Ready to copy" openAfterClose={job}>
        {null}
      </WizardScreen>
    );
  }

  const creating = destination.kind === 'create';
  const targetName = creating ? destination.name : destination.playlist.name;
  const count = listedCount(sourcePlaylist);
  const source = {
    provider: sourceProvider,
    playlistId: sourcePlaylist.id,
    name: sourcePlaylist.name,
  };
  // Built from the same draft as the text above, so it is the playlist that is shown.
  const target: SyncTarget = creating
    ? { provider: targetProvider, name: targetName, create: true, resolvedBy: 'user' }
    : {
        provider: targetProvider,
        playlistId: destination.playlist.id,
        name: targetName,
        create: false,
        resolvedBy: 'user',
      };
  const options: SyncOptions = {
    removeDuplicates: !creating && removeDuplicates,
    reviewBeforeApply: review,
    aggressiveDedupe: settings.aggressiveDedupe,
  };
  const connected = targetProvider !== 'spotify' || spotify === 'connected';

  /** A chosen playlist is checked before the job exists, so that the user can still pick another. */
  async function checkTarget(playlistId: string) {
    const provider = getProvider(target.provider);
    const playlist = await signedInCall(provider, () =>
      provider.getPlaylist({ provider: target.provider, id: playlistId }),
    ).catch((cause: unknown) => {
      // A provider's own message can be as bare as "HTTP 404".
      if (!(cause instanceof ProviderError) || cause.code.startsWith('auth_')) throw cause;
      const service = SERVICE_META[toServiceId(target.provider)].name;
      throw new TargetRefused(
        cause.code === 'not_found'
          ? `Couldn't find "${target.name}". Go back and choose another.`
          : `Couldn't check "${target.name}" on ${service}. Try again.`,
      );
    });
    if (!playlist.isOwned || isSourcePlaylist(source, target.provider, playlist.id)) {
      throw new TargetRefused(`You can't edit "${target.name}". Go back and choose another.`);
    }
  }

  async function start() {
    if (starting) return;
    starting = true;
    setBusy(true);
    const confirmed = draft;
    // Going back or cancelling while this waits calls the transfer off.
    const calledOff = () =>
      !mounted.current || !navigation.isFocused() || currentDraft() !== confirmed;
    let started = false;
    try {
      if (target.playlistId) await checkTarget(target.playlistId);
      if (calledOff()) return;
      const blocked = await whyCannotRun(target.provider);
      if (calledOff()) return;
      if (blocked) {
        toast.show({ message: blocked, tone: 'danger' });
        return;
      }
      const id = await createAndStartJob({ source, target, options, sourceUrl });
      started = true;
      setJob(`/job/${id}`);
    } catch (error) {
      if (error instanceof TargetRefused) {
        toast.show({ message: error.message, tone: 'danger' });
      } else showError(error, toast, { returnTo: '/transfer/confirm' });
    } finally {
      starting = false;
      // After a start the button stays busy until the screen is gone.
      if (!started) setBusy(false);
    }
  }

  const estimate =
    count === undefined
      ? 'The time depends on the number of tracks.'
      : `Takes ${formatEta(estimateSeconds(count, sourceProvider, targetProvider))}.`;
  const sourceService = toServiceId(sourceProvider);
  const targetService = toServiceId(targetProvider);

  return (
    <WizardScreen
      step={5}
      title="Ready to copy"
      openAfterClose={job}
      bottomBar={
        <Button
          size="lg"
          label="Start transfer"
          loading={busy}
          disabled={!connected}
          onPress={start}
        />
      }
    >
      <Card>
        <View style={styles.summary}>
          <View
            style={styles.route}
            accessible
            accessibilityLabel={`From ${SERVICE_META[sourceService].name} to ${SERVICE_META[targetService].name}`}
          >
            <ServiceBadge service={sourceService} />
            <Icon name="arrow-right" size={20} color="textMuted" />
            <ServiceBadge service={targetService} />
          </View>
          <Text variant="bodyStrong">
            {count === undefined
              ? source.name
              : `${source.name} · ${count === 1 ? '1 track' : `${formatCount(count)} tracks`}`}
          </Text>
          <Text>{`Into: ${targetName} (${SUFFIX[destination.kind]})`}</Text>
        </View>
      </Card>
      <View>
        <SectionHeading title="Options" />
        <Card padding="none">
          {creating ? null : (
            <ListRow
              title="Remove duplicates in target"
              divider
              trailing={
                <Switch
                  value={removeDuplicates}
                  onValueChange={setRemoveDuplicates}
                  accessibilityLabel="Remove duplicates in target"
                />
              }
            />
          )}
          <ListRow
            title="Ask me about uncertain matches"
            trailing={
              <Switch
                value={review}
                onValueChange={setReview}
                accessibilityLabel="Ask me about uncertain matches"
              />
            }
          />
        </Card>
      </View>
      {connected ? null : (
        <Text variant="footnote" color="danger">
          {`Connect ${SERVICE_META[targetService].name} to start. Go back to reconnect.`}
        </Text>
      )}
      <View style={styles.estimate}>
        <Icon name="info" size={16} color="textMuted" />
        <Text variant="footnote" color="textMuted" style={styles.estimateText}>
          {`${estimate} You can leave this screen. Progress is saved.`}
        </Text>
      </View>
    </WizardScreen>
  );
}

const styles = StyleSheet.create({
  summary: { gap: space.sm },
  route: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  estimate: { flexDirection: 'row', gap: space.sm },
  estimateText: { flex: 1 },
});
