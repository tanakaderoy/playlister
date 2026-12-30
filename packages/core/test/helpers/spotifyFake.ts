import type { Playlist, Track } from '../../src/model';
import { FakeProvider, type FakeProviderOptions } from '../../src/providers/fake';

type Seeded = NonNullable<FakeProviderOptions['playlists']>[number];

export type SpotifyFakeOptions = Pick<FakeProviderOptions, 'failures' | 'pageSize'>;

/**
 * A `FakeProvider` configured like Spotify. Seed it first: `provider()` builds it on first use,
 * because a `FakeProvider` takes its playlists and catalog when it is constructed.
 */
export function createSpotifyFake(opts: SpotifyFakeOptions = {}) {
  const catalog: Track[] = [];
  const playlists: Seeded[] = [];
  let built: FakeProvider | undefined;

  const assertNotBuilt = () => {
    if (built) throw new Error('seed the Spotify fake before using it');
  };

  return {
    /** Adds to the search space. */
    seedCatalog(tracks: Track[]): void {
      assertNotBuilt();
      catalog.push(...tracks);
    },
    /** Adds an owned playlist. */
    seedPlaylist(id: string, name: string, entries: Track[]): void {
      assertNotBuilt();
      const playlist: Playlist = { id, provider: 'spotify', name, isOwned: true };
      playlists.push({ playlist, entries });
    },
    provider(): FakeProvider {
      built ??= new FakeProvider({
        ...opts,
        id: 'spotify',
        removeSemantics: 'all-occurrences',
        capabilities: {
          maxSearchBatch: 1,
          isrcSearch: true,
          maxAddBatch: 100,
          maxRemoveBatch: 100,
        },
        catalog,
        playlists,
      });
      return built;
    },
  };
}
