import type { ProviderId } from '@playlister/core';
import { useRouter } from 'expo-router';
import { ALL_PROVIDERS, SERVICE_AVAILABLE } from '../../lib/services';
import { useConnections } from '../../state/connections';
import { useTransferDraft } from '../../transfer/draft';
import { ServiceList, type ServiceOption } from '../../transfer/ServiceList';
import { WizardScreen } from '../../transfer/WizardScreen';

export default function TargetServiceScreen() {
  const router = useRouter();
  const { draft, update } = useTransferDraft();
  const spotify = useConnections((state) => state.spotify.status);

  // D22: the source service stays in the list, so that Spotify can copy to itself.
  const options = ALL_PROVIDERS.map((provider): ServiceOption => {
    if (provider === 'apple-music') {
      return { provider, subtitle: "Can't add to Apple Music yet", disabled: true };
    }
    if (!SERVICE_AVAILABLE[provider]) {
      return { provider, subtitle: 'Coming soon', disabled: true };
    }
    if (provider !== 'spotify') return { provider };
    if (spotify === 'disconnected' || spotify === 'error') {
      return { provider, subtitle: 'Not connected' };
    }
    if (spotify === 'expired') return { provider, subtitle: 'Sign-in expired' };
    const same = draft.sourceProvider === 'spotify';
    return {
      provider,
      subtitle: same ? 'Copy or merge into another Spotify playlist' : undefined,
    };
  });

  function select(provider: ProviderId) {
    update({ targetProvider: provider });
    if (provider === 'spotify' && spotify !== 'connected') {
      router.push('/settings/connections?returnTo=/transfer/target');
    } else {
      router.push('/transfer/destination');
    }
  }

  return (
    <WizardScreen step={3} title="Copy to">
      <ServiceList
        label="Copy to"
        options={options}
        selected={draft.targetProvider}
        onSelect={select}
      />
    </WizardScreen>
  );
}
