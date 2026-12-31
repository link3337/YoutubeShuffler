import { Box } from '@mantine/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import '../App.css';
import {
  selectCurrentIndex,
  selectLoopCurrentSong,
  selectNowPlaying,
  selectQueue,
  usePlaylistStore
} from '../stores/playlistStore';
import { useTwitchStore } from '../stores/twitchStore';
import type { ImportedPlaylistSummary, MessageState, VideoItem } from '../types';
import {
  addItemsToImportedPlaylist,
  deleteImportedPlaylist,
  getImportedPlaylist,
  getImportedVideoTitles,
  listImportedPlaylists,
  removeItemFromImportedPlaylist,
  renameImportedPlaylist,
  saveImportedPlaylist
} from '../utils/importedPlaylistsDb';
import {
  downloadJson,
  extractPlaylistId,
  extractVideoIdFromLine,
  fetchYouTubeVideoTitle,
  fisherYatesShuffle,
  isPrivateVideoTitle,
  parsePlaylistHtml,
  parseSharedPlaylist,
  parseYtDlpJson,
  sanitizeTitleForTextFile,
  uniqueBy
} from '../utils/playlist';
import { safeInvoke } from '../utils/tauri';
import {
  canUseWebNowPlayingFileOutput,
  clearWebNowPlayingFileHandle,
  getWebNowPlayingFilePermission,
  loadWebNowPlayingFileHandle,
  pickWebNowPlayingFile,
  requestWebNowPlayingFilePermission,
  saveWebNowPlayingFileHandle,
  writeToWebNowPlayingFile
} from '../utils/webNowPlayingFile';
import { useTwitchRequests } from './hooks/useTwitchRequests';
import { PlayerQueueSection } from './PlayerQueueSection';

const NOW_PLAYING_FILE_NAME = 'current_song.txt';
const REQUEST_TITLE_PATTERN = /^\[Request by [^\]]+\]\s+/i;
const REQUEST_TITLE_EXTRACT_PATTERN = /^\[Request by ([^\]]+)\]\s+/i;

function collectVideoIds(items: VideoItem[]): Set<string> {
  return new Set(items.map((item) => item.videoId).filter((id): id is string => Boolean(id)));
}

function isRequestQueueItem(item: VideoItem): boolean {
  return REQUEST_TITLE_PATTERN.test((item.title || '').trim());
}

function getRequesterKeyFromItem(item: VideoItem): string | null {
  const title = (item.title || '').trim();
  const match = REQUEST_TITLE_EXTRACT_PATTERN.exec(title);
  if (!match?.[1]) {
    return null;
  }

  const requesterKey = match[1].trim().toLowerCase();
  return requesterKey || null;
}

type YTPlayerInstance = {
  loadVideoById: (args: { videoId: string }) => void;
  playVideo?: () => void;
  pauseVideo?: () => void;
  getPlayerState?: () => number;
};

type YTPlayerReadyEvent = {
  target: YTPlayerInstance;
};

type YTNamespace = {
  Player: new (
    element: HTMLDivElement,
    options: {
      videoId: string;
      playerVars?: { autoplay?: number; controls?: number; rel?: number; playsinline?: number };
      events?: {
        onReady?: (event: YTPlayerReadyEvent) => void;
        onStateChange?: (event: { data: number }) => void;
        onError?: () => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    PLAYING: number;
    PAUSED: number;
    ENDED: number;
  };
};

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

type PlaylistShufflerAppProps = {
  isDarkMode: boolean;
  onToggleTheme: (isDark: boolean) => void;
};

export type PlaylistShufflerOutletContext = {
  manualInput: string;
  setManualInput: (value: string) => void;
  queue: VideoItem[];
  currentIndex: number;
  loopCurrentSong: boolean;
  setLoopCurrentSong: (value: boolean) => void;
  status: string;
  message: MessageState | null;
  nowPlaying: { title: string; videoId: string };
  playerContainerRef: React.RefObject<HTMLDivElement | null>;
  playIndex: (index: number) => void;
  handleImportYtdlp: () => void;
  handleImportHtml: () => void;
  handleImportUrl: (input: string) => Promise<boolean>;
  previousVideo: () => void;
  nextVideo: () => void;
  reshuffleKeepCurrent: () => void;
  handleExportQueue: () => void;
  handleLoadManual: () => void;
  handleClear: () => void;
  importedPlaylists: ImportedPlaylistSummary[];
  handleLoadImportedPlaylist: (id: string) => void;
  handleDeleteImportedPlaylist: (id: string) => void;
  handleExportImportedPlaylist: (id: string) => void;
  handleRenameImportedPlaylist: (id: string, nextName: string) => void;
  handleAddSongToImportedPlaylist: (
    id: string,
    input: string
  ) => Promise<{ ok: boolean; text: string }>;
  handleSaveQueueAsPlaylist: () => void;
  handleAddManualToQueue: (playNext: boolean) => void;
  isDarkMode: boolean;
  onToggleTheme: (isDark: boolean) => void;
  connectTwitchChat: () => void;
  disconnectTwitchChat: () => void;
  nowPlayingFolder: string;
  nowPlayingFilePath: string;
  isWebNowPlayingMode: boolean;
  nowPlayingTemplate: string;
  needsWebNowPlayingReauth: boolean;
  handleNowPlayingTemplateChange: (value: string) => void;
  handleResetNowPlayingTemplate: () => void;
  handleChooseNowPlayingFolder: () => void;
  handleClearNowPlayingFolder: () => void;
  handleReauthorizeWebNowPlayingFile: () => void;
};

export default function PlaylistShufflerApp({
  isDarkMode,
  onToggleTheme
}: PlaylistShufflerAppProps) {
  const location = useLocation();
  const isHomeRoute = location.pathname.toLowerCase() === '/home';
  const isTauriRuntime =
    typeof window !== 'undefined' &&
    Boolean((window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);
  const isWebNowPlayingMode = !isTauriRuntime;
  const maxRequestsPerUser = useTwitchStore((state) => state.maxRequestsPerUser);

  const manualInput = usePlaylistStore((state) => state.manualInput);
  const setManualInput = usePlaylistStore((state) => state.setManualInput);
  const queue = usePlaylistStore(selectQueue);
  const setQueue = usePlaylistStore((state) => state.setQueue);
  const currentIndex = usePlaylistStore(selectCurrentIndex);
  const setCurrentIndex = usePlaylistStore((state) => state.setCurrentIndex);
  const loopCurrentSong = usePlaylistStore(selectLoopCurrentSong);
  const setLoopCurrentSong = usePlaylistStore((state) => state.setLoopCurrentSong);
  const status = usePlaylistStore((state) => state.status);
  const setStatus = usePlaylistStore((state) => state.setStatus);
  const message = usePlaylistStore((state) => state.message);
  const nowPlaying = usePlaylistStore(selectNowPlaying);
  const setNowPlaying = usePlaylistStore((state) => state.setNowPlaying);
  const nowPlayingFolder = usePlaylistStore((state) => state.nowPlayingFolder);
  const nowPlayingTemplate = usePlaylistStore((state) => state.nowPlayingTemplate);
  const updateMessage = usePlaylistStore((state) => state.updateMessage);
  const resetPlaylistState = usePlaylistStore((state) => state.resetPlaylistState);
  const initializeNowPlayingFolder = usePlaylistStore((state) => state.initializeNowPlayingFolder);
  const initializeNowPlayingTemplate = usePlaylistStore(
    (state) => state.initializeNowPlayingTemplate
  );
  const setNowPlayingFolderAndPersist = usePlaylistStore(
    (state) => state.setNowPlayingFolderAndPersist
  );
  const setNowPlayingTemplateAndPersist = usePlaylistStore(
    (state) => state.setNowPlayingTemplateAndPersist
  );
  const resetNowPlayingTemplateAndPersist = usePlaylistStore(
    (state) => state.resetNowPlayingTemplateAndPersist
  );
  const clearNowPlayingFolderAndPersist = usePlaylistStore(
    (state) => state.clearNowPlayingFolderAndPersist
  );
  const saveQueueSession = usePlaylistStore((state) => state.saveQueueSession);
  const restoreQueueSession = usePlaylistStore((state) => state.restoreQueueSession);
  const clearQueueSession = usePlaylistStore((state) => state.clearQueueSession);

  const queueRef = useRef<VideoItem[]>(queue);
  const currentIndexRef = useRef(currentIndex);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const playerReadyRef = useRef(false);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const pendingPlayIndexRef = useRef<number | null>(null);
  const screenWakeLockRef = useRef<WakeLockSentinel | null>(null);
  const nowPlayingRef = useRef(nowPlaying);
  const loopCurrentSongRef = useRef(loopCurrentSong);
  const playIndexHandlerRef = useRef<(index: number) => void>(() => { });
  const nextVideoHandlerRef = useRef<() => void>(() => { });
  const failedVideoIdsRef = useRef<Set<string>>(new Set());
  const userRequestCountsRef = useRef<Record<string, number>>({});
  const fulfilledRequestVideoIdsRef = useRef<Set<string>>(new Set());
  const webNowPlayingFileHandleRef = useRef<FileSystemFileHandle | null>(null);
  const [webNowPlayingFileLabel, setWebNowPlayingFileLabel] = useState('Not selected');
  const [needsWebNowPlayingReauth, setNeedsWebNowPlayingReauth] = useState(false);
  const [importedPlaylists, setImportedPlaylists] = useState<ImportedPlaylistSummary[]>([]);
  const [queueSourcePlaylist, setQueueSourcePlaylist] = useState<{
    id: string;
    name: string;
    videoIds: ReadonlySet<string>;
  } | null>(null);

  const fileInputYtdlpRef = useRef<HTMLInputElement | null>(null);
  const fileInputHtmlRef = useRef<HTMLInputElement | null>(null);

  const resolveNowPlayingPath = useCallback((folder: string) => {
    if (!folder) {
      return NOW_PLAYING_FILE_NAME;
    }

    if (folder.endsWith('/') || folder.endsWith('\\')) {
      return `${folder}${NOW_PLAYING_FILE_NAME}`;
    }

    const separator = folder.includes('\\') ? '\\' : '/';
    return `${folder}${separator}${NOW_PLAYING_FILE_NAME}`;
  }, []);

  const refreshImportedPlaylists = useCallback(async () => {
    try {
      const saved = await listImportedPlaylists();
      setImportedPlaylists(saved);
    } catch (error) {
      console.warn('Could not list imported playlists', error);
    }
  }, []);

  const deriveImportedPlaylistName = useCallback((fileName: string, fallback: string): string => {
    const trimmed = fileName.trim();
    if (!trimmed) {
      return fallback;
    }

    return trimmed.replace(/\.[^.]+$/, '') || fallback;
  }, []);

  useEffect(() => {
    initializeNowPlayingFolder();
  }, [initializeNowPlayingFolder]);

  useEffect(() => {
    initializeNowPlayingTemplate();
  }, [initializeNowPlayingTemplate]);

  useEffect(() => {
    void refreshImportedPlaylists();
  }, [refreshImportedPlaylists]);

  useEffect(() => {
    if (!isWebNowPlayingMode) {
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const handle = await loadWebNowPlayingFileHandle();
        if (cancelled || !handle) {
          return;
        }

        webNowPlayingFileHandleRef.current = handle;
        setWebNowPlayingFileLabel(handle.name || 'Selected local file');
        const permission = await getWebNowPlayingFilePermission(handle);
        setNeedsWebNowPlayingReauth(permission !== 'granted');
      } catch {
        // Ignore IndexedDB read failures.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isWebNowPlayingMode]);

  const applyNowPlayingTemplate = useCallback((template: string, title: string) => {
    const sanitizedTitle = sanitizeTitleForTextFile(title || '');
    const normalizedTemplate = (template || '<title>').replace(/[\r\n]+/g, ' ').trim();
    const templated = normalizedTemplate.includes('<title>')
      ? normalizedTemplate.split('<title>').join(sanitizedTitle)
      : `${normalizedTemplate} ${sanitizedTitle}`;

    return sanitizeTitleForTextFile(templated);
  }, []);

  const releaseScreenWakeLock = useCallback(async () => {
    const wakeLock = screenWakeLockRef.current;
    screenWakeLockRef.current = null;

    if (!wakeLock) {
      return;
    }

    try {
      await wakeLock.release();
    } catch {
      // Ignore wake lock release failures.
    }
  }, []);

  const requestScreenWakeLock = useCallback(async () => {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
      return;
    }

    const playerState = playerRef.current?.getPlayerState?.();
    if (playerState !== window.YT?.PlayerState.PLAYING || screenWakeLockRef.current) {
      return;
    }

    try {
      const wakeLock = await navigator.wakeLock.request('screen');
      screenWakeLockRef.current = wakeLock;
      wakeLock.addEventListener('release', () => {
        if (screenWakeLockRef.current === wakeLock) {
          screenWakeLockRef.current = null;
        }
      });
    } catch {
      // Best effort only. Browsers may deny screen wake locks.
    }
  }, []);

  useEffect(() => {
    queueRef.current = queue;

    // Prune failed IDs that no longer exist in the queue.
    const queueIds = new Set(
      queue.map((item) => item.videoId).filter((id): id is string => Boolean(id))
    );
    for (const failedId of failedVideoIdsRef.current) {
      if (!queueIds.has(failedId)) {
        failedVideoIdsRef.current.delete(failedId);
      }
    }

    // Keep fulfilled request markers aligned with the current queue.
    for (const fulfilledId of fulfilledRequestVideoIdsRef.current) {
      if (!queueIds.has(fulfilledId)) {
        fulfilledRequestVideoIdsRef.current.delete(fulfilledId);
      }
    }
  }, [queue]);

  useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);

  useEffect(() => {
    nowPlayingRef.current = nowPlaying;
  }, [nowPlaying]);

  useEffect(() => {
    loopCurrentSongRef.current = loopCurrentSong;
  }, [loopCurrentSong]);

  const reportNowPlaying = useCallback(
    async (item: { title: string; videoId: string }) => {
      setNowPlaying({
        title: item.title || '(unknown)',
        videoId: item.videoId
      });

      const outPath = resolveNowPlayingPath(nowPlayingFolder);

      if (item) {
        try {
          const renderedTitle = applyNowPlayingTemplate(nowPlayingTemplate, item.title || '');
          if (isWebNowPlayingMode) {
            const handle = webNowPlayingFileHandleRef.current;
            if (!handle) {
              updateMessage('Choose a local now playing output file in Settings first.');
              return;
            }

            await writeToWebNowPlayingFile(handle, `${renderedTitle}\n`);
            setNeedsWebNowPlayingReauth(false);
            return;
          }

          await safeInvoke('write_now_playing', {
            title: renderedTitle,
            path: outPath
          });
        } catch (error) {
          updateMessage(`Could not write now playing file: ${String(error)}`);
        }
      }
    },
    [
      applyNowPlayingTemplate,
      isWebNowPlayingMode,
      nowPlayingFolder,
      nowPlayingTemplate,
      resolveNowPlayingPath,
      updateMessage
    ]
  );

  const playIndex = useCallback(
    (index: number) => {
      const player = playerRef.current;
      const currentQueue = queueRef.current;

      if (!player || !playerReadyRef.current || typeof player.loadVideoById !== 'function') {
        pendingPlayIndexRef.current = index;
        return;
      }
      if (index < 0 || index >= currentQueue.length) {
        return;
      }
      const nextItem = currentQueue[index];

      if (
        nextItem &&
        nextItem.videoId &&
        isRequestQueueItem(nextItem) &&
        !fulfilledRequestVideoIdsRef.current.has(nextItem.videoId)
      ) {
        const requesterKey = getRequesterKeyFromItem(nextItem);
        if (requesterKey) {
          const currentCount = userRequestCountsRef.current[requesterKey] ?? 0;
          if (currentCount <= 1) {
            delete userRequestCountsRef.current[requesterKey];
          } else {
            userRequestCountsRef.current[requesterKey] = currentCount - 1;
          }
        }
        fulfilledRequestVideoIdsRef.current.add(nextItem.videoId);
      }

      setCurrentIndex(index);

      const item = nextItem;
      if (!item) {
        return;
      }

      const videoId = item.videoId ?? '';
      if (!videoId) {
        return;
      }
      const title = item.title ?? videoId;

      void reportNowPlaying({
        title,
        videoId
      });

      player?.loadVideoById({ videoId });

      saveQueueSession(currentQueue, index);
    },
    [reportNowPlaying, saveQueueSession]
  );

  const findAdjacentPlayableIndex = useCallback((startIndex: number, direction: 1 | -1): number => {
    const currentQueue = queueRef.current;
    const total = currentQueue.length;
    if (!total) {
      return -1;
    }

    for (let step = 1; step <= total; step += 1) {
      const candidate = (startIndex + direction * step + total) % total;
      const videoId = currentQueue[candidate]?.videoId ?? '';
      if (!videoId) {
        continue;
      }
      if (!failedVideoIdsRef.current.has(videoId)) {
        return candidate;
      }
    }

    return -1;
  }, []);

  const nextVideo = useCallback(() => {
    const currentQueue = queueRef.current;
    if (!currentQueue.length) {
      return;
    }

    const next = findAdjacentPlayableIndex(currentIndexRef.current, 1);
    if (next < 0) {
      updateMessage('No playable videos available in queue.');
      return;
    }
    playIndex(next);
  }, [findAdjacentPlayableIndex, playIndex, updateMessage]);

  const previousVideo = useCallback(() => {
    const currentQueue = queueRef.current;
    if (!currentQueue.length) {
      return;
    }

    const prev = findAdjacentPlayableIndex(currentIndexRef.current, -1);
    if (prev < 0) {
      updateMessage('No playable videos available in queue.');
      return;
    }
    playIndex(prev);
  }, [findAdjacentPlayableIndex, playIndex, updateMessage]);

  const togglePause = useCallback(() => {
    const player = playerRef.current;
    if (!player || !queueRef.current.length) {
      return;
    }

    const playerState = player.getPlayerState?.();
    if (playerState === window.YT?.PlayerState.PLAYING) {
      player.pauseVideo?.();
      return;
    }

    player.playVideo?.();
  }, []);

  useEffect(() => {
    playIndexHandlerRef.current = playIndex;
  }, [playIndex]);

  useEffect(() => {
    nextVideoHandlerRef.current = nextVideo;
  }, [nextVideo]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    if (!isWebNowPlayingMode) {
      return;
    }

    const mediaSession = navigator.mediaSession;

    const setActionHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        mediaSession.setActionHandler(action, handler);
      } catch {
        // Some browsers/platforms do not support all actions.
      }
    };

    setActionHandler('nexttrack', () => {
      nextVideo();
    });
    setActionHandler('previoustrack', () => {
      previousVideo();
    });
    // Some media keyboards map skip buttons to seek actions in browsers.
    setActionHandler('seekforward', () => {
      nextVideo();
    });
    setActionHandler('seekbackward', () => {
      previousVideo();
    });
    setActionHandler('play', () => {
      const playerState = playerRef.current?.getPlayerState?.();
      if (playerState !== window.YT?.PlayerState.PLAYING) {
        togglePause();
      }
    });
    setActionHandler('pause', () => {
      const playerState = playerRef.current?.getPlayerState?.();
      if (playerState === window.YT?.PlayerState.PLAYING) {
        togglePause();
      }
    });

    return () => {
      setActionHandler('nexttrack', null);
      setActionHandler('previoustrack', null);
      setActionHandler('seekforward', null);
      setActionHandler('seekbackward', null);
      setActionHandler('play', null);
      setActionHandler('pause', null);
    };
  }, [isWebNowPlayingMode, nextVideo, previousVideo, togglePause]);

  useEffect(() => {
    if (typeof document === 'undefined' || !('wakeLock' in navigator)) {
      return;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void requestScreenWakeLock();
      } else {
        void releaseScreenWakeLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      void releaseScreenWakeLock();
    };
  }, [releaseScreenWakeLock, requestScreenWakeLock]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    if (!isWebNowPlayingMode) {
      return;
    }

    const mediaSession = navigator.mediaSession;
    const hasVideo = Boolean(nowPlaying.videoId);
    const title = nowPlaying.title || '(nothing)';

    mediaSession.metadata = new MediaMetadata({
      title,
      artist: 'YouTube Playlist Shuffler',
      album: 'Queue',
      artwork: []
    });

    if (!hasVideo) {
      mediaSession.playbackState = 'none';
      return;
    }

    const playerState = playerRef.current?.getPlayerState?.();
    mediaSession.playbackState =
      playerState === window.YT?.PlayerState.PLAYING ? 'playing' : 'paused';
  }, [isWebNowPlayingMode, nowPlaying]);

  useEffect(() => {
    const hasTauriRuntime =
      typeof window !== 'undefined' &&
      Boolean((window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

    if (!hasTauriRuntime) {
      return;
    }

    const unlistenCallbacks: Array<() => void> = [];
    let disposed = false;

    void (async () => {
      try {
        const [unlistenNext, unlistenPrevious, unlistenPlayPause] = await Promise.all([
          listen('global-media-next', () => {
            nextVideo();
          }),
          listen('global-media-previous', () => {
            previousVideo();
          }),
          listen('global-media-play-pause', () => {
            togglePause();
          })
        ]);

        if (disposed) {
          unlistenNext();
          unlistenPrevious();
          unlistenPlayPause();
          return;
        }

        unlistenCallbacks.push(unlistenNext, unlistenPrevious, unlistenPlayPause);
      } catch (error) {
        console.warn('Failed to subscribe to global media shortcuts', error);
      }
    })();

    return () => {
      disposed = true;
      for (const unlistenCallback of unlistenCallbacks) {
        unlistenCallback();
      }
    };
  }, [nextVideo, previousVideo, togglePause]);

  useEffect(() => {
    const isTypingElement = (element: EventTarget | null): boolean => {
      if (!(element instanceof HTMLElement)) {
        return false;
      }

      if (element.isContentEditable) {
        return true;
      }

      const tag = element.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        return true;
      }

      return Boolean(element.closest('[contenteditable="true"], [role="textbox"]'));
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key;
      const code = event.code;

      if (key === 'MediaTrackNext' || code === 'MediaTrackNext') {
        event.preventDefault();
        nextVideo();
        return;
      }

      if (key === 'MediaTrackPrevious' || code === 'MediaTrackPrevious') {
        event.preventDefault();
        previousVideo();
        return;
      }

      if (code !== 'Space' && key !== ' ') {
        return;
      }

      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
        return;
      }

      if (isTypingElement(event.target)) {
        return;
      }

      event.preventDefault();
      togglePause();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [nextVideo, previousVideo, togglePause]);

  const reshuffleKeepCurrent = useCallback(() => {
    const currentQueue = queueRef.current;
    if (!currentQueue.length) {
      return;
    }

    const shuffled = fisherYatesShuffle([...currentQueue]);
    queueRef.current = shuffled;
    setQueue(shuffled);
    setCurrentIndex(0);
    playIndex(0);
    updateMessage('Reshuffled.', true);
  }, [playIndex, updateMessage]);

  const setQueueAndPlay = useCallback(
    (items: VideoItem[], sourceLabel: string) => {
      const withoutPrivate = items.filter((item) => !isPrivateVideoTitle(item.title));
      const filteredPrivateCount = items.length - withoutPrivate.length;
      const cleaned = uniqueBy(withoutPrivate, (item) => item.videoId);
      if (!cleaned.length) {
        throw new Error('No playable items found.');
      }

      const shuffled = fisherYatesShuffle([...cleaned]);
      userRequestCountsRef.current = {};
      fulfilledRequestVideoIdsRef.current.clear();
      setQueueSourcePlaylist(null);
      queueRef.current = shuffled;
      setQueue(shuffled);
      setCurrentIndex(0);
      setStatus(`${sourceLabel}: loaded ${cleaned.length} videos. Shuffled + playing.`);
      updateMessage(
        filteredPrivateCount > 0
          ? `Loaded successfully. Filtered out ${filteredPrivateCount} unavailable video(s).`
          : 'Loaded successfully.',
        true
      );

      if (playerRef.current) {
        playIndex(0);
      } else {
        pendingPlayIndexRef.current = 0;
      }
    },
    [playIndex, updateMessage]
  );

  const queueSongRequest = useCallback(
    (videoId: string, requestedBy: string): { accepted: boolean; reason?: string } => {
      const requesterKey = (requestedBy || '').trim().toLowerCase();
      const currentUserCount = requesterKey ? (userRequestCountsRef.current[requesterKey] ?? 0) : 0;
      if (requesterKey && maxRequestsPerUser > 0 && currentUserCount >= maxRequestsPerUser) {
        updateMessage(
          `Request ignored: ${requestedBy} reached the ${maxRequestsPerUser} song limit.`,
          true
        );
        return {
          accepted: false,
          reason: `you reached the ${maxRequestsPerUser} song request limit.`
        };
      }

      const currentQueue = queueRef.current;
      if (currentQueue.some((item) => item.videoId === videoId)) {
        updateMessage(`Ignored duplicate request (${videoId}) from ${requestedBy}.`);
        return {
          accepted: false,
          reason: 'that song is already in the queue.'
        };
      }

      const requestedItem: VideoItem = {
        videoId,
        title: `[Request by ${requestedBy}] ${videoId}`
      };

      let insertIndex = Math.min(Math.max(currentIndexRef.current + 1, 0), currentQueue.length);
      while (insertIndex < currentQueue.length && isRequestQueueItem(currentQueue[insertIndex])) {
        insertIndex += 1;
      }
      const nextQueue = [
        ...currentQueue.slice(0, insertIndex),
        requestedItem,
        ...currentQueue.slice(insertIndex)
      ];
      queueRef.current = nextQueue;
      setQueue(nextQueue);
      if (requesterKey) {
        userRequestCountsRef.current[requesterKey] = currentUserCount + 1;
      }

      setStatus(`Added song request from ${requestedBy}: ${videoId} (up next)`);
      updateMessage(`Song request queued as next song (${videoId}).`, true);

      void (async () => {
        const resolvedTitle = await fetchYouTubeVideoTitle(videoId);
        if (!resolvedTitle) {
          return;
        }

        const latestQueue = queueRef.current;
        let changed = false;
        const updatedQueue = latestQueue.map((item) => {
          if (item.videoId !== videoId) {
            return item;
          }

          const currentTitle = (item.title || '').trim();
          if (!REQUEST_TITLE_PATTERN.test(currentTitle)) {
            return item;
          }

          const nextTitle = `[Request by ${requestedBy}] ${resolvedTitle}`;
          if (currentTitle === nextTitle) {
            return item;
          }

          changed = true;
          return {
            ...item,
            title: nextTitle
          };
        });

        if (!changed) {
          return;
        }

        queueRef.current = updatedQueue;
        setQueue(updatedQueue);
        saveQueueSession(updatedQueue, currentIndexRef.current);
      })();

      if (!currentQueue.length) {
        setCurrentIndex(0);
        if (playerRef.current) {
          playIndex(0);
        } else {
          pendingPlayIndexRef.current = 0;
        }
        return { accepted: true };
      }

      saveQueueSession(nextQueue, currentIndexRef.current);

      return { accepted: true };
    },
    [maxRequestsPerUser, playIndex, saveQueueSession, updateMessage]
  );

  const { connectTwitchChat, disconnectTwitchChat, twitchConnected } = useTwitchRequests({
    updateMessage,
    setStatus,
    queueSongRequest,
    getCurrentSong: () => nowPlayingRef.current
  });

  useEffect(() => {
    if (!playerRef.current || pendingPlayIndexRef.current === null || !queue.length) {
      return;
    }

    const index = Math.min(Math.max(pendingPlayIndexRef.current, 0), queue.length - 1);
    pendingPlayIndexRef.current = null;
    playIndex(index);
  }, [queue, playIndex]);

  useEffect(() => {
    const initializePlayer = () => {
      if (!window.YT || !playerContainerRef.current || playerRef.current) {
        return;
      }

      playerRef.current = new window.YT.Player(playerContainerRef.current, {
        videoId: '',
        playerVars: { autoplay: 1, controls: 1, rel: 0, playsinline: 1 },
        events: {
          onReady: () => {
            playerReadyRef.current = true;
            const pendingIndex = pendingPlayIndexRef.current;
            if (pendingIndex !== null && queueRef.current.length) {
              pendingPlayIndexRef.current = null;
              playIndexHandlerRef.current(
                Math.min(Math.max(pendingIndex, 0), queueRef.current.length - 1)
              );
            }
          },
          onStateChange: (event) => {
            if (event.data === window.YT?.PlayerState.PLAYING) {
              void requestScreenWakeLock();
            } else if (
              event.data === window.YT?.PlayerState.PAUSED ||
              event.data === window.YT?.PlayerState.ENDED
            ) {
              void releaseScreenWakeLock();
            }

            if (event.data === window.YT?.PlayerState.ENDED) {
              if (loopCurrentSongRef.current && currentIndexRef.current >= 0) {
                playIndexHandlerRef.current(currentIndexRef.current);
                return;
              }
              nextVideoHandlerRef.current();
            }
          },
          onError: () => {
            const failedItem = queueRef.current[currentIndexRef.current];
            const failedVideoId = failedItem?.videoId ?? '';
            if (failedVideoId) {
              failedVideoIdsRef.current.add(failedVideoId);
            }
            console.log('Error playing video, skipping to next playable.');
            nextVideoHandlerRef.current();
          }
        }
      });

      const restored = restoreQueueSession();
      if (restored) {
        setQueue(restored.queue);
        setCurrentIndex(restored.currentIndex);
        pendingPlayIndexRef.current = restored.currentIndex;
        setStatus(`Restored last session (${restored.queue.length} videos).`);
        updateMessage('Restored from last session.', true);
        return;
      }

      setStatus('Ready. Import yt-dlp playlist.json to start.');
    };

    if (window.YT?.Player) {
      initializePlayer();
      return;
    }

    window.onYouTubeIframeAPIReady = () => {
      initializePlayer();
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  }, [
    nextVideo,
    playIndex,
    releaseScreenWakeLock,
    requestScreenWakeLock,
    restoreQueueSession,
    updateMessage
  ]);

  const handleImportYtdlp = useCallback(() => {
    fileInputYtdlpRef.current?.click();
  }, []);

  const handleChooseNowPlayingFolder = useCallback(async () => {
    if (isWebNowPlayingMode) {
      try {
        if (!canUseWebNowPlayingFileOutput()) {
          updateMessage(
            'Local file output is unavailable here. Use Chrome/Edge over HTTPS (or localhost).'
          );
          return;
        }

        const handle = await pickWebNowPlayingFile();
        await saveWebNowPlayingFileHandle(handle);
        webNowPlayingFileHandleRef.current = handle;
        setWebNowPlayingFileLabel(handle.name || 'Selected local file');
        const permission = await requestWebNowPlayingFilePermission(handle);
        setNeedsWebNowPlayingReauth(permission !== 'granted');
        updateMessage(`Now playing output file set: ${handle.name}`, true);
      } catch (error) {
        updateMessage(`Unable to choose local output file: ${String(error)}`);
      }
      return;
    }

    try {
      const selected = await open({
        directory: true,
        multiple: false,
        defaultPath: nowPlayingFolder || undefined
      });

      if (!selected || Array.isArray(selected)) {
        return;
      }

      setNowPlayingFolderAndPersist(selected);
      updateMessage(`Now playing folder set: ${selected}`, true);
    } catch (error) {
      updateMessage(`Unable to choose folder: ${String(error)}`);
    }
  }, [isWebNowPlayingMode, nowPlayingFolder, setNowPlayingFolderAndPersist, updateMessage]);

  const handleClearNowPlayingFolder = useCallback(() => {
    if (isWebNowPlayingMode) {
      webNowPlayingFileHandleRef.current = null;
      setWebNowPlayingFileLabel('Not selected');
      setNeedsWebNowPlayingReauth(false);
      void clearWebNowPlayingFileHandle();
      updateMessage('Local now playing output file cleared.', true);
      return;
    }

    clearNowPlayingFolderAndPersist();
    updateMessage('Now playing folder reset to default app path.', true);
  }, [clearNowPlayingFolderAndPersist, isWebNowPlayingMode, updateMessage]);

  const handleNowPlayingTemplateChange = useCallback(
    (value: string) => {
      setNowPlayingTemplateAndPersist(value);
    },
    [setNowPlayingTemplateAndPersist]
  );

  const handleResetNowPlayingTemplate = useCallback(() => {
    resetNowPlayingTemplateAndPersist();
    updateMessage('Now playing template reset to default.', true);
  }, [resetNowPlayingTemplateAndPersist, updateMessage]);

  const handleReauthorizeWebNowPlayingFile = useCallback(() => {
    if (!isWebNowPlayingMode) {
      return;
    }

    const handle = webNowPlayingFileHandleRef.current;
    if (!handle) {
      updateMessage('Choose a local now playing output file first.');
      return;
    }

    void (async () => {
      try {
        const permission = await requestWebNowPlayingFilePermission(handle);
        const granted = permission === 'granted';
        setNeedsWebNowPlayingReauth(!granted);
        if (granted) {
          updateMessage('Local file access re-authorized.', true);
          return;
        }

        updateMessage('File access was not granted.');
      } catch (error) {
        updateMessage(`Could not re-authorize file access: ${String(error)}`);
      }
    })();
  }, [isWebNowPlayingMode, updateMessage]);

  const handleImportHtml = useCallback(() => {
    fileInputHtmlRef.current?.click();
  }, []);

  // yt-dlp reports null/placeholder titles for deleted videos, so reuse titles from earlier imports.
  const restoreSavedTitles = useCallback(async (items: VideoItem[]): Promise<VideoItem[]> => {
    const missing = items.filter((item) => {
      const title = (item.title || '').trim();
      return item.videoId && (!title || title === item.videoId || isPrivateVideoTitle(title));
    });
    if (!missing.length) {
      return items;
    }

    try {
      const saved = await getImportedVideoTitles(missing.map((item) => item.videoId as string));
      return items.map((item) => {
        const savedTitle = item.videoId ? saved.get(item.videoId) : undefined;
        return savedTitle && missing.includes(item) ? { ...item, title: savedTitle } : item;
      });
    } catch (error) {
      console.warn('Could not restore saved titles', error);
      return items;
    }
  }, []);

  const importPlaylistJson = useCallback(
    async (text: string, fallbackName: string) => {
      const shared = parseSharedPlaylist(text);
      const items = uniqueBy(
        await restoreSavedTitles(shared?.items ?? parseYtDlpJson(text)),
        (item) => item.videoId
      );
      setQueueAndPlay(items, shared ? 'Shared playlist' : 'yt-dlp import');
      try {
        const savedSummary = await saveImportedPlaylist({
          name: shared?.name || fallbackName,
          source: shared ? 'shared' : 'yt-dlp',
          items
        });
        setQueueSourcePlaylist({
          id: savedSummary.id,
          name: savedSummary.name,
          videoIds: collectVideoIds(items)
        });
        await refreshImportedPlaylists();
      } catch (saveError) {
        console.warn('Could not save imported playlist', saveError);
      }
    },
    [refreshImportedPlaylists, restoreSavedTitles, setQueueAndPlay]
  );

  const handleImportUrl = useCallback(
    async (input: string): Promise<boolean> => {
      const playlistId = extractPlaylistId(input);
      if (!playlistId) {
        updateMessage('Paste a YouTube playlist URL (it contains "list=") or a playlist ID.');
        return false;
      }

      try {
        updateMessage('');
        setStatus('Fetching playlist...');
        const text = (await safeInvoke<string>('fetch_playlist', { playlistId })) ?? '';
        const { title } = JSON.parse(text) as { title?: string };
        await importPlaylistJson(text, title || playlistId);
        return true;
      } catch (error) {
        setStatus('');
        updateMessage(String(error instanceof Error ? error.message : error));
        return false;
      }
    },
    [importPlaylistJson, setStatus, updateMessage]
  );

  const handleYtdlpFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (!file) {
        return;
      }

      try {
        updateMessage('');
        setStatus('Reading playlist JSON...');
        const text = await file.text();
        await importPlaylistJson(
          text,
          deriveImportedPlaylistName(file.name || '', 'yt-dlp import')
        );
      } catch (error) {
        setStatus('');
        updateMessage(String(error instanceof Error ? error.message : error));
      }
    },
    [deriveImportedPlaylistName, importPlaylistJson, updateMessage]
  );

  const handleHtmlFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (!file) {
        return;
      }

      try {
        updateMessage('');
        setStatus('Reading playlist HTML...');
        const text = await file.text();
        const items = uniqueBy(
          await restoreSavedTitles(await parsePlaylistHtml(text)),
          (item) => item.videoId
        );
        setQueueAndPlay(items, 'HTML import (best-effort)');
        void (async () => {
          try {
            const savedSummary = await saveImportedPlaylist({
              name: deriveImportedPlaylistName(file.name || '', 'playlist HTML import'),
              source: 'html',
              items
            });
            setQueueSourcePlaylist({
              id: savedSummary.id,
              name: savedSummary.name,
              videoIds: collectVideoIds(items)
            });
            await refreshImportedPlaylists();
          } catch (saveError) {
            console.warn('Could not save imported playlist', saveError);
          }
        })();
      } catch (error) {
        setStatus('');
        updateMessage(String(error instanceof Error ? error.message : error));
      }
    },
    [
      deriveImportedPlaylistName,
      refreshImportedPlaylists,
      restoreSavedTitles,
      setQueueAndPlay,
      updateMessage
    ]
  );

  const handleLoadImportedPlaylist = useCallback(
    (id: string) => {
      void (async () => {
        try {
          const saved = await getImportedPlaylist(id);
          if (!saved) {
            updateMessage('Saved playlist not found.');
            await refreshImportedPlaylists();
            return;
          }

          setQueueAndPlay(saved.items, `Saved import: ${saved.name}`);
          setQueueSourcePlaylist({
            id: saved.id,
            name: saved.name,
            videoIds: collectVideoIds(saved.items)
          });
          updateMessage(`Loaded saved playlist: ${saved.name}`, true);
        } catch (error) {
          updateMessage(`Could not load saved playlist: ${String(error)}`);
        }
      })();
    },
    [refreshImportedPlaylists, setQueueAndPlay, updateMessage]
  );

  const handleExportImportedPlaylist = useCallback(
    (id: string) => {
      void (async () => {
        try {
          const saved = await getImportedPlaylist(id);
          if (!saved) {
            throw new Error('Saved playlist not found.');
          }

          const fileName = saved.name.replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim() || 'playlist';
          downloadJson(
            {
              kind: 'ytpl-playlist',
              name: saved.name,
              createdAt: new Date().toISOString(),
              items: saved.items
            },
            `${fileName}.json`
          );
          updateMessage(`Exported "${saved.name}". Send the file to share the playlist.`, true);
        } catch (error) {
          updateMessage(`Could not export playlist: ${String(error)}`);
        }
      })();
    },
    [updateMessage]
  );

  const handleDeleteImportedPlaylist = useCallback(
    (id: string) => {
      void (async () => {
        try {
          await deleteImportedPlaylist(id);
          await refreshImportedPlaylists();
          updateMessage('Removed saved imported playlist.', true);
        } catch (error) {
          updateMessage(`Could not remove saved playlist: ${String(error)}`);
        }
      })();
    },
    [refreshImportedPlaylists, updateMessage]
  );

  const handleRenameImportedPlaylist = useCallback(
    (id: string, nextName: string) => {
      void (async () => {
        try {
          await renameImportedPlaylist(id, nextName);
          await refreshImportedPlaylists();
          updateMessage('Updated saved playlist name.', true);
        } catch (error) {
          updateMessage(`Could not rename saved playlist: ${String(error)}`);
        }
      })();
    },
    [refreshImportedPlaylists, updateMessage]
  );

  const resolveSongItems = useCallback(async (input: string): Promise<VideoItem[]> => {
    const ids = uniqueBy(
      input
        .split(/\r?\n/)
        .map((line) => extractVideoIdFromLine(line))
        .filter((id): id is string => Boolean(id))
        .map((videoId) => ({ videoId })),
      (item) => item.videoId
    );
    let importedTitles = new Map<string, string>();
    try {
      importedTitles = await getImportedVideoTitles(ids.map((item) => item.videoId));
    } catch (error) {
      console.warn('Could not look up imported playlist titles', error);
    }

    return Promise.all(
      ids.map(async ({ videoId }) => ({
        videoId,
        title: (await fetchYouTubeVideoTitle(videoId)) || importedTitles.get(videoId) || videoId
      }))
    );
  }, []);

  const handleAddSongToImportedPlaylist = useCallback(
    async (id: string, input: string): Promise<{ ok: boolean; text: string }> => {
      let result: { ok: boolean; text: string };
      try {
        const items = await resolveSongItems(input);
        if (!items.length) {
          result = { ok: false, text: 'No valid YouTube URL or video ID found.' };
        } else {
          const { summary, added } = await addItemsToImportedPlaylist(id, items);
          await refreshImportedPlaylists();
          result =
            added > 0
              ? { ok: true, text: `Added ${added} song(s) to "${summary.name}".` }
              : { ok: false, text: `Already in "${summary.name}".` };
        }
      } catch (error) {
        result = { ok: false, text: `Could not add song: ${String(error)}` };
      }
      updateMessage(result.text, result.ok);
      return result;
    },
    [refreshImportedPlaylists, resolveSongItems, updateMessage]
  );

  const handleSaveQueueAsPlaylist = useCallback(() => {
    void (async () => {
      const items = queueRef.current.filter((item) => item.videoId);
      if (!items.length) {
        updateMessage('Queue is empty.');
        return;
      }
      try {
        const name = `Saved queue ${new Date().toLocaleString()}`;
        await saveImportedPlaylist({ name, source: 'manual', items });
        await refreshImportedPlaylists();
        updateMessage(`Saved queue (${items.length} songs). Use Edit Name to rename.`, true);
      } catch (error) {
        updateMessage(`Could not save queue: ${String(error)}`);
      }
    })();
  }, [refreshImportedPlaylists, updateMessage]);

  const handleAddManualToQueue = useCallback(
    (playNext: boolean) => {
      void (async () => {
        try {
          const resolved = await resolveSongItems(manualInput);
          const currentQueue = queueRef.current;
          const queuedIds = new Set(currentQueue.map((item) => item.videoId));
          const items = resolved.filter((item) => !queuedIds.has(item.videoId));
          if (!resolved.length) {
            updateMessage('No valid YouTube URL or video ID found.');
            return;
          }
          if (!items.length) {
            updateMessage('Already in the queue.');
            return;
          }

          if (!currentQueue.length) {
            setQueueAndPlay(items, 'Manual');
            return;
          }

          const insertIndex = playNext
            ? Math.min(Math.max(currentIndexRef.current + 1, 0), currentQueue.length)
            : currentQueue.length;
          const nextQueue = [
            ...currentQueue.slice(0, insertIndex),
            ...items,
            ...currentQueue.slice(insertIndex)
          ];
          queueRef.current = nextQueue;
          setQueue(nextQueue);
          saveQueueSession(nextQueue, currentIndexRef.current);
          updateMessage(
            `Added ${items.length} song(s) ${playNext ? 'as up next' : 'to the end of the queue'}.`,
            true
          );
        } catch (error) {
          updateMessage(`Could not add songs: ${String(error)}`);
        }
      })();
    },
    [manualInput, resolveSongItems, saveQueueSession, setQueueAndPlay, updateMessage]
  );

  const handleLoadManual = useCallback(() => {
    try {
      updateMessage('');
      const lines = manualInput
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      const ids = uniqueBy(
        lines
          .map(extractVideoIdFromLine)
          .filter((id): id is string => Boolean(id))
          .map((id) => ({ videoId: id, title: id })),
        (item) => item.videoId
      );

      if (!ids.length) {
        throw new Error('Paste at least one video ID or YouTube URL.');
      }

      setQueueAndPlay(ids, 'Manual IDs');
    } catch (error) {
      setStatus('');
      updateMessage(String(error instanceof Error ? error.message : error));
    }
  }, [manualInput, setQueueAndPlay, updateMessage]);

  const handleClear = useCallback(() => {
    resetPlaylistState();
    updateMessage('Cleared.', true);
    pendingPlayIndexRef.current = null;
    failedVideoIdsRef.current.clear();
    userRequestCountsRef.current = {};
    fulfilledRequestVideoIdsRef.current.clear();
    clearQueueSession();
    setQueueSourcePlaylist(null);
  }, [clearQueueSession, resetPlaylistState, updateMessage]);

  const removeQueueItem = useCallback(
    (removeIndex: number) => {
      const currentQueue = queueRef.current;
      if (removeIndex < 0 || removeIndex >= currentQueue.length) {
        return;
      }

      const removedItem = currentQueue[removeIndex];
      if (removedItem?.videoId && isRequestQueueItem(removedItem)) {
        const requesterKey = getRequesterKeyFromItem(removedItem);
        if (requesterKey) {
          const currentCount = userRequestCountsRef.current[requesterKey] ?? 0;
          if (currentCount <= 1) {
            delete userRequestCountsRef.current[requesterKey];
          } else {
            userRequestCountsRef.current[requesterKey] = currentCount - 1;
          }
        }
        fulfilledRequestVideoIdsRef.current.add(removedItem.videoId);
      }

      const nextQueue = currentQueue.filter((_, idx) => idx !== removeIndex);
      queueRef.current = nextQueue;

      if (!nextQueue.length) {
        setQueue([]);
        setCurrentIndex(-1);
        setNowPlaying({ title: '(nothing)', videoId: '' });
        clearQueueSession();
        setStatus('Queue is empty.');
        updateMessage('Removed song from current queue.', true);
        return;
      }

      const previousCurrent = currentIndexRef.current;

      if (removeIndex < previousCurrent) {
        const nextIndex = previousCurrent - 1;
        setQueue(nextQueue);
        setCurrentIndex(nextIndex);
        saveQueueSession(nextQueue, nextIndex);
        updateMessage('Removed song from current queue.', true);
        return;
      }

      if (removeIndex === previousCurrent) {
        const nextIndex = Math.min(removeIndex, nextQueue.length - 1);
        setQueue(nextQueue);
        setCurrentIndex(nextIndex);
        saveQueueSession(nextQueue, nextIndex);
        playIndex(nextIndex);
        updateMessage('Removed current song and continued playback.', true);
        return;
      }

      setQueue(nextQueue);
      saveQueueSession(nextQueue, previousCurrent);
      updateMessage('Removed song from current queue.', true);
    },
    [
      clearQueueSession,
      playIndex,
      saveQueueSession,
      setCurrentIndex,
      setNowPlaying,
      setQueue,
      setStatus,
      updateMessage
    ]
  );

  const removeQueueItemFromSavedPlaylist = useCallback(
    (index: number) => {
      const videoId = queueRef.current[index]?.videoId;
      if (!queueSourcePlaylist || !videoId) {
        return;
      }

      void (async () => {
        try {
          const { summary, removed } = await removeItemFromImportedPlaylist(
            queueSourcePlaylist.id,
            videoId
          );
          await refreshImportedPlaylists();
          if (removed > 0) {
            setQueueSourcePlaylist((current) => {
              if (!current || current.id !== queueSourcePlaylist.id) {
                return current;
              }
              const videoIds = new Set(current.videoIds);
              videoIds.delete(videoId);
              return { ...current, videoIds };
            });
          }
          updateMessage(
            removed > 0
              ? `Removed song from "${summary.name}".`
              : `Song was not in "${summary.name}".`,
            removed > 0
          );
        } catch (error) {
          updateMessage(`Could not remove song from playlist: ${String(error)}`);
        }
      })();
    },
    [queueSourcePlaylist, refreshImportedPlaylists, updateMessage]
  );

  const removeAllRequestedSongs = useCallback(() => {
    const currentQueue = queueRef.current;
    if (!currentQueue.length) {
      return;
    }

    const requestIndices: number[] = [];
    for (let index = 0; index < currentQueue.length; index += 1) {
      if (isRequestQueueItem(currentQueue[index])) {
        requestIndices.push(index);
      }
    }

    if (!requestIndices.length) {
      updateMessage('No song requests found in queue.', true);
      return;
    }

    for (const requestIndex of requestIndices) {
      const requestItem = currentQueue[requestIndex];
      if (!requestItem?.videoId) {
        continue;
      }

      const requesterKey = getRequesterKeyFromItem(requestItem);
      if (requesterKey) {
        const currentCount = userRequestCountsRef.current[requesterKey] ?? 0;
        if (currentCount <= 1) {
          delete userRequestCountsRef.current[requesterKey];
        } else {
          userRequestCountsRef.current[requesterKey] = currentCount - 1;
        }
      }
      fulfilledRequestVideoIdsRef.current.add(requestItem.videoId);
    }

    const requestIndexSet = new Set(requestIndices);
    const nextQueue = currentQueue.filter((_, idx) => !requestIndexSet.has(idx));
    queueRef.current = nextQueue;

    if (!nextQueue.length) {
      setQueue([]);
      setCurrentIndex(-1);
      setNowPlaying({ title: '(nothing)', videoId: '' });
      clearQueueSession();
      setStatus('Queue is empty.');
      updateMessage(`Removed ${requestIndices.length} request song(s).`, true);
      return;
    }

    const previousCurrent = currentIndexRef.current;
    const removedBeforeCurrent = requestIndices.filter((idx) => idx < previousCurrent).length;
    const removedCurrent = requestIndexSet.has(previousCurrent);

    if (removedCurrent) {
      const nextIndex = Math.min(previousCurrent - removedBeforeCurrent, nextQueue.length - 1);
      setQueue(nextQueue);
      setCurrentIndex(nextIndex);
      saveQueueSession(nextQueue, nextIndex);
      playIndex(nextIndex);
      updateMessage(
        `Removed ${requestIndices.length} request song(s). Current request was removed, continued playback.`,
        true
      );
      return;
    }

    const nextIndex = Math.max(0, previousCurrent - removedBeforeCurrent);
    setQueue(nextQueue);
    setCurrentIndex(nextIndex);
    saveQueueSession(nextQueue, nextIndex);
    updateMessage(`Removed ${requestIndices.length} request song(s).`, true);
  }, [
    clearQueueSession,
    playIndex,
    saveQueueSession,
    setCurrentIndex,
    setNowPlaying,
    setQueue,
    setStatus,
    updateMessage
  ]);

  const handleExportQueue = useCallback(() => {
    if (!queue.length) {
      return;
    }

    const payload = {
      kind: 'ytpl-queue',
      createdAt: new Date().toISOString(),
      currentIndex,
      items: queue
    };

    downloadJson(payload, `queue-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    updateMessage('Exported queue JSON.', true);
  }, [currentIndex, queue, updateMessage]);

  const outletContext: PlaylistShufflerOutletContext = {
    manualInput,
    setManualInput,
    queue,
    currentIndex,
    loopCurrentSong,
    setLoopCurrentSong,
    status,
    message,
    nowPlaying,
    playerContainerRef,
    playIndex,
    handleImportYtdlp,
    handleImportHtml,
    handleImportUrl,
    previousVideo,
    nextVideo,
    reshuffleKeepCurrent,
    handleExportQueue,
    handleLoadManual,
    handleClear,
    importedPlaylists,
    handleLoadImportedPlaylist,
    handleDeleteImportedPlaylist,
    handleExportImportedPlaylist,
    handleRenameImportedPlaylist,
    handleAddSongToImportedPlaylist,
    handleSaveQueueAsPlaylist,
    handleAddManualToQueue,
    isDarkMode,
    onToggleTheme,
    connectTwitchChat,
    disconnectTwitchChat,
    nowPlayingFolder,
    nowPlayingFilePath: isWebNowPlayingMode
      ? webNowPlayingFileLabel
      : resolveNowPlayingPath(nowPlayingFolder),
    isWebNowPlayingMode,
    nowPlayingTemplate,
    needsWebNowPlayingReauth,
    handleNowPlayingTemplateChange,
    handleResetNowPlayingTemplate,
    handleChooseNowPlayingFolder,
    handleClearNowPlayingFolder,
    handleReauthorizeWebNowPlayingFile
  };

  return (
    <>
      <Outlet context={outletContext} />

      <Box mt="md" style={!isHomeRoute ? { display: 'none' } : undefined}>
        <PlayerQueueSection
          nowPlaying={nowPlaying}
          playerRef={playerContainerRef}
          queue={queue}
          currentIndex={currentIndex}
          onPlayIndex={playIndex}
          onRemoveIndex={removeQueueItem}
          onRemoveAllRequests={removeAllRequestedSongs}
          savedPlaylistName={queueSourcePlaylist?.name ?? null}
          savedPlaylistVideoIds={queueSourcePlaylist?.videoIds}
          onRemoveFromSavedPlaylist={
            queueSourcePlaylist ? removeQueueItemFromSavedPlaylist : undefined
          }
          twitchConnected={twitchConnected}
          onPrev={previousVideo}
          onNext={nextVideo}
          loopCurrentSong={loopCurrentSong}
          onToggleLoopCurrentSong={() => setLoopCurrentSong(!loopCurrentSong)}
          isDarkMode={isDarkMode}
        />
      </Box>

      <div className="hidden-inputs">
        <input
          ref={fileInputYtdlpRef}
          type="file"
          accept=".json,application/json"
          onChange={handleYtdlpFileChange}
        />
        <input
          ref={fileInputHtmlRef}
          type="file"
          accept=".html,text/html"
          onChange={handleHtmlFileChange}
        />
      </div>
    </>
  );
}
