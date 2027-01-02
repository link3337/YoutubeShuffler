import { describe, expect, it } from 'vitest';
import type { VideoItem } from '../../types';
import {
  findNewItems,
  getUpNextTitle,
  moveInQueue,
  PendingRequests,
  findAdjacentPlayableIndex,
  formatRequestTitle,
  insertItems,
  insertRequest,
  removeFromQueue,
  renameRequest,
  restoreToQueue,
  secondsUntil,
  selectPlayableItems,
  shuffleNextRound
} from '../queue';

const songs = (...ids: string[]): VideoItem[] =>
  ids.map((videoId) => ({ videoId, title: `Song ${videoId}` }));
const request = (videoId: string, user = 'Viewer'): VideoItem => ({
  videoId,
  title: formatRequestTitle(user, videoId)
});
const ids = (queue: VideoItem[]) => queue.map((item) => item.videoId).join('');

describe('selectPlayableItems', () => {
  it('drops unavailable videos and duplicates, counting only the former', () => {
    const result = selectPlayableItems([
      ...songs('a', 'b', 'a'),
      { videoId: 'c', title: '[Private video]' }
    ]);
    expect(ids(result.items)).toBe('ab');
    expect(result.unavailableCount).toBe(1);
  });
});

describe('findAdjacentPlayableIndex', () => {
  const queue = songs('a', 'b', 'c');

  it('wraps around in both directions', () => {
    expect(findAdjacentPlayableIndex(queue, 2, 1, new Set())).toBe(0);
    expect(findAdjacentPlayableIndex(queue, 0, -1, new Set())).toBe(2);
  });

  it('skips failed videos', () => {
    expect(findAdjacentPlayableIndex(queue, 0, 1, new Set(['b']))).toBe(2);
    expect(findAdjacentPlayableIndex(queue, 0, 1, new Set(['b', 'c']))).toBe(0);
  });

  it('reports when nothing can be played', () => {
    expect(findAdjacentPlayableIndex(queue, 0, 1, new Set(['a', 'b', 'c']))).toBe(-1);
    expect(findAdjacentPlayableIndex([], -1, 1, new Set())).toBe(-1);
  });
});

describe('inserting songs', () => {
  it('adds songs next or at the end', () => {
    expect(ids(insertItems(songs('a', 'b'), 0, songs('x', 'y'), true))).toBe('axyb');
    expect(ids(insertItems(songs('a', 'b'), 0, songs('x', 'y'), false))).toBe('abxy');
  });

  it('puts requests after the current song and earlier requests', () => {
    const queue = [...songs('a'), request('r'), ...songs('b')];
    expect(ids(insertRequest(queue, 0, request('s')))).toBe('arsb');
    expect(ids(insertRequest(queue, 2, request('s')))).toBe('arbs');
    expect(ids(insertRequest([], -1, request('s')))).toBe('s');
  });
});

describe('renameRequest', () => {
  it('fills in the title and keeps who requested it', () => {
    const queue = [...songs('a'), request('r')];
    const renamed = renameRequest(queue, 'r', 'Viewer', 'Real title');
    expect(renamed[1].title).toBe('[Request by Viewer] Real title');
    expect(renameRequest(renamed, 'r', 'Viewer', 'Real title')).toBe(renamed);
  });

  it('leaves regular songs alone', () => {
    const queue = songs('a');
    expect(renameRequest(queue, 'a', 'Viewer', 'Real title')).toBe(queue);
  });
});

describe('removeFromQueue', () => {
  const queue = songs('a', 'b', 'c', 'd');
  const remove = (currentIndex: number, ...indices: number[]) => {
    const result = removeFromQueue(queue, currentIndex, new Set(indices));
    return [ids(result.queue), result.currentIndex, result.removedCurrent];
  };

  it('keeps the current song when others are removed', () => {
    expect(remove(2, 0)).toEqual(['bcd', 1, false]);
    expect(remove(1, 3)).toEqual(['abc', 1, false]);
    expect(remove(2, 0, 1, 3)).toEqual(['c', 0, false]);
  });

  it('moves on to the following song when the current one is removed', () => {
    expect(remove(1, 1)).toEqual(['acd', 1, true]);
    expect(remove(3, 3)).toEqual(['abc', 2, true]);
    expect(remove(2, 0, 2)).toEqual(['bd', 1, true]);
  });

  it('has no current song once the queue is empty', () => {
    expect(remove(1, 0, 1, 2, 3)).toEqual(['', -1, true]);
  });
});

describe('PendingRequests', () => {
  it('counts per user, ignoring case', () => {
    const pending = new PendingRequests();
    pending.add('Viewer');
    pending.add('viewer');
    pending.add('other');
    expect(pending.count('VIEWER')).toBe(2);
    expect(pending.count('other')).toBe(1);
  });

  it('frees one slot per request, even if it is played and then removed', () => {
    const pending = new PendingRequests();
    pending.add('Viewer');
    pending.add('Viewer');
    pending.settle(request('r'));
    pending.settle(request('r'));
    expect(pending.count('Viewer')).toBe(1);
  });

  it('counts a song again when it is requested after leaving the queue', () => {
    const pending = new PendingRequests();
    pending.add('Viewer');
    pending.settle(request('r'));
    pending.forgetMissing(new Set());
    pending.add('Viewer');
    pending.settle(request('r'));
    expect(pending.count('Viewer')).toBe(0);
  });

  it('ignores songs nobody requested', () => {
    const pending = new PendingRequests();
    pending.add('Viewer');
    pending.settle(songs('a')[0]);
    expect(pending.count('Viewer')).toBe(1);
  });
});

describe('moveInQueue', () => {
  const ids = (queue: Array<{ videoId?: string }>) => queue.map((item) => item.videoId).join('');
  const queue = [...'abcd'].map((videoId) => ({ videoId }));

  it.each([
    [0, 3, 'bcda'],
    [3, 0, 'dabc'],
    [1, 2, 'acbd'],
    [2, 1, 'acbd']
  ])('moves %i to %i and keeps the current song', (from, to, expected) => {
    for (let current = 0; current < queue.length; current += 1) {
      const next = moveInQueue(queue, current, from, to);
      expect(ids(next.queue)).toBe(expected);
      expect(next.queue[next.currentIndex]).toBe(queue[current]);
    }
  });
});

describe('findNewItems', () => {
  it('skips songs that are saved, or were removed since the last refresh', () => {
    const items = (ids: string) => [...ids].map((videoId) => ({ videoId }));
    expect(findNewItems(items('ac'), ['a', 'b'], items('abcdd'))).toEqual(items('d'));
  });
});

describe('PendingRequests.findLastWaiting', () => {
  it('finds the newest unplayed request of a chatter', () => {
    const queue = [
      { videoId: 'a', title: '[Request by Kim] A' },
      { videoId: 'b', title: '[Request by Kim] B' },
      { videoId: 'c', title: '[Request by Alex] C' },
      { videoId: 'd', title: '[Request by Kim] D' }
    ];
    const pending = new PendingRequests();
    expect(pending.findLastWaiting(queue, 0, 'kim')).toBe(3);
    pending.settle(queue[3]);
    expect(pending.findLastWaiting(queue, 0, 'kim')).toBe(1);
    expect(pending.findLastWaiting(queue, 1, 'kim')).toBe(0);
    expect(pending.findLastWaiting(queue, 0, 'someone')).toBe(-1);
  });
});

describe('PendingRequests.findNextWaitingOffset', () => {
  it('counts from the current song, wrapping around', () => {
    const queue = [request('a', 'Kim'), ...songs('b', 'c'), request('d', 'Kim')];
    const pending = new PendingRequests();
    expect(pending.findNextWaitingOffset(queue, 1, 'kim')).toBe(2);
    pending.settle(queue[3]);
    expect(pending.findNextWaitingOffset(queue, 1, 'kim')).toBe(3);
    expect(pending.findNextWaitingOffset(queue, 0, 'kim')).toBe(-1);
  });
});

describe('secondsUntil', () => {
  it('adds up the songs in between, unless a length is unknown', () => {
    const queue = [100, 60, undefined, 30].map((durationSeconds) => ({ durationSeconds }));
    expect(secondsUntil(queue, 0, 1, 40)).toBe(60);
    expect(secondsUntil(queue, 0, 2, 40)).toBe(120);
    expect(secondsUntil(queue, 0, 3, 40)).toBeNull();
    expect(secondsUntil(queue, 3, 2, 0)).toBe(130);
  });
});

describe('shuffleNextRound', () => {
  it('keeps every song and never repeats the last one right away', () => {
    const queue = songs('a', 'b', 'c');
    for (let run = 0; run < 50; run += 1) {
      const next = shuffleNextRound(queue, 2);
      expect(next[0].videoId).not.toBe('c');
      expect([...ids(next)].sort().join('')).toBe('abc');
    }
    expect(shuffleNextRound(songs('a'), 0)).toHaveLength(1);
  });
});

describe('restoreToQueue', () => {
  const [a, b, c] = songs('a', 'b', 'c');

  it('puts songs back and keeps the current one', () => {
    const before = restoreToQueue([b, c], 0, [{ index: 0, item: a }]);
    expect(ids(before.queue)).toBe('abc');
    expect(before.currentIndex).toBe(1);

    const after = restoreToQueue([a, b], 0, [{ index: 2, item: c }]);
    expect(ids(after.queue)).toBe('abc');
    expect(after.currentIndex).toBe(0);
  });

  it('keeps songs added since and skips those that are queued again', () => {
    const [d] = songs('d');
    const result = restoreToQueue([d, b], 0, [
      { index: 0, item: a },
      { index: 1, item: b },
      { index: 2, item: c }
    ]);
    expect(ids(result.queue)).toBe('adcb');
    expect(result.queue[result.currentIndex]).toBe(d);
  });
});

describe('getUpNextTitle', () => {
  it('wraps around unless the order is not known yet', () => {
    const queue = [request('a'), ...songs('b')];
    expect(getUpNextTitle(queue, 0, true)).toBe('Song b');
    expect(getUpNextTitle(queue, 1, false)).toBe('a');
    expect(getUpNextTitle(queue, 1, true)).toBe('');
    expect(getUpNextTitle(songs('a'), 0, false)).toBe('');
    expect(getUpNextTitle(queue, -1, false)).toBe('');
  });
});

describe('PendingRequests undo', () => {
  it('counts a request again once it is put back', () => {
    const pending = new PendingRequests();
    const item = request('a');
    pending.add('Viewer');
    const revert = pending.settle(item);
    pending.forgetMissing(new Set());
    expect(pending.count('Viewer')).toBe(0);

    revert();
    expect(pending.count('Viewer')).toBe(1);
    expect(pending.findLastWaiting([item], -1, 'Viewer')).toBe(0);
  });

  it('does not count a request that was already played', () => {
    const pending = new PendingRequests();
    const item = request('a');
    pending.add('Viewer');
    pending.settle(item);
    const revert = pending.settle(item);
    pending.forgetMissing(new Set());

    revert();
    expect(pending.count('Viewer')).toBe(0);
    expect(pending.findLastWaiting([item], -1, 'Viewer')).toBe(-1);
  });
});
