import { formatDurationClock, sanitizeTitleForTextFile } from './playlist';
import { safeInvoke } from './tauri';

export type FoundSong = { videoId: string; title: string; durationSeconds?: number };

type LookupResult = {
  id: string;
  title?: string | null;
  artists?: string[] | null;
  channel?: string | null;
  duration?: number | null;
};

function toSong(result: LookupResult): FoundSong {
  const title = sanitizeTitleForTextFile(result.title ?? '') || result.id;
  const artist = result.artists?.[0];
  return {
    videoId: result.id,
    title:
      artist && !title.toLowerCase().includes(artist.toLowerCase())
        ? `${artist} - ${title}`
        : title,
    durationSeconds: result.duration ?? undefined
  };
}

/** Finds the best match among official releases on YouTube Music. Desktop only. */
export async function searchSong(query: string, maxSeconds: number): Promise<FoundSong | null> {
  const result = await safeInvoke<LookupResult | null>('search_song', { query, maxSeconds });
  return result ? toSong(result) : null;
}

/** Desktop only. Returns null for videos that do not exist or are private. */
export async function lookUpVideo(videoId: string): Promise<FoundSong | null> {
  const result = await safeInvoke<LookupResult | null>('look_up_video', { videoId });
  return result?.channel ? toSong(result) : null;
}

/** Returns why a song is not allowed, or null. Live streams have no length. */
export function checkSongLength(song: FoundSong, maxSeconds: number): string | null {
  if (maxSeconds <= 0) {
    return null;
  }
  if (!song.durationSeconds) {
    return 'live streams cannot be requested.';
  }
  return song.durationSeconds > maxSeconds
    ? `that song is too long (${formatDurationClock(song.durationSeconds)}). The limit is ${formatDurationClock(maxSeconds)}.`
    : null;
}
