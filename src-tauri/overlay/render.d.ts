export type OverlayProgress = {
  /** Seconds into the song at the time `at`. */
  position: number;
  duration: number;
  playing: boolean;
  /** Milliseconds, as returned by Date.now(). */
  at: number;
};

/** Matches `Song` in overlay.rs. */
export type OverlaySong = {
  videoId: string;
  title: string;
  artist: string;
  requestedBy: string;
  next: string;
  showThumbnail: boolean;
  colors: { background: string; text: string; accent: string } | null;
  progress: OverlayProgress | null;
  /** File next to the page, or '' for none. */
  gif: string;
  dancing: boolean;
  /** 1 is the GIF's own speed. */
  gifSpeed: number;
};

export function renderOverlay(
  root: Document | ShadowRoot,
  song: OverlaySong,
  thumbnailUrl?: string,
  gifUrl?: string
): void;
