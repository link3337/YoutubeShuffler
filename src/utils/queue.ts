import type { VideoItem } from '../types';
import { isPrivateVideoTitle, uniqueBy } from './playlist';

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

  /** Call when a queue item was played or removed. Each request only counts once. */
  settle(item: VideoItem): void {
    const requestedBy = REQUEST_TITLE_PATTERN.exec((item.title || '').trim())?.[1];
    if (!item.videoId || !requestedBy || this.settledVideoIds.has(item.videoId)) {
      return;
    }

    this.settledVideoIds.add(item.videoId);
    this.counts.set(toRequesterKey(requestedBy), Math.max(0, this.count(requestedBy) - 1));
  }

  /** Finds the last song this chatter requested that has not been played yet, or -1. */
  findLastWaiting(queue: VideoItem[], currentIndex: number, requestedBy: string): number {
    const key = toRequesterKey(requestedBy);
    return queue.findLastIndex(
      (item, index) =>
        index !== currentIndex &&
        toRequesterKey(parseRequestTitle(item).requestedBy) === key &&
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
