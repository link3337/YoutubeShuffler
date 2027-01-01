import { describe, expect, it } from 'vitest';
import {
  SkipVotes,
  checkPermission,
  describeUpNext,
  describeWait,
  parseChatCommand,
  parseSongRequest
} from '../chatCommands';
import { checkSongLength } from '../songLookup';

describe('chat commands', () => {
  it('recognizes only whole command names', () => {
    expect(parseChatCommand(' !SR  some song ')).toEqual({
      command: 'request',
      argument: 'some song'
    });
    expect(parseChatCommand('!skip')).toEqual({ command: 'skip', argument: '' });
    expect(parseChatCommand('!skipper')).toBeNull();
    expect(parseChatCommand('please !skip')).toBeNull();
  });

  it('lets higher roles do what lower roles may', () => {
    expect(checkPermission('everyone', 'everyone')).toBe('allowed');
    expect(checkPermission('vip', 'subscriber')).toBe('denied');
    expect(checkPermission('vip', 'moderator')).toBe('allowed');
    expect(checkPermission('off', 'broadcaster')).toBe('denied');
    expect(checkPermission('follower', 'subscriber')).toBe('allowed');
    expect(checkPermission('follower', 'everyone')).toBe('followers-only');
  });

  it('tells song names from links and IDs', () => {
    expect(parseSongRequest('https://youtu.be/dQw4w9WgXcQ?t=3')).toEqual({
      videoId: 'dQw4w9WgXcQ'
    });
    expect(parseSongRequest('dQw4w9WgXcQ')).toEqual({ videoId: 'dQw4w9WgXcQ' });
    for (const query of ['despacito', 'Thunderbird', 'never gonna give you up', 'アイドル']) {
      expect(parseSongRequest(query)).toEqual({ query });
    }
    expect(parseSongRequest('https://example.com/song')).toBeNull();
  });

  it('describes the next songs, wrapping around', () => {
    const queue = [{ title: 'A' }, { title: '[Request by Kim] B' }, { title: 'C' }];
    expect(describeUpNext(queue, 0)).toBe('Up next: 1. B (Kim) | 2. C');
    expect(describeUpNext(queue, 2)).toBe('Up next: 1. A | 2. B (Kim)');
    expect(describeUpNext([{ title: 'A' }], 0)).toBe('Nothing is up next.');
  });

  it('does not promise an order that is about to be shuffled', () => {
    const queue = [{ title: 'A' }, { title: 'B' }, { title: 'C' }];
    expect(describeUpNext(queue, 1, true)).toBe('Up next: 1. C');
    expect(describeUpNext(queue, 2, true)).toContain('shuffled again');
  });

  it('describes when a request plays', () => {
    const wait = { title: 'B', songsBefore: 0, seconds: null, afterReshuffle: false };
    expect(describeWait(wait)).toBe('B is next.');
    expect(describeWait({ ...wait, songsBefore: 2, seconds: 125 })).toBe(
      'B plays after 2 more songs, in about 2m 5s.'
    );
    expect(describeWait({ ...wait, afterReshuffle: true })).toContain('shuffled again');
    expect(describeWait(null)).toContain('no request waiting');
  });

  it('counts one vote per viewer and song', () => {
    const votes = new SkipVotes();
    expect(votes.add('song1', 'a')).toBe(1);
    expect(votes.add('song1', 'a')).toBeNull();
    expect(votes.add('song1', 'b')).toBe(2);
    expect(votes.add('song2', 'a')).toBe(1);
  });

  it('limits the song length', () => {
    const song = { videoId: 'x', title: 'x', durationSeconds: 601 };
    expect(checkSongLength(song, 0)).toBeNull();
    expect(checkSongLength(song, 601)).toBeNull();
    expect(checkSongLength(song, 600)).toContain('too long (10:01)');
    expect(checkSongLength({ videoId: 'x', title: 'x' }, 600)).toContain('live streams');
  });
});
