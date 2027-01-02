import { useCallback, useEffect, useRef } from 'react';
import { selectQueue, usePlaylistStore } from '../../stores/playlistStore';
import { useTwitchStore } from '../../stores/twitchStore';
import type { MessageState, VideoItem } from '../../types';
import type { RequestWait } from '../../utils/chatCommands';
import { exportJson } from '../../utils/exportJson';
import { fetchYouTubeVideoTitle, fisherYatesShuffle } from '../../utils/playlist';
import {
  PendingRequests,
  collectVideoIds,
  findAdjacentPlayableIndex,
  formatRequestTitle,
  insertItems,
  insertRequest,
  isRequestItem,
  moveInQueue,
  parseRequestTitle,
  removeFromQueue,
  renameRequest,
  restoreToQueue,
  secondsUntil,
  selectPlayableItems,
  shuffleNextRound,
  type RemovedItem
} from '../../utils/queue';
import type { SongRequest } from './useChatCommands';
import { useScreenWakeLock } from './useScreenWakeLock';

type YTPlayerInstance = {
  loadVideoById: (args: { videoId: string }) => void;
  playVideo?: () => void;
  pauseVideo?: () => void;
  stopVideo?: () => void;
  getPlayerState?: () => number;
  getCurrentTime?: () => number;
  getDuration?: () => number;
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

/**
 * Owns the YouTube player and every change to the queue. Callbacks read the queue from the
 * store when they run, because the player and Twitch chat call them long after a render.
 */
export function useQueuePlayer(writeNowPlaying: (title: string) => Promise<void>) {
  const queue = usePlaylistStore(selectQueue);
  const setQueue = usePlaylistStore((state) => state.setQueue);
  const setCurrentIndex = usePlaylistStore((state) => state.setCurrentIndex);
  const setStatus = usePlaylistStore((state) => state.setStatus);
  const setNowPlaying = usePlaylistStore((state) => state.setNowPlaying);
  const setProgress = usePlaylistStore((state) => state.setProgress);
  const offerUndo = usePlaylistStore((state) => state.offerUndo);
  const updateMessage = usePlaylistStore((state) => state.updateMessage);
  const resetPlaylistState = usePlaylistStore((state) => state.resetPlaylistState);
  const saveQueueSession = usePlaylistStore((state) => state.saveQueueSession);
  const restoreQueueSession = usePlaylistStore((state) => state.restoreQueueSession);
  const clearQueueSession = usePlaylistStore((state) => state.clearQueueSession);

  const playerRef = useRef<YTPlayerInstance | null>(null);
  const playerReadyRef = useRef(false);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const pendingPlayIndexRef = useRef<number | null>(null);
  const playIndexHandlerRef = useRef<(index: number) => void>(() => {});
  const nextVideoHandlerRef = useRef<() => void>(() => {});
  const failedVideoIdsRef = useRef<Set<string>>(new Set());
  const pendingRequestsRef = useRef(new PendingRequests());

  const isPlaying = useCallback(() => {
    const playerState = playerRef.current?.getPlayerState?.();
    return playerState !== undefined && playerState === window.YT?.PlayerState.PLAYING;
  }, []);
  const { requestScreenWakeLock, releaseScreenWakeLock } = useScreenWakeLock(isPlaying);

  useEffect(() => {
    const queuedIds = collectVideoIds(queue);
    for (const failedId of failedVideoIdsRef.current) {
      if (!queuedIds.has(failedId)) {
        failedVideoIdsRef.current.delete(failedId);
      }
    }
    pendingRequestsRef.current.forgetMissing(queuedIds);
  }, [queue]);

  /** For when the queue is emptied. */
  const stopPlayer = useCallback(() => {
    playerRef.current?.stopVideo?.();
    // YouTube reports neither a pause nor an end for this.
    void releaseScreenWakeLock();
    void writeNowPlaying('');
  }, [releaseScreenWakeLock, writeNowPlaying]);

  const playIndex = useCallback(
    (index: number) => {
      const player = playerRef.current;
      const currentQueue = usePlaylistStore.getState().queue;

      if (!player || !playerReadyRef.current || typeof player.loadVideoById !== 'function') {
        pendingPlayIndexRef.current = index;
        return;
      }

      const item = currentQueue[index];
      if (!item) {
        return;
      }

      pendingRequestsRef.current.settle(item);
      setCurrentIndex(index);

      const videoId = item.videoId ?? '';
      if (!videoId) {
        return;
      }
      const title = item.title ?? videoId;

      setNowPlaying({ title: title || '(unknown)', videoId });
      setProgress(null);
      void writeNowPlaying(title);

      player.loadVideoById({ videoId });

      saveQueueSession(currentQueue, index);
    },
    [saveQueueSession, setCurrentIndex, setNowPlaying, setProgress, writeNowPlaying]
  );

  const playAdjacent = useCallback(
    (direction: 1 | -1) => {
      const { queue: currentQueue, currentIndex, reshuffleAtEnd } = usePlaylistStore.getState();
      if (!currentQueue.length) {
        return;
      }

      const index = findAdjacentPlayableIndex(
        currentQueue,
        currentIndex,
        direction,
        failedVideoIdsRef.current
      );
      if (index < 0) {
        updateMessage('No playable videos available in queue.');
        return;
      }

      const startsNextRound = direction === 1 && index <= currentIndex;
      if (reshuffleAtEnd && startsNextRound) {
        const nextRound = shuffleNextRound(currentQueue, currentIndex);
        const first = findAdjacentPlayableIndex(nextRound, -1, 1, failedVideoIdsRef.current);
        setQueue(nextRound);
        setCurrentIndex(first);
        playIndex(first);
        return;
      }
      playIndex(index);
    },
    [playIndex, setCurrentIndex, setQueue, updateMessage]
  );

  const nextVideo = useCallback(() => playAdjacent(1), [playAdjacent]);
  const previousVideo = useCallback(() => playAdjacent(-1), [playAdjacent]);

  const togglePause = useCallback(() => {
    const player = playerRef.current;
    if (!player || !usePlaylistStore.getState().queue.length) {
      return;
    }

    if (isPlaying()) {
      player.pauseVideo?.();
      return;
    }

    player.playVideo?.();
  }, [isPlaying]);

  useEffect(() => {
    playIndexHandlerRef.current = playIndex;
  }, [playIndex]);

  useEffect(() => {
    nextVideoHandlerRef.current = nextVideo;
  }, [nextVideo]);

  // Before the player exists, the song starts once it is ready.
  const playFirst = useCallback(() => {
    setCurrentIndex(0);
    if (playerRef.current) {
      playIndex(0);
    } else {
      pendingPlayIndexRef.current = 0;
    }
  }, [playIndex, setCurrentIndex]);

  const reshuffleKeepCurrent = useCallback(() => {
    const currentQueue = usePlaylistStore.getState().queue;
    if (!currentQueue.length) {
      return;
    }

    setQueue(fisherYatesShuffle([...currentQueue]));
    setCurrentIndex(0);
    playIndex(0);
    updateMessage('Reshuffled.', true);
  }, [playIndex, setCurrentIndex, setQueue, updateMessage]);

  const setQueueAndPlay = useCallback(
    (items: VideoItem[], sourceLabel: string) => {
      const { items: playable, unavailableCount } = selectPlayableItems(items);
      if (!playable.length) {
        throw new Error('No playable items found.');
      }

      const { undo, dismissUndo } = usePlaylistStore.getState();
      if (undo?.affectsQueue) {
        dismissUndo();
      }
      pendingRequestsRef.current.reset();
      setQueue(fisherYatesShuffle([...playable]));
      setStatus(`${sourceLabel}: loaded ${playable.length} videos. Shuffled + playing.`);
      updateMessage(
        unavailableCount > 0
          ? `Loaded successfully. Filtered out ${unavailableCount} unavailable video(s).`
          : 'Loaded successfully.',
        true
      );
      playFirst();
    },
    [playFirst, setQueue, setStatus, updateMessage]
  );

  const addToQueue = useCallback(
    (items: VideoItem[], playNext: boolean) => {
      const { queue: currentQueue, currentIndex } = usePlaylistStore.getState();
      const nextQueue = insertItems(currentQueue, currentIndex, items, playNext);
      setQueue(nextQueue);
      saveQueueSession(nextQueue, currentIndex);
    },
    [saveQueueSession, setQueue]
  );

  const queueSongRequest = useCallback(
    (
      { videoId, title, durationSeconds }: SongRequest,
      requestedBy: string,
      ignoreLimit: boolean
    ): { accepted: boolean; reason?: string } => {
      const { maxRequestsPerUser } = useTwitchStore.getState();
      const pendingRequests = pendingRequestsRef.current;
      if (
        !ignoreLimit &&
        maxRequestsPerUser > 0 &&
        pendingRequests.count(requestedBy) >= maxRequestsPerUser
      ) {
        updateMessage(
          `Request ignored: ${requestedBy} reached the ${maxRequestsPerUser} song limit.`,
          true
        );
        return {
          accepted: false,
          reason: `you reached the ${maxRequestsPerUser} song request limit.`
        };
      }

      const { queue: currentQueue, currentIndex } = usePlaylistStore.getState();
      if (currentQueue.some((item) => item.videoId === videoId)) {
        updateMessage(`Ignored duplicate request (${videoId}) from ${requestedBy}.`);
        return {
          accepted: false,
          reason: 'that song is already in the queue.'
        };
      }

      const nextQueue = insertRequest(currentQueue, currentIndex, {
        videoId,
        title: formatRequestTitle(requestedBy, title ?? videoId),
        ...(durationSeconds && { durationSeconds })
      });
      setQueue(nextQueue);
      pendingRequests.add(requestedBy);

      setStatus(`Added song request from ${requestedBy}: ${title ?? videoId} (up next)`);
      updateMessage(`Song request queued as next song (${title ?? videoId}).`, true);

      void (async () => {
        const resolvedTitle = title ? null : await fetchYouTubeVideoTitle(videoId);
        if (!resolvedTitle) {
          return;
        }

        const latest = usePlaylistStore.getState();
        const renamed = renameRequest(latest.queue, videoId, requestedBy, resolvedTitle);
        if (renamed !== latest.queue) {
          setQueue(renamed);
          saveQueueSession(renamed, latest.currentIndex);
        }
      })();

      if (currentQueue.length) {
        saveQueueSession(nextQueue, currentIndex);
      } else {
        playFirst();
      }

      return { accepted: true };
    },
    [playFirst, saveQueueSession, setQueue, setStatus, updateMessage]
  );

  /** Starts playing at `startIndex` if the queue has been empty. */
  const restoreItems = useCallback(
    (removed: RemovedItem[], startIndex: number) => {
      const { queue: currentQueue, currentIndex } = usePlaylistStore.getState();
      const next = restoreToQueue(currentQueue, currentIndex, removed);
      setQueue(next.queue);
      setStatus('');
      updateMessage('Restored.', true);
      if (!currentQueue.length) {
        playIndex(Math.max(startIndex, 0));
        return;
      }
      setCurrentIndex(next.currentIndex);
      saveQueueSession(next.queue, next.currentIndex);
    },
    [playIndex, saveQueueSession, setCurrentIndex, setQueue, setStatus, updateMessage]
  );

  /** Returns a function that puts the songs back. */
  const removeIndices = useCallback(
    (indices: ReadonlySet<number>, text: string, removedCurrentText: string): (() => void) => {
      const { queue: currentQueue, currentIndex } = usePlaylistStore.getState();
      const removed = [...indices]
        .sort((a, b) => a - b)
        .map((index) => ({ index, item: currentQueue[index] }));
      const unsettle = removed.map(({ item }) => pendingRequestsRef.current.settle(item));
      const undo = () => {
        unsettle.forEach((revert) => revert());
        restoreItems(removed, currentIndex);
      };

      const next = removeFromQueue(currentQueue, currentIndex, indices);
      setQueue(next.queue);
      setCurrentIndex(next.currentIndex);

      if (!next.queue.length) {
        stopPlayer();
        setNowPlaying({ title: '(nothing)', videoId: '' });
        clearQueueSession();
        setStatus('Queue is empty.');
        updateMessage(text, true);
        return undo;
      }

      saveQueueSession(next.queue, next.currentIndex);
      if (next.removedCurrent) {
        playIndex(next.currentIndex);
      }
      updateMessage(next.removedCurrent ? removedCurrentText : text, true);
      return undo;
    },
    [
      clearQueueSession,
      playIndex,
      restoreItems,
      saveQueueSession,
      setCurrentIndex,
      setNowPlaying,
      setQueue,
      setStatus,
      stopPlayer,
      updateMessage
    ]
  );

  const moveQueueItem = useCallback(
    (from: number, to: number) => {
      const { queue: currentQueue, currentIndex } = usePlaylistStore.getState();
      if (from === to || !currentQueue[from] || !currentQueue[to]) {
        return;
      }

      const next = moveInQueue(currentQueue, currentIndex, from, to);
      setQueue(next.queue);
      setCurrentIndex(next.currentIndex);
      saveQueueSession(next.queue, next.currentIndex);
    },
    [saveQueueSession, setCurrentIndex, setQueue]
  );

  const playItemNext = useCallback(
    (index: number) => {
      const { currentIndex } = usePlaylistStore.getState();
      if (index !== currentIndex) {
        moveQueueItem(index, index < currentIndex ? currentIndex : currentIndex + 1);
      }
    },
    [moveQueueItem]
  );

  const removeQueueItem = useCallback(
    (index: number) => {
      const item = usePlaylistStore.getState().queue[index];
      if (!item) {
        return;
      }

      const run = removeIndices(
        new Set([index]),
        'Removed song from current queue.',
        'Removed current song and continued playback.'
      );
      offerUndo({ text: `Removed "${parseRequestTitle(item).title}".`, run, affectsQueue: true });
    },
    [offerUndo, removeIndices]
  );

  /** Returns the removed title, or null when this chatter has nothing waiting. */
  const removeLastRequest = useCallback(
    (requestedBy: string): string | null => {
      const { queue: currentQueue, currentIndex } = usePlaylistStore.getState();
      const index = pendingRequestsRef.current.findLastWaiting(
        currentQueue,
        currentIndex,
        requestedBy
      );
      if (index < 0) {
        return null;
      }

      const { title } = parseRequestTitle(currentQueue[index]);
      const text = `${requestedBy} took back a request.`;
      removeIndices(new Set([index]), text, text);
      return title;
    },
    [removeIndices]
  );

  const findRequestWait = useCallback((requestedBy: string): RequestWait | null => {
    const { queue: currentQueue, currentIndex, reshuffleAtEnd } = usePlaylistStore.getState();
    const offset = pendingRequestsRef.current.findNextWaitingOffset(
      currentQueue,
      currentIndex,
      requestedBy
    );
    if (offset < 0) {
      return null;
    }

    const index = (currentIndex + offset) % currentQueue.length;
    return {
      title: parseRequestTitle(currentQueue[index]).title,
      songsBefore: offset - 1,
      seconds: secondsUntil(
        currentQueue,
        currentIndex,
        offset,
        playerRef.current?.getCurrentTime?.() ?? 0
      ),
      afterReshuffle: reshuffleAtEnd && index < currentIndex
    };
  }, []);

  const removeAllRequestedSongs = useCallback(() => {
    const currentQueue = usePlaylistStore.getState().queue;
    if (!currentQueue.length) {
      return;
    }

    const indices = new Set(
      currentQueue.flatMap((item, index) => (isRequestItem(item) ? [index] : []))
    );
    if (!indices.size) {
      updateMessage('No song requests found in queue.', true);
      return;
    }

    const text = `Removed ${indices.size} request song(s).`;
    const run = removeIndices(
      indices,
      text,
      `${text} Current request was removed, continued playback.`
    );
    offerUndo({ text, run, affectsQueue: true });
  }, [offerUndo, removeIndices, updateMessage]);

  /** Returns a function that brings everything back. */
  const clearQueue = useCallback((): (() => void) => {
    const before = usePlaylistStore.getState();
    const pendingRequests = pendingRequestsRef.current;

    stopPlayer();
    resetPlaylistState();
    updateMessage('Cleared.', true);
    pendingPlayIndexRef.current = null;
    failedVideoIdsRef.current.clear();
    pendingRequestsRef.current = new PendingRequests();
    clearQueueSession();

    return () => {
      const {
        queue: currentQueue,
        setLoopCurrentSong,
        setManualInput
      } = usePlaylistStore.getState();
      if (!currentQueue.length) {
        pendingRequestsRef.current = pendingRequests;
      }
      setLoopCurrentSong(before.loopCurrentSong);
      setManualInput(before.manualInput);
      if (before.queue.length) {
        restoreItems(
          before.queue.map((item, index) => ({ index, item })),
          before.currentIndex
        );
      }
    };
  }, [clearQueueSession, resetPlaylistState, restoreItems, stopPlayer, updateMessage]);

  const handleExportQueue = useCallback(async (): Promise<MessageState | null> => {
    const { queue: items, currentIndex } = usePlaylistStore.getState();
    const createdAt = new Date().toISOString();
    const result = await exportJson(
      { kind: 'ytpl-queue', createdAt, currentIndex, items },
      `queue-${createdAt.replace(/[:.]/g, '-')}.json`
    );
    if (result) {
      updateMessage(result.text, result.ok);
    }
    return result;
  }, [updateMessage]);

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
            const total = usePlaylistStore.getState().queue.length;
            if (pendingIndex !== null && total) {
              pendingPlayIndexRef.current = null;
              playIndexHandlerRef.current(Math.min(Math.max(pendingIndex, 0), total - 1));
            }
          },
          onStateChange: (event) => {
            const duration = playerRef.current?.getDuration?.() ?? 0;
            if (duration > 0) {
              setProgress({
                position: playerRef.current?.getCurrentTime?.() ?? 0,
                duration,
                playing: event.data === window.YT?.PlayerState.PLAYING,
                at: Date.now()
              });
            }

            if (event.data === window.YT?.PlayerState.PLAYING) {
              void requestScreenWakeLock();
            } else if (
              event.data === window.YT?.PlayerState.PAUSED ||
              event.data === window.YT?.PlayerState.ENDED
            ) {
              void releaseScreenWakeLock();
            }

            if (event.data === window.YT?.PlayerState.ENDED) {
              const { loopCurrentSong, currentIndex } = usePlaylistStore.getState();
              if (loopCurrentSong && currentIndex >= 0) {
                playIndexHandlerRef.current(currentIndex);
                return;
              }
              nextVideoHandlerRef.current();
            }
          },
          onError: () => {
            const { queue: currentQueue, currentIndex } = usePlaylistStore.getState();
            const failedVideoId = currentQueue[currentIndex]?.videoId ?? '';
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
    setProgress,
    updateMessage
  ]);

  return {
    playerContainerRef,
    isPlaying,
    playIndex,
    nextVideo,
    previousVideo,
    togglePause,
    reshuffleKeepCurrent,
    setQueueAndPlay,
    addToQueue,
    queueSongRequest,
    removeLastRequest,
    findRequestWait,
    moveQueueItem,
    playItemNext,
    removeQueueItem,
    removeAllRequestedSongs,
    clearQueue,
    handleExportQueue
  };
}
