const STORAGE_KEY = 'ytpl_song_tempos';
const MIN_BPM = 40;
const MAX_BPM = 240;

/** Beats per minute by video id. */
export type SongTempos = Record<string, number>;

export function loadSongTempos(): SongTempos {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export function saveSongTempo(videoId: string, bpm: number): SongTempos {
  const tempos = { ...loadSongTempos(), [videoId]: bpm };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tempos));
  return tempos;
}

export const isPossibleTempo = (bpm: number) => bpm >= MIN_BPM && bpm <= MAX_BPM;

/** A GIF does not say how fast it dances, so its own speed is taken to fit 120 BPM. */
export const getGifSpeed = (bpm: number | undefined) =>
  bpm ? Math.min(Math.max(bpm / 120, 0.5), 2) : 1;
