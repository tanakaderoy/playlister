import type { ProviderId } from '@playlister/core';
import { SERVICE_META } from '@playlister/ui';
import { Platform } from 'react-native';
import { toServiceId } from '../lib/services';
import { useJobs } from '../state/jobs';

/**
 * Why a new transfer to this service could not run now, if it could not. Asked before the job is
 * created: the runner only finds out afterwards, which would leave a stored job that never ran.
 */
export async function whyCannotRun(target: ProviderId): Promise<string | undefined> {
  const name = SERVICE_META[toServiceId(target)].name;
  const busy = `Another transfer to ${name} is running. Wait for it to finish.`;
  const { running, jobs } = useJobs.getState();
  if (Object.keys(running).some((id) => jobs[id]?.target.provider === target)) return busy;
  if (Platform.OS !== 'web') return undefined;

  // Another tab may be running one. The lock name is the one the core runner takes.
  if (!navigator.locks) {
    return "This browser can't run transfers safely. Update it or use another one.";
  }
  const { held } = await navigator.locks.query();
  return held?.some((lock) => lock.name === `playlister:sync:${target}`) ? busy : undefined;
}
