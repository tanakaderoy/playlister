import type { ProviderId } from '@playlister/core';
import { useRouter } from 'expo-router';
import { ALL_PROVIDERS, SERVICE_AVAILABLE } from '../../lib/services';
import { useConnections } from '../../state/connections';
import { useTransferDraft } from '../../transfer/draft';
import { ServiceList, type ServiceOption } from '../../transfer/ServiceList';
import { usePlaylists } from '../../transfer/usePlaylists';
import { WizardScreen } from '../../transfer/WizardScreen';

export default function SourceServiceScreen() {
  const router = useRouter();
  const { draft, update } = useTransferDraft();
  const spotify = useConnections((state) => state.spotify.status);
  const { status, playlists } = usePlaylists('spotify');

  function spotifySubtitle() {
    if (spotify === 'disconnected' || spotify === 'error') return 'Not connected';
    if (spotify === 'expired') return 'Sign-in expired';
    if (status !== 'ready') return undefined;
    return playlists.length === 1 ? '1 list' : `${playlists.length} lists`;
  }

  const options = ALL_PROVIDERS.map((provider): ServiceOption => {
    if (!SERVICE_AVAILABLE[provider]) {
      return { provider, subtitle: 'Coming soon', disabled: true };
    }
    if (provider === 'spotify') return { provider, subtitle: spotifySubtitle() };
    return { provider, subtitle: provider === 'apple-music' ? 'paste a link' : undefined };
  });

  function select(provider: ProviderId) {
    update({ sourceProvider: provider });
    if (provider === 'spotify' && spotify !== 'connected') {
      router.push('/settings/connections?returnTo=/transfer/playlist');
    } else {
      router.push('/transfer/playlist');
    }
  }

  return (
    <WizardScreen step={1} title="Copy from">
      <ServiceList
        label="Copy from"
        options={options}
        selected={draft.sourceProvider}
        onSelect={select}
      />
    </WizardScreen>
  );
}
