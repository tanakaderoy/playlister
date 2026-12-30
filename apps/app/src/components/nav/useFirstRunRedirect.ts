import { useRouter, useSegments } from 'expo-router';
import { useEffect, useState } from 'react';
import { useConnections } from '../../state/connections';
import { useSettings } from '../../state/settings';
import { jobsRepo, linksRepo } from '../../storage';

/** Direct links that must keep working, and onboarding itself. */
const STAY = new Set(['oauth', 'job', 'transfer', 'onboarding']);

/** Nothing connected or copied yet, and onboarding was never dismissed. */
async function isFirstRun(): Promise<boolean> {
  if (useSettings.getState().settings.onboardingDismissed) return false;
  await useConnections.getState().hydrate();
  const { spotify, youtubeMusic, google } = useConnections.getState();
  if ([spotify, youtubeMusic, google].some((c) => c.status !== 'disconnected')) return false;
  const [links, jobs] = await Promise.all([linksRepo.list(), jobsRepo.list()]);
  return links.length === 0 && jobs.length === 0;
}

/**
 * Sends a first-time visitor to `/onboarding`. Decided once per start, so that disconnecting later
 * never pulls the screen away. Returns true while the current screen must stay hidden.
 */
export function useFirstRunRedirect(hydrated: boolean): boolean {
  const router = useRouter();
  const [first] = useSegments();
  const [step, setStep] = useState<'checking' | 'redirect' | 'done'>('checking');
  const stay = first !== undefined && STAY.has(first);

  useEffect(() => {
    if (!hydrated) return;
    isFirstRun().then(
      (firstRun) => setStep(firstRun ? 'redirect' : 'done'),
      (error: unknown) => {
        console.warn('Could not check for a first run.', error);
        setStep('done');
      },
    );
  }, [hydrated]);

  useEffect(() => {
    if (step !== 'redirect') return;
    if (stay) setStep('done');
    else router.replace('/onboarding');
  }, [step, stay, router]);

  return step !== 'done' && !stay;
}
