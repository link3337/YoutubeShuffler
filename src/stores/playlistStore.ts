import { create } from 'zustand';
import type { OverlayProgress } from '../../src-tauri/overlay/render.js';
import type { MessageState, VideoItem } from '../types';

type NowPlaying = { title: string; videoId: string };
type UndoOffer = {
  text: string;
  run: () => void;
  /** Whether it changes the queue, and so makes no sense once another queue is loaded. */
  affectsQueue: boolean;
};
type SavedQueueSession = { queue: VideoItem[]; currentIndex: number };

const DEFAULT_NOW_PLAYING: NowPlaying = {
  title: '(nothing)',
  videoId: ''
};
const STORAGE_KEY = 'ytpl_last';
const NOW_PLAYING_FOLDER_STORAGE_KEY = 'ytpl_now_playing_folder';
const NOW_PLAYING_TEMPLATE_STORAGE_KEY = 'ytpl_now_playing_template';
const LOOP_CURRENT_SONG_STORAGE_KEY = 'ytpl_loop_current_song';
const DEFAULT_NOW_PLAYING_TEMPLATE = '<title>';

const RESHUFFLE_AT_END_STORAGE_KEY = 'ytpl_reshuffle_at_end';

const readFlag = (key: string): boolean => {
  try {
    return localStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
};

type PlaylistStoreState = {
  manualInput: string;
  queue: VideoItem[];
  currentIndex: number;
  loopCurrentSong: boolean;
  reshuffleAtEnd: boolean;
  status: string;
  message: MessageState | null;
  nowPlaying: NowPlaying;
  lastPlayed: NowPlaying | null;
  /** Null until the current song has started. */
  progress: OverlayProgress | null;
  undo: UndoOffer | null;
  nowPlayingFolder: string;
  nowPlayingTemplate: string;
  setManualInput: (value: string) => void;
  setQueue: (value: VideoItem[]) => void;
  setCurrentIndex: (value: number) => void;
  setLoopCurrentSong: (value: boolean) => void;
  setReshuffleAtEnd: (value: boolean) => void;
  setStatus: (value: string) => void;
  updateMessage: (text: string, ok?: boolean) => void;
  setNowPlaying: (value: NowPlaying) => void;
  setProgress: (value: OverlayProgress | null) => void;
  offerUndo: (value: UndoOffer) => void;
  dismissUndo: () => void;
  setNowPlayingFolder: (value: string) => void;
  setNowPlayingTemplate: (value: string) => void;
  initializeNowPlayingFolder: () => void;
  initializeNowPlayingTemplate: () => void;
  setNowPlayingFolderAndPersist: (value: string) => void;
  setNowPlayingTemplateAndPersist: (value: string) => void;
  resetNowPlayingTemplateAndPersist: () => void;
  clearNowPlayingFolderAndPersist: () => void;
  saveQueueSession: (queue: VideoItem[], currentIndex: number) => void;
  restoreQueueSession: () => SavedQueueSession | null;
  clearQueueSession: () => void;
  resetPlaylistState: () => void;
};

/** Playing the same song again does not make it the last one. */
const changeNowPlaying = (
  { nowPlaying, lastPlayed }: Pick<PlaylistStoreState, 'nowPlaying' | 'lastPlayed'>,
  next: NowPlaying
) => ({
  nowPlaying: next,
  lastPlayed: nowPlaying.videoId && nowPlaying.videoId !== next.videoId ? nowPlaying : lastPlayed
});

export const usePlaylistStore = create<PlaylistStoreState>()((set) => ({
  manualInput: '',
  queue: [],
  currentIndex: -1,
  loopCurrentSong: readFlag(LOOP_CURRENT_SONG_STORAGE_KEY),
  reshuffleAtEnd: readFlag(RESHUFFLE_AT_END_STORAGE_KEY),
  status: '',
  message: null,
  nowPlaying: DEFAULT_NOW_PLAYING,
  lastPlayed: null,
  progress: null,
  undo: null,
  nowPlayingFolder: '',
  nowPlayingTemplate: DEFAULT_NOW_PLAYING_TEMPLATE,
  setManualInput: (value) => set({ manualInput: value }),
  setQueue: (value) => set({ queue: value }),
  setCurrentIndex: (value) => set({ currentIndex: value }),
  setLoopCurrentSong: (value) => {
    set({ loopCurrentSong: value });
    try {
      localStorage.setItem(LOOP_CURRENT_SONG_STORAGE_KEY, String(value));
    } catch {
      // Ignore localStorage failures.
    }
  },
  setReshuffleAtEnd: (value) => {
    set({ reshuffleAtEnd: value });
    try {
      localStorage.setItem(RESHUFFLE_AT_END_STORAGE_KEY, String(value));
    } catch {
      // Ignore localStorage failures.
    }
  },
  setStatus: (value) => set({ status: value }),
  updateMessage: (text, ok = false) => set({ message: text ? { text, ok } : null }),
  setNowPlaying: (value) => set((state) => changeNowPlaying(state, value)),
  setProgress: (value) => set({ progress: value }),
  offerUndo: (value) => set({ undo: value }),
  dismissUndo: () => set({ undo: null }),
  setNowPlayingFolder: (value) => set({ nowPlayingFolder: value }),
  setNowPlayingTemplate: (value) => set({ nowPlayingTemplate: value }),
  initializeNowPlayingFolder: () => {
    try {
      const stored = localStorage.getItem(NOW_PLAYING_FOLDER_STORAGE_KEY);
      if (stored) {
        set({ nowPlayingFolder: stored });
      }
    } catch {
      // Ignore localStorage failures.
    }
  },
  initializeNowPlayingTemplate: () => {
    try {
      const stored = localStorage.getItem(NOW_PLAYING_TEMPLATE_STORAGE_KEY);
      if (stored) {
        set({ nowPlayingTemplate: stored });
      }
    } catch {
      // Ignore localStorage failures.
    }
  },
  setNowPlayingFolderAndPersist: (value) => {
    set({ nowPlayingFolder: value });
    try {
      localStorage.setItem(NOW_PLAYING_FOLDER_STORAGE_KEY, value);
    } catch {
      // Ignore localStorage failures.
    }
  },
  setNowPlayingTemplateAndPersist: (value) => {
    const nextTemplate = value || DEFAULT_NOW_PLAYING_TEMPLATE;
    set({ nowPlayingTemplate: nextTemplate });
    try {
      localStorage.setItem(NOW_PLAYING_TEMPLATE_STORAGE_KEY, nextTemplate);
    } catch {
      // Ignore localStorage failures.
    }
  },
  resetNowPlayingTemplateAndPersist: () => {
    set({ nowPlayingTemplate: DEFAULT_NOW_PLAYING_TEMPLATE });
    try {
      localStorage.removeItem(NOW_PLAYING_TEMPLATE_STORAGE_KEY);
    } catch {
      // Ignore localStorage failures.
    }
  },
  clearNowPlayingFolderAndPersist: () => {
    set({ nowPlayingFolder: '' });
    try {
      localStorage.removeItem(NOW_PLAYING_FOLDER_STORAGE_KEY);
    } catch {
      // Ignore localStorage failures.
    }
  },
  saveQueueSession: (queue, currentIndex) => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          savedAt: new Date().toISOString(),
          queue,
          currentIndex
        })
      );
    } catch {
      // Ignore localStorage failures.
    }
  },
  restoreQueueSession: () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return null;
      }

      const saved = JSON.parse(raw) as { queue?: VideoItem[]; currentIndex?: number };
      if (!Array.isArray(saved.queue) || !saved.queue.length) {
        return null;
      }

      const restoredQueue = saved.queue;
      const restoredIndex = Math.min(
        Math.max(saved.currentIndex ?? 0, 0),
        restoredQueue.length - 1
      );

      return {
        queue: restoredQueue,
        currentIndex: restoredIndex
      };
    } catch {
      return null;
    }
  },
  clearQueueSession: () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore localStorage failures.
    }
  },
  resetPlaylistState: () =>
    ((): void => {
      try {
        localStorage.setItem(LOOP_CURRENT_SONG_STORAGE_KEY, 'false');
      } catch {
        // Ignore localStorage failures.
      }

      set((state) => ({
        manualInput: '',
        queue: [],
        currentIndex: -1,
        loopCurrentSong: false,
        status: '',
        message: null,
        ...changeNowPlaying(state, DEFAULT_NOW_PLAYING)
      }));
    })()
}));

export const selectQueue = (s: PlaylistStoreState) => s.queue;
export const selectCurrentIndex = (s: PlaylistStoreState) => s.currentIndex;
export const selectLoopCurrentSong = (s: PlaylistStoreState) => s.loopCurrentSong;
export const selectNowPlaying = (s: PlaylistStoreState) => s.nowPlaying;

export const getPlaylistStoreState = () => usePlaylistStore.getState();
export const getQueue = () => usePlaylistStore.getState().queue;
export const setQueueState = (q: VideoItem[]) => usePlaylistStore.getState().setQueue(q);
export const getCurrentIndex = () => usePlaylistStore.getState().currentIndex;
export const setCurrentIndexState = (i: number) => usePlaylistStore.getState().setCurrentIndex(i);
export const toggleLoopCurrentSong = () => {
  const s = usePlaylistStore.getState();
  s.setLoopCurrentSong(!s.loopCurrentSong);
};
