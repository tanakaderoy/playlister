import { describe, expect, it } from 'vitest';
import { connectedAs, playlistLabel, playlistMeta, trackLabel, trackSubtitle } from './rows';

describe('connectedAs', () => {
  it.each([
    ['cookie', 'Connected as sample · via cookie'],
    ['google', 'Connected as sample · via Google'],
    ['oauth', 'Connected as sample · via Spotify sign-in'],
  ] as const)('names the %s method', (method, text) => {
    expect(connectedAs('sample', method)).toBe(text);
  });

  it('drops the method part when there is none', () => {
    expect(connectedAs('sample')).toBe('Connected as sample');
  });
});

describe('playlist text', () => {
  it('formats the count and appends the owner', () => {
    expect(playlistMeta(1812)).toBe('1,812 tracks');
    expect(playlistMeta(1)).toBe('1 track');
    expect(playlistMeta(0)).toBe('0 tracks');
    expect(playlistMeta(812, 'by sample')).toBe('812 tracks · by sample');
  });

  it('labels a row with name, count and service', () => {
    expect(playlistLabel('Late Night Jazz', 812, 'spotify')).toBe(
      'Late Night Jazz, 812 tracks, Spotify',
    );
    expect(playlistLabel('Late Night Jazz', 812, 'spotify', 'Synced')).toBe(
      'Late Night Jazz, 812 tracks, Spotify, Synced',
    );
  });

  it('includes the owner text in the label', () => {
    expect(playlistLabel('Mix', 2, 'spotify', 'Synced', 'by sample')).toBe(
      'Mix, 2 tracks, by sample, Spotify, Synced',
    );
    expect(playlistLabel('Mix', undefined, 'spotify', undefined, 'Spotify → Spotify')).toBe(
      'Mix, Spotify → Spotify, Spotify',
    );
  });

  it('leaves out an unknown count', () => {
    expect(playlistMeta(undefined)).toBe('');
    expect(playlistMeta(undefined, 'by sample')).toBe('by sample');
    expect(playlistLabel('Mix', undefined, 'appleMusic')).toBe('Mix, Apple Music');
  });
});

describe('track text', () => {
  it('omits the dot without a duration', () => {
    expect(trackSubtitle('Artist', 222_000)).toBe('Artist · 3:42');
    expect(trackSubtitle('Artist')).toBe('Artist');
  });

  it('adds the chip label when there is a status', () => {
    expect(trackLabel('Title', 'Artist')).toBe('Title by Artist');
    expect(trackLabel('Title', 'Artist', 'notFound')).toBe('Title by Artist, Not found');
    expect(trackLabel('Title', 'Artist', 'low', 0.64)).toBe('Title by Artist, Check · 64%');
  });
});
