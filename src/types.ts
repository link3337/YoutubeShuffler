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
};

export type ImportedPlaylistRecord = ImportedPlaylistSummary & {
  items: VideoItem[];
};

export type MessageState = {
  text: string;
  ok: boolean;
};
