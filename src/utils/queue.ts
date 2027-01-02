import type { VideoItem } from '../types';
import { fisherYatesShuffle, isPrivateVideoTitle, uniqueBy } from './playlist';

const REQUEST_TITLE_PATTERN = /^\[Request by ([^\]]+)\]\s+/i;

export function isRequestItem(item: VideoItem): boolean {
  return REQUEST_TITLE_PATTERN.test((item.title || '').trim());
}

export function formatRequestTitle(requestedBy: string, title: string): string {
  return `[Request by ${requestedBy}] ${title}`;
}

export function parseRequestTitle(item: VideoItem): { requestedBy: string; title: string } {
  const title = (item.title || item.videoId || '').trim();
  const match = REQUEST_TITLE_PATTERN.exec(title);
  return { requestedBy: match?.[1] ?? '', title: match ? title.slice(match[0].length) : title };
}

function toRequesterKey(requestedBy: string): string {
  return requestedBy.trim().toLowerCase();
}

export function collectVideoIds(items: VideoItem[]): Set<string> {
  return new Set(items.map((item) => item.videoId).filter((id): id is string => Boolean(id)));
}

export function findNewItems(
  saved: VideoItem[],
  syncedVideoIds: string[],
  fetched: VideoItem[]
): VideoItem[] {
  const known = new Set([...collectVideoIds(saved), ...syncedVideoIds]);
  return uniqueBy(fetched, (item) => item.videoId).filter(
    (item) => item.videoId && !known.has(item.videoId)
  );
}

/** Drops unavailable videos and duplicates. */
export function selectPlayableItems(items: VideoItem[]): {
  items: VideoItem[];
  unavailableCount: number;
} {
  const available = items.filter((item) => !isPrivateVideoTitle(item.title));
  return {
    items: uniqueBy(available, (item) => item.videoId),
    unavailableCount: items.length - available.length
  };
}

/** Returns the next index in the given direction, wrapping around, or -1. */
export function findAdjacentPlayableIndex(
  queue: VideoItem[],
  startIndex: number,
  direction: 1 | -1,
  failedVideoIds: ReadonlySet<string>
): number {
  const total = queue.length;
  for (let step = 1; step <= total; step += 1) {
    const candidate = (startIndex + direction * step + total) % total;
    const videoId = queue[candidate]?.videoId;
    if (videoId && !failedVideoIds.has(videoId)) {
      return candidate;
    }
  }

  return -1;
}

/** A new order for the next round that does not start with the song that just played. */
export function shuffleNextRound(queue: VideoItem[], currentIndex: number): VideoItem[] {
  const shuffled = fisherYatesShuffle([...queue]);
  return shuffled.length > 1 && shuffled[0] === queue[currentIndex]
    ? [...shuffled.slice(1), shuffled[0]]
    : shuffled;
}

/** Seconds until the song `offset` places after the current one, or null when unknown. */
export function secondsUntil(
  queue: VideoItem[],
  currentIndex: number,
  offset: number,
  elapsedSeconds: number
): number | null {
  let total = -elapsedSeconds;
  for (let step = 0; step < offset; step += 1) {
    const duration = queue[(currentIndex + step) % queue.length]?.durationSeconds;
    if (!duration) {
      return null;
    }
    total += duration;
  }
  return Math.max(0, total);
}

function insertAt(queue: VideoItem[], index: number, items: VideoItem[]): VideoItem[] {
  return [...queue.slice(0, index), ...items, ...queue.slice(index)];
}

function indexAfterCurrent(queue: VideoItem[], currentIndex: number): number {
  return Math.min(Math.max(currentIndex + 1, 0), queue.length);
}

export function insertItems(
  queue: VideoItem[],
  currentIndex: number,
  items: VideoItem[],
  playNext: boolean
): VideoItem[] {
  return insertAt(queue, playNext ? indexAfterCurrent(queue, currentIndex) : queue.length, items);
}

/** Requests play right after the current song, in the order they came in. */
export function insertRequest(
  queue: VideoItem[],
  currentIndex: number,
  request: VideoItem
): VideoItem[] {
  let index = indexAfterCurrent(queue, currentIndex);
  while (index < queue.length && isRequestItem(queue[index])) {
    index += 1;
  }
  return insertAt(queue, index, [request]);
}

/** Returns the same array when there is nothing to change. */
export function renameRequest(
  queue: VideoItem[],
  videoId: string,
  requestedBy: string,
  title: string
): VideoItem[] {
  const nextTitle = formatRequestTitle(requestedBy, title);
  const needsRename = (item: VideoItem) =>
    item.videoId === videoId && isRequestItem(item) && item.title !== nextTitle;

  return queue.some(needsRename)
    ? queue.map((item) => (needsRename(item) ? { ...item, title: nextTitle } : item))
    : queue;
}

/** Moves one song so that it ends up at `to`. The current song stays current. */
export function moveInQueue(
  queue: VideoItem[],
  currentIndex: number,
  from: number,
  to: number
): { queue: VideoItem[]; currentIndex: number } {
  const nextQueue = insertAt(
    queue.filter((_, index) => index !== from),
    to,
    [queue[from]]
  );

  if (from === currentIndex) {
    return { queue: nextQueue, currentIndex: to };
  }
  const withoutMoved = from < currentIndex ? currentIndex - 1 : currentIndex;
  return {
    queue: nextQueue,
    currentIndex: to <= withoutMoved ? withoutMoved + 1 : withoutMoved
  };
}

/** When the current song is removed, the one that takes its place becomes current. */
export function removeFromQueue(
  queue: VideoItem[],
  currentIndex: number,
  indices: ReadonlySet<number>
): { queue: VideoItem[]; currentIndex: number; removedCurrent: boolean } {
  const nextQueue = queue.filter((_, index) => !indices.has(index));
  const removedBefore = [...indices].filter((index) => index >= 0 && index < currentIndex).length;

  return {
    queue: nextQueue,
    currentIndex: Math.min(currentIndex - removedBefore, nextQueue.length - 1),
    removedCurrent: indices.has(currentIndex)
  };
}

export type RemovedItem = { index: number; item: VideoItem };

/** Puts items back near their old place. The queue may have changed since they were removed. */
export function restoreToQueue(
  queue: VideoItem[],
  currentIndex: number,
  removed: RemovedItem[]
): { queue: VideoItem[]; currentIndex: number } {
  const queuedIds = collectVideoIds(queue);
  const nextQueue = [...queue];
  let nextIndex = currentIndex;
  for (const { index, item } of removed) {
    if (item.videoId && queuedIds.has(item.videoId)) {
      continue;
    }
    const position = Math.min(index, nextQueue.length);
    nextQueue.splice(position, 0, item);
    if (position <= nextIndex) {
      nextIndex += 1;
    }
  }
  return { queue: nextQueue, currentIndex: nextIndex };
}

/** Returns '' when nothing follows, or when what follows is not known yet. */
export function getUpNextTitle(
  queue: VideoItem[],
  currentIndex: number,
  reshuffleAtEnd: boolean
): string {
  const isLast = currentIndex >= queue.length - 1;
  if (currentIndex < 0 || queue.length < 2 || (isLast && reshuffleAtEnd)) {
    return '';
  }
  return parseRequestTitle(queue[isLast ? 0 : currentIndex + 1]).title;
}

/** Counts how many requests each chatter still has waiting. */
export class PendingRequests {
  private counts = new Map<string, number>();
  private settledVideoIds = new Set<string>();

  count(requestedBy: string): number {
    return this.counts.get(toRequesterKey(requestedBy)) ?? 0;
  }

  add(requestedBy: string): void {
    const key = toRequesterKey(requestedBy);
    if (key) {
      this.counts.set(key, this.count(key) + 1);
    }
  }

  /**
   * Call when a queue item was played or removed. Each request only counts once. Returns a
   * function that reverts this, for items that are put back.
   */
  settle(item: VideoItem): () => void {
    const requestedBy = REQUEST_TITLE_PATTERN.exec((item.title || '').trim())?.[1];
    const { videoId } = item;
    if (!videoId || !requestedBy) {
      return () => {};
    }
    if (this.settledVideoIds.has(videoId)) {
      return () => void this.settledVideoIds.add(videoId);
    }

    const wasCounted = this.count(requestedBy) > 0;
    this.settledVideoIds.add(videoId);
    if (wasCounted) {
      this.counts.set(toRequesterKey(requestedBy), this.count(requestedBy) - 1);
    }
    return () => {
      this.settledVideoIds.delete(videoId);
      if (wasCounted) {
        this.add(requestedBy);
      }
    };
  }

  /** Finds the last song this chatter requested that has not been played yet, or -1. */
  findLastWaiting(queue: VideoItem[], currentIndex: number, requestedBy: string): number {
    return queue.findLastIndex(
      (item, index) => index !== currentIndex && this.isWaiting(item, requestedBy)
    );
  }

  /** How many places after the current song this chatter's next request plays, or -1. */
  findNextWaitingOffset(queue: VideoItem[], currentIndex: number, requestedBy: string): number {
    for (let offset = 1; offset < queue.length; offset += 1) {
      if (this.isWaiting(queue[(currentIndex + offset) % queue.length], requestedBy)) {
        return offset;
      }
    }
    return -1;
  }

  private isWaiting(item: VideoItem, requestedBy: string): boolean {
    return (
      toRequesterKey(parseRequestTitle(item).requestedBy) === toRequesterKey(requestedBy) &&
      !this.settledVideoIds.has(item.videoId ?? '')
    );
  }

  /** Lets a song that has left the queue be requested again. */
  forgetMissing(queuedVideoIds: ReadonlySet<string>): void {
    for (const videoId of this.settledVideoIds) {
      if (!queuedVideoIds.has(videoId)) {
        this.settledVideoIds.delete(videoId);
      }
    }
  }

  reset(): void {
    this.counts.clear();
    this.settledVideoIds.clear();
  }
}
