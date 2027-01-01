import type { VideoItem } from '../types';
import { extractVideoIdFromLine, formatDuration } from './playlist';
import { parseRequestTitle } from './queue';

/** From least to most trusted. Each role may also do everything the roles before it may. */
const ROLES = ['everyone', 'follower', 'subscriber', 'vip', 'moderator', 'broadcaster'] as const;

export type ChatRole = (typeof ROLES)[number];
export type Permission = ChatRole | 'off';

const COMMAND_NAMES = {
  request: ['sr', 'songrequest'],
  currentSong: ['currentsong'],
  lastSong: ['lastsong'],
  queue: ['queue'],
  when: ['when'],
  wrongSong: ['wrongsong'],
  voteSkip: ['voteskip'],
  skip: ['skip']
} as const;

export type ChatCommand = keyof typeof COMMAND_NAMES;

export const DEFAULT_PERMISSIONS: Record<ChatCommand, Permission> = {
  request: 'everyone',
  currentSong: 'everyone',
  lastSong: 'everyone',
  queue: 'everyone',
  when: 'everyone',
  wrongSong: 'everyone',
  voteSkip: 'off',
  skip: 'moderator'
};

export function parseChatCommand(text: string): { command: ChatCommand; argument: string } | null {
  const match = /^!([a-z]+)(?:\s+(.*))?$/i.exec(text.trim());
  const name = match?.[1].toLowerCase();
  for (const [command, names] of Object.entries(COMMAND_NAMES)) {
    if ((names as readonly string[]).includes(name ?? '')) {
      return { command: command as ChatCommand, argument: match?.[2]?.trim() ?? '' };
    }
  }
  return null;
}

/** Chat messages do not say who follows the channel, so that may need a separate check. */
export function checkPermission(
  permission: Permission,
  role: ChatRole
): 'allowed' | 'denied' | 'followers-only' {
  if (permission === 'off') {
    return 'denied';
  }
  if (ROLES.indexOf(role) >= ROLES.indexOf(permission)) {
    return 'allowed';
  }
  return permission === 'follower' ? 'followers-only' : 'denied';
}

/**
 * Tells links and video IDs from song names. Many one-word names also look like an ID, so a
 * bare ID needs the exact length and something other than a capitalized or lowercase word.
 */
export function parseSongRequest(input: string): { videoId: string } | { query: string } | null {
  const text = input.trim();
  if (!text) {
    return null;
  }

  const videoId = extractVideoIdFromLine(text);
  const isBareText = videoId === text;
  if (videoId && (!isBareText || (text.length === 11 && !/^[A-Z]?[a-z]+$/.test(text)))) {
    return { videoId };
  }
  return /^https?:\/\/|^www\./i.test(text) ? null : { query: text };
}

const UP_NEXT_COUNT = 3;

export function describeUpNext(
  queue: VideoItem[],
  currentIndex: number,
  reshuffleAtEnd = false
): string {
  // The order after the last song is not known yet when the queue is shuffled again.
  const known = reshuffleAtEnd ? queue.length - 1 - Math.max(currentIndex, 0) : queue.length - 1;
  const count = Math.min(UP_NEXT_COUNT, known);
  if (count < 1) {
    return queue.length > 1
      ? 'The queue is shuffled again after this song.'
      : 'Nothing is up next.';
  }

  const songs = Array.from({ length: count }, (_, offset) => {
    const item = queue[(Math.max(currentIndex, 0) + 1 + offset) % queue.length];
    const { title, requestedBy } = parseRequestTitle(item);
    const shortTitle = title.length > 80 ? `${title.slice(0, 79)}…` : title;
    return `${offset + 1}. ${shortTitle}${requestedBy ? ` (${requestedBy})` : ''}`;
  });
  return `Up next: ${songs.join(' | ')}`;
}

export type RequestWait = {
  title: string;
  songsBefore: number;
  /** Null when a song before it has no known length. */
  seconds: number | null;
  afterReshuffle: boolean;
};

export function describeWait(wait: RequestWait | null): string {
  if (!wait) {
    return 'you have no request waiting in the queue.';
  }
  if (wait.afterReshuffle) {
    return `${wait.title} plays after the queue is shuffled again.`;
  }

  const position =
    wait.songsBefore === 0
      ? 'is next'
      : `plays after ${wait.songsBefore} more song${wait.songsBefore === 1 ? '' : 's'}`;
  return `${wait.title} ${position}${wait.seconds === null ? '' : `, in about ${formatDuration(wait.seconds)}`}.`;
}

/** Collects votes to skip one song. Another song starts from zero. */
export class SkipVotes {
  private videoId = '';
  private voters = new Set<string>();

  /** Returns the number of votes, or null when this viewer has already voted. */
  add(videoId: string, voterId: string): number | null {
    if (this.videoId !== videoId) {
      this.videoId = videoId;
      this.voters.clear();
    }
    if (this.voters.has(voterId)) {
      return null;
    }
    this.voters.add(voterId);
    return this.voters.size;
  }

  reset(): void {
    this.voters.clear();
  }
}
