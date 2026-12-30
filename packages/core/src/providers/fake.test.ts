import { describe, expect, it } from 'vitest';
import { ProviderError } from '../errors';
import type { Track } from '../model';
import { FakeProvider, type FakeProviderOptions } from './fake';

const track = (id: string, extra?: Partial<Track>): Track => ({
  id,
  provider: 'spotify',
  title: `Song ${id}`,
  artists: ['Artist'],
  playable: true,
  ...extra,
});

const make = (opts?: Partial<FakeProviderOptions>) =>
  new FakeProvider({
    id: 'spotify',
    playlists: [
      {
        playlist: { id: 'p', provider: 'spotify', name: 'Road Trip', isOwned: true },
        entries: [track('a'), track('b'), track('a')],
      },
    ],
    ...opts,
  });

const ids = (fake: FakeProvider, id = 'p') => fake.entriesOf(id).map((e) => e.track.id);
const boom = new ProviderError({ code: 'timeout', provider: 'spotify', message: 'boom' });

describe('FakeProvider', () => {
  it('pages entries with offset cursors, unique entry ids and positions', async () => {
    const fake = make({ pageSize: 2 });
    const first = await fake.getEntries('p', null);
    expect(first.next).toBe('2');
    const second = await fake.getEntries('p', first.next);
    expect(second.next).toBeNull();
    expect([...first.items, ...second.items].map((e) => [e.entryId, e.position])).toEqual([
      ['e1', 0],
      ['e2', 1],
      ['e3', 2],
    ]);
  });

  it('removes one occurrence by entry id', async () => {
    const fake = make();
    await fake.removeEntries('p', [{ trackId: 'a', entryId: 'e3', position: 2 }]);
    expect(ids(fake)).toEqual(['a', 'b']);
  });

  it('removes every occurrence with all-occurrences semantics', async () => {
    const fake = make({ removeSemantics: 'all-occurrences' });
    await fake.removeEntries('p', [{ trackId: 'a', position: 0 }]);
    expect(ids(fake)).toEqual(['b']);
  });

  it('appends, inserts and creates', async () => {
    const fake = make();
    await fake.addTracks('p', ['c']);
    await fake.addTracks('p', ['d'], { position: 1 });
    expect(ids(fake)).toEqual(['a', 'd', 'b', 'a', 'c']);
    const created = await fake.createPlaylist({ name: 'New', initialTrackIds: ['b'] });
    expect(created).toMatchObject({ id: 'pl1', isOwned: true, trackCount: 1 });
    expect(ids(fake, 'pl1')).toEqual(['b']);
  });

  it('finds owned playlists by normalized name', async () => {
    const fake = make();
    expect((await fake.findPlaylistsByName('road  trip!')).map((p) => p.id)).toEqual(['p']);
    expect(await fake.findPlaylistsByName('Road')).toEqual([]);
  });

  it('searches by ISRC or title, ISRC first', async () => {
    const fake = make({
      catalog: [track('t', { title: 'Hello' }), track('i', { title: 'Other', isrc: 'X' })],
    });
    const { results, remaining } = await fake.searchBatch([
      { key: 'k', title: 'HELLO!', artists: [], isrc: 'X' },
    ]);
    expect(results[0]?.candidates.map((t) => t.id)).toEqual(['i', 't']);
    expect(remaining).toEqual([]);
  });

  it('throws not_found for an unknown playlist', async () => {
    await expect(make().getPlaylist({ provider: 'spotify', id: 'nope' })).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('fails a chosen call before the write', async () => {
    const fake = make({ failures: [{ method: 'addTracks', times: 1, skip: 1, error: boom }] });
    await fake.addTracks('p', ['c']);
    await expect(fake.addTracks('p', ['d'])).rejects.toBe(boom);
    await fake.addTracks('p', ['e']);
    expect(ids(fake)).toEqual(['a', 'b', 'a', 'c', 'e']);
    expect(fake.calls).toHaveLength(3);
  });

  it('fails a chosen call after the write', async () => {
    const fake = make({
      failures: [{ method: 'createPlaylist', times: 1, when: 'after', error: boom }],
    });
    await expect(fake.createPlaylist({ name: 'New' })).rejects.toBe(boom);
    expect(await fake.findPlaylistsByName('New')).toHaveLength(1);
  });

  it('enforces batch limits and honors an aborted signal', async () => {
    const fake = make({ capabilities: { maxAddBatch: 1 } });
    await expect(fake.addTracks('p', ['c', 'd'])).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(fake.getEntries('p', null, AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});
