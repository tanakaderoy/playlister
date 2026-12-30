import type { AppSettings } from '@playlister/core';
import {
  Banner,
  Button,
  Card,
  ConfirmDialog,
  ListRow,
  radii,
  Screen,
  SERVICE_META,
  SectionHeading,
  SegmentedControl,
  Switch,
  space,
  Text,
  useBreakpoint,
  useToast,
} from '@playlister/ui';
import Constants from 'expo-constants';
import { Stack, useIsFocused, useRouter } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { showError } from '../../../components/errors/showError';
import { ClearBlockedError, clearAllData, clearMatchCache } from '../../../lib/clearAllData';
import { ALL_PROVIDERS, SERVICE_AVAILABLE, toServiceId } from '../../../lib/services';
import { estimateStorageBytes } from '../../../lib/storageSize';
import { useConnections } from '../../../state/connections';
import { useSettings } from '../../../state/settings';

/** Browsers allow about 5 MB, and Android about 6. */
const STORAGE_WARNING_BYTES = 4 * 1024 * 1024;

const SOURCE_URL = 'https://github.com/tanakaderoy/playlister';

const THEMES: { value: AppSettings['theme']; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const listFormat = (names: string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join('');

const CLEAR_ALL_BODY = `Disconnects all services and deletes history, links and saved progress. Your playlists on ${listFormat(
  ALL_PROVIDERS.filter((id) => SERVICE_AVAILABLE[id]).map(
    (id) => SERVICE_META[toServiceId(id)].name,
  ),
)} aren't touched.`;

type Confirming = 'cache' | 'all';

export default function SettingsScreen() {
  const router = useRouter();
  const toast = useToast();
  const theme = useSettings((state) => state.settings.theme);
  const reviewUncertain = useSettings((state) => state.settings.reviewUncertain);
  const update = useSettings((state) => state.update);
  const spotify = useConnections((state) => state.spotify.status);
  const youtubeMusic = useConnections((state) => state.youtubeMusic.status);
  const [confirming, setConfirming] = useState<Confirming>();
  const [blocked, setBlocked] = useState<{ action: Confirming; error: ClearBlockedError }>();
  const [busy, setBusy] = useState(false);
  const [bytes, setBytes] = useState(0);
  const focused = useIsFocused();

  // Transfers that ran while another screen was open have changed it.
  useEffect(() => {
    if (focused) setBytes(estimateStorageBytes());
  }, [focused]);

  // Apple Music needs no sign-in, so it always counts.
  const connected = 1 + [spotify, youtubeMusic].filter((status) => status === 'connected').length;

  function save(patch: Parameters<typeof update>[0]) {
    update(patch).catch((error: unknown) => {
      showError(error, toast, { message: "Couldn't save that setting. Try again." });
    });
  }

  async function clear(action: Confirming) {
    setConfirming(undefined);
    setBlocked(undefined);
    if (busy) return;
    setBusy(true);
    try {
      if (action === 'cache') {
        await clearMatchCache();
        toast.show({ message: 'Match cache cleared', tone: 'success' });
      } else {
        await clearAllData();
        // #61 sends this to onboarding.
        router.replace('/');
        toast.show({ message: 'All data cleared', tone: 'success' });
      }
    } catch (error) {
      if (error instanceof ClearBlockedError) setBlocked({ action, error });
      else showError(error, toast, { message: "Couldn't clear the data. Try again." });
    } finally {
      setBusy(false);
      setBytes(estimateStorageBytes());
    }
  }

  function leaveBlocked() {
    if (!blocked) return;
    const { action, error } = blocked;
    if (!error.jobId) return void clear(action);
    setBlocked(undefined);
    router.push(`/job/${error.jobId}`);
  }

  return (
    <>
      {/* `Screen` draws its own header. */}
      <Stack.Screen options={{ headerShown: false }} />
      <Screen title="Settings" header={{ title: 'Settings', large: true }} width="content">
        <View style={styles.sections}>
          {bytes > STORAGE_WARNING_BYTES ? (
            <Banner
              tone="warning"
              title="Storage is almost full. Clear match cache to free space."
              action={{ label: 'Clear match cache', onPress: () => clear('cache') }}
            />
          ) : null}
          <Section title="Appearance" padded>
            <SegmentedControl
              options={THEMES}
              value={theme}
              onChange={(value) => save({ theme: value })}
              accessibilityLabel="Appearance"
            />
          </Section>
          <Section title="Services">
            <ListRow
              title="Connections"
              trailing={<Text color="textMuted">{`${connected} of 3`}</Text>}
              showChevron
              onPress={() => router.push('/settings/connections')}
              testID="settings-connections"
            />
          </Section>
          <Section title="Matching">
            <ListRow
              title="Ask about uncertain matches"
              trailing={
                <Switch
                  value={reviewUncertain}
                  onValueChange={(value) => save({ reviewUncertain: value })}
                  accessibilityLabel="Ask about uncertain matches"
                  testID="settings-review"
                />
              }
            />
          </Section>
          <Section title="Data">
            <ListRow
              title="Clear match cache"
              showChevron
              divider
              disabled={busy}
              onPress={() => setConfirming('cache')}
            />
            <ListRow
              title="Clear all data"
              destructive
              showChevron
              disabled={busy}
              onPress={() => setConfirming('all')}
            />
          </Section>
          <Section title="About" padded>
            <View style={styles.about}>
              <Text variant="footnote" color="textMuted">
                {`Version ${Constants.expoConfig?.version ?? 'unknown'} · `}
              </Text>
              <Button
                label="Source on GitHub ↗"
                variant="ghost"
                size="sm"
                onPress={() => {
                  Linking.openURL(SOURCE_URL).catch((error: unknown) => {
                    showError(error, toast, { message: "Couldn't open the link." });
                  });
                }}
              />
            </View>
          </Section>
        </View>
      </Screen>
      <ConfirmDialog
        visible={confirming === 'cache'}
        title="Clear match cache?"
        body="Next syncs will search again for every track. Your playlists aren't changed."
        confirmLabel="Clear"
        onConfirm={() => clear('cache')}
        onCancel={() => setConfirming(undefined)}
      />
      <ConfirmDialog
        visible={confirming === 'all'}
        title="Clear everything on this device?"
        body={CLEAR_ALL_BODY}
        confirmLabel="Clear everything"
        destructive
        onConfirm={() => clear('all')}
        onCancel={() => setConfirming(undefined)}
      />
      <ConfirmDialog
        visible={blocked !== undefined}
        title="Nothing was cleared"
        body={blocked?.error.message ?? ''}
        confirmLabel={blocked?.error.jobId ? 'Open transfer' : 'Try again'}
        cancelLabel="Close"
        onConfirm={leaveBlocked}
        onCancel={() => setBlocked(undefined)}
      />
    </>
  );
}

/** On wide screens the content sits in a card. Rows bring their own padding, other content does not. */
function Section({
  title,
  padded = false,
  children,
}: {
  title: string;
  padded?: boolean;
  children: ReactNode;
}) {
  const bp = useBreakpoint();
  const wide = bp === 'lg' || bp === 'xl';

  let body = children;
  if (wide) {
    body = (
      <Card padding={padded ? 'lg' : 'none'}>
        {/* Keeps the rows' hover and press layers inside the card's corners. */}
        <View style={!padded && styles.clip}>{children}</View>
      </Card>
    );
  } else if (!padded) {
    // Lines the rows' text up with the headings.
    body = <View style={styles.bleed}>{children}</View>;
  }

  return (
    <View>
      <SectionHeading title={title} />
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  sections: { gap: space.xl },
  clip: { borderRadius: radii.lg, overflow: 'hidden' },
  bleed: { marginHorizontal: -space.lg },
  about: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
});
