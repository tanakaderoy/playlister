import type { ReviewDecision } from '@playlister/core';
import { create } from 'zustand';
import { dataStore } from '../storage';

const KEY = 'review:decisions';

export type Decisions = Record<string, ReviewDecision>;

interface ReviewState {
  /** Choices that are not confirmed yet, by job id and then by source track id. */
  byJob: Record<string, Decisions>;
  /** True once what was stored has been read. */
  loaded: boolean;
  decide(jobId: string, decisions: Decisions): void;
  undo(jobId: string, sourceTrackId: string): void;
  clear(jobId: string): void;
}

/** Stored on every change, so that a reload does not lose the choices made so far. */
export const useReview = create<ReviewState>()((set) => ({
  byJob: {},
  loaded: false,
  decide(jobId, decisions) {
    set(({ byJob }) => ({ byJob: { ...byJob, [jobId]: { ...byJob[jobId], ...decisions } } }));
  },
  undo(jobId, sourceTrackId) {
    set(({ byJob }) => {
      const { [sourceTrackId]: _undone, ...others } = byJob[jobId] ?? {};
      return { byJob: { ...byJob, [jobId]: others } };
    });
  },
  clear(jobId) {
    set((state) => {
      if (!state.byJob[jobId]) return state;
      const { [jobId]: _cleared, ...byJob } = state.byJob;
      return { byJob };
    });
  },
}));

dataStore
  .get(KEY)
  .then((text) => (text ? (JSON.parse(text) as ReviewState['byJob']) : {}))
  .catch((error: unknown) => {
    console.warn('Could not load the review choices.', error);
    return {};
  })
  .then((stored) => {
    useReview.setState(({ byJob }) => ({ byJob: { ...stored, ...byJob }, loaded: true }));
  });

useReview.subscribe(({ byJob, loaded }, previous) => {
  if (!loaded || byJob === previous.byJob) return;
  // No empty record, so that loading writes nothing and "Clear all data" leaves storage empty.
  const stored = Object.keys(byJob).length
    ? dataStore.set(KEY, JSON.stringify(byJob))
    : dataStore.remove(KEY);
  stored.catch((error: unknown) => console.warn('Could not store the review choices.', error));
});
