import { ListRow, type MatchStatus, MatchStatusChip, useToast } from '@playlister/ui';
import { useRouter } from 'expo-router';
import { jobsRepo } from '../../storage';
import type { Run } from './runs';

const TAGS: Record<Run['state'], { status: MatchStatus; label: string }> = {
  done: { status: 'added', label: 'Done' },
  paused: { status: 'pending', label: 'Paused' },
  running: { status: 'pending', label: 'Running' },
  waiting: { status: 'pending', label: 'Waiting' },
  stopped: { status: 'skipped', label: 'Stopped' },
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/** "29 Dec, 14:02" */
function formatStart(ts: number): string {
  const date = new Date(ts);
  return `${date.getDate()} ${MONTHS[date.getMonth()]}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function RunRow({ run, divider }: { run: Run; divider: boolean }) {
  const router = useRouter();
  const toast = useToast();

  async function open() {
    // Old jobs are pruned while their history stays, and their screens would have nothing to show.
    const job = await jobsRepo.get(run.jobId).catch(() => null);
    if (!job) {
      toast.show({ message: 'The details of this transfer are no longer on this device.' });
      return;
    }
    router.push(job.phase === 'completed' ? `/job/${job.id}/result` : `/job/${job.id}`);
  }

  return (
    <ListRow
      title={`${run.name} · ${formatStart(run.startedAt)}`}
      titleLines={2}
      subtitle={run.subtitle}
      trailing={<MatchStatusChip {...TAGS[run.state]} />}
      divider={divider}
      onPress={open}
    />
  );
}
