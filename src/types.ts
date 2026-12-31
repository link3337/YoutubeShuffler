export type VideoItem = {
  videoId?: string;
  title?: string;
  durationSeconds?: number;
};

export type ImportedPlaylistSource = 'yt-dlp' | 'html' | 'manual' | 'shared';

export type ImportedPlaylistSummary = {
  id: string;
  name: string;
  source: ImportedPlaylistSource;
  importedAt: string;
  itemCount: number;
  /** The YouTube playlist it can be refreshed from. */
  playlistId?: string;
};

export type ImportedPlaylistRecord = ImportedPlaylistSummary & {
  items: VideoItem[];
  /** What was on YouTube last time, so songs removed here do not come back. */
  syncedVideoIds?: string[];
};

export type MessageState = {
  text: string;
  ok: boolean;
};
