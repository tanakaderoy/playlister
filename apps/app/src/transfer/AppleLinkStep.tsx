import { ProviderError, type SyncErrorCode } from '@playlister/core';
import { Button, Card, PlaylistRow, SkeletonRow, TextField } from '@playlister/ui';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { getProvider } from '../sync/providers';
import { findAppleMusicLink } from './appleLink';
import { useTransferDraft } from './draft';
import { WizardScreen } from './WizardScreen';

const INVALID =
  "That doesn't look like an Apple Music playlist link. It should start with music.apple.com/…";
const NOT_FOUND = 'This playlist is private or no longer exists.';
const NOT_RESPONDING = "Apple Music isn't responding right now. Try again in a minute.";
const OFFLINE = "Couldn't reach Apple Music. Check your connection and try again.";
const CLIPBOARD_REFUSED = "Couldn't read the clipboard. Paste the link into the field instead.";
const CLIPBOARD_EMPTY = 'Your clipboard is empty. Copy the link in Apple Music first.';

const ERRORS: Partial<Record<SyncErrorCode, string>> = {
  invalid_input: INVALID,
  not_found: NOT_FOUND,
  network: OFFLINE,
};

/** How many characters one edit put in: more than one means a paste rather than typing. */
function insertedLength(before: string, after: string): number {
  let start = 0;
  while (start < before.length && before[start] === after[start]) start += 1;
  let end = 0;
  const most = Math.min(before.length, after.length) - start;
  while (end < most && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  return after.length - start - end;
}

/** Step 2 for an Apple Music source: paste a share link and preview its playlist. */
export function AppleLinkStep() {
  const router = useRouter();
  const { draft, update } = useTransferDraft();
  const [text, setText] = useState(draft.sourceUrl ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  // The link being fetched or previewed. A reply for any other one is out of date.
  const current = useRef<{ link: string; request: AbortController } | null>(
    draft.sourceUrl ? { link: draft.sourceUrl, request: new AbortController() } : null,
  );
  const preview = draft.sourceUrl ? draft.sourcePlaylist : undefined;

  useEffect(
    () => () => {
      // A request cut off here has to be made again if the screen comes back.
      current.current?.request.abort();
      current.current = null;
    },
    [],
  );

  function forget() {
    current.current?.request.abort();
    current.current = null;
    setLoading(false);
    update({ sourcePlaylist: undefined, sourceUrl: undefined });
  }

  async function load(link: string) {
    const request = new AbortController();
    current.current = { link, request };
    setLoading(true);
    try {
      const playlist = await getProvider('apple-music').getPlaylist(
        { provider: 'apple-music', url: link },
        request.signal,
      );
      if (request.signal.aborted) return;
      update({ sourcePlaylist: playlist, sourceUrl: link });
    } catch (e) {
      if (request.signal.aborted) return;
      // Forgotten, so that leaving the field or pasting again retries.
      current.current = null;
      setError((e instanceof ProviderError && ERRORS[e.code]) || NOT_RESPONDING);
    }
    setLoading(false);
  }

  /** Runs on paste and on blur. */
  function check(value: string) {
    const link = findAppleMusicLink(value);
    if (!link) {
      forget();
      setError(value.trim() ? INVALID : undefined);
      return;
    }
    setText(link);
    if (current.current?.link === link) return;
    setError(undefined);
    void load(link);
  }

  function change(value: string) {
    setText(value);
    const link = findAppleMusicLink(value);
    if (!link || link !== current.current?.link) {
      forget();
      setError(undefined);
    }
    if (insertedLength(text, value) > 1) check(value);
  }

  async function paste() {
    let copied: string;
    try {
      copied = await Clipboard.getStringAsync();
    } catch {
      setError(CLIPBOARD_REFUSED);
      return;
    }
    if (!copied.trim()) {
      setError(CLIPBOARD_EMPTY);
      return;
    }
    change(copied);
    // `change` only sees a paste when the text differs; this also retries the same link.
    check(copied);
  }

  return (
    <WizardScreen
      step={2}
      title="Paste an Apple Music link"
      bottomBar={
        <Button label="Next" disabled={!preview} onPress={() => router.push('/transfer/target')} />
      }
    >
      <TextField
        label="Playlist link"
        leadingIcon="link"
        keyboardType="url"
        autoCapitalize="none"
        value={text}
        onChangeText={change}
        onBlur={() => check(text)}
        helperText="In Apple Music, open the playlist → Share → Copy link. It must be public."
        errorText={error}
        trailingAction={{ icon: 'clipboard', accessibilityLabel: 'Paste', onPress: paste }}
      />
      {preview ? (
        <Card padding="xs">
          <PlaylistRow
            name={preview.name}
            trackCount={preview.trackCount}
            artworkUrl={preview.imageUrl}
            service="appleMusic"
          />
        </Card>
      ) : loading ? (
        <SkeletonRow variant="playlist" />
      ) : null}
    </WizardScreen>
  );
}
