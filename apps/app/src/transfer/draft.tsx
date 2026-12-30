import type { Playlist, ProviderId, SyncOptions } from '@playlister/core';
import { createContext, type ReactNode, useContext, useEffect, useSyncExternalStore } from 'react';
import { useConnections } from '../state/connections';
import { retainPlaylists } from './usePlaylists';

export interface TransferDraft {
  sourceProvider?: ProviderId;
  sourcePlaylist?: Playlist;
  sourceUrl?: string; // Apple
  targetProvider?: ProviderId;
  destination?:
    | { kind: 'update'; playlist: Playlist }
    | { kind: 'existing'; playlist: Playlist }
    | { kind: 'create'; name: string };
  options?: SyncOptions;
}

function applyPatch(draft: TransferDraft, patch: Partial<TransferDraft>): TransferDraft {
  // A different source service makes every later choice meaningless.
  if ('sourceProvider' in patch && patch.sourceProvider !== draft.sourceProvider) {
    return { ...patch };
  }
  if ('sourcePlaylist' in patch && patch.sourcePlaylist?.id !== draft.sourcePlaylist?.id) {
    return { ...draft, targetProvider: undefined, destination: undefined, ...patch };
  }
  // A destination is a playlist on one service, so it never carries over to another.
  if ('targetProvider' in patch && patch.targetProvider !== draft.targetProvider) {
    return { ...draft, destination: undefined, ...patch };
  }
  return { ...draft, ...patch };
}

// Kept outside React: the connect flow can put a second copy of the wizard's navigator (and so of
// this provider) on the stack, and both must see the same draft.
let current: TransferDraft = {};
const listeners = new Set<() => void>();

function set(next: TransferDraft) {
  current = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const snapshot = () => current;
/** The draft as it is now, for work that has to notice a change made while it was waiting. */
export const currentDraft = snapshot;
const update = (patch: Partial<TransferDraft>) => set(applyPatch(current, patch));
const reset = () => set({});
/** Fills the draft in before the wizard is opened part of the way through. */
export const prefillDraft = (draft: TransferDraft) => set(draft);

/** Playlists chosen from one Spotify account must not carry over to another. */
function dropSpotifyChoices() {
  if (current.sourceProvider === 'spotify') {
    update({ sourcePlaylist: undefined });
  } else if (current.targetProvider === 'spotify') {
    set({ ...current, destination: undefined });
  }
}

const initial = useConnections.getState().spotify;
let account = initial.status === 'connected' ? initial.accountLabel : undefined;

useConnections.subscribe(({ spotify }, previous) => {
  if (spotify === previous.spotify) return;
  if (spotify.status === 'disconnected') {
    account = undefined;
    dropSpotifyChoices();
  } else if (spotify.status === 'connected') {
    if (account !== undefined && account !== spotify.accountLabel) dropSpotifyChoices();
    account = spotify.accountLabel;
  }
});

interface TransferDraftValue {
  draft: TransferDraft;
  update(patch: Partial<TransferDraft>): void;
  reset(): void;
}

const TransferDraftContext = createContext<TransferDraftValue | null>(null);

export function TransferDraftProvider({ children }: { children: ReactNode }) {
  const draft = useSyncExternalStore(subscribe, snapshot, snapshot);

  // Loaded playlists are kept while any part of the wizard is open.
  useEffect(() => retainPlaylists(), []);

  return (
    <TransferDraftContext.Provider value={{ draft, update, reset }}>
      {children}
    </TransferDraftContext.Provider>
  );
}

export function useTransferDraft(): TransferDraftValue {
  const value = useContext(TransferDraftContext);
  if (!value) throw new Error('useTransferDraft needs a <TransferDraftProvider>.');
  return value;
}
