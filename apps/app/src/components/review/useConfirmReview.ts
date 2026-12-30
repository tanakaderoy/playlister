import { ProviderError } from '@playlister/core';
import { useToast } from '@playlister/ui';
import { useCallback, useState } from 'react';
import { useJobs } from '../../state/jobs';
import { useReview } from '../../state/review';
import { runner } from '../../sync/runner';
import { reviewItems, wasApplied } from './toRowProps';

/**
 * Ends the review with the choices stored for the job, which are cleared only once they are in it.
 *
 * The runner's call resolves when the whole run ends, so this watches the job instead: it has been
 * confirmed once it leaves the review.
 */
export function useConfirmReview(jobId: string) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  /** False until the stored choices have been read; confirming before would leave them out. */
  const ready = useReview((state) => state.loaded);

  const confirm = useCallback(
    (onApplied?: () => void) => {
      const job = useJobs.getState().jobs[jobId];
      if (!job || !useReview.getState().loaded) return;
      const sent = useReview.getState().byJob[jobId] ?? {};
      // What is left out. Core adds the undecided low-confidence matches.
      const skipped = reviewItems(job).review.filter(
        (item) => item.review === 'notFound' && !sent[item.id],
      ).length;
      let settled = false;
      const settle = () => {
        if (settled) return false;
        settled = true;
        unsubscribe();
        setConfirming(false);
        return true;
      };
      const fail = (message: string) => toast.show({ message, tone: 'danger', durationMs: 6000 });
      const notApplied = () => fail("Your choices weren't applied.");
      const check = () => {
        const latest = useJobs.getState().jobs[jobId];
        if (!latest || latest.phase === 'awaiting_review' || !settle()) return;
        // Another tab may have got there first.
        if (!wasApplied(latest, sent)) {
          notApplied();
          return;
        }
        useReview.getState().clear(jobId);
        if (skipped > 0) {
          const tracks = skipped === 1 ? '1 track' : `${skipped} tracks`;
          toast.show({ message: `${tracks} skipped. You can review them from the result.` });
        }
        onApplied?.();
      };
      const unsubscribe = useJobs.subscribe(check);
      setConfirming(true);
      runner.confirmReview(jobId, sent).then(
        () => {
          check();
          if (settle()) notApplied();
        },
        (error: unknown) => {
          settle();
          fail(
            error instanceof ProviderError ? error.message : 'Something went wrong on our side.',
          );
        },
      );
    },
    [jobId, toast],
  );

  return { ready, confirming, confirm };
}
