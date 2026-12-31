import { listen } from '@tauri-apps/api/event';
import { useEffect } from 'react';
import { isTauriRuntime } from '../../utils/tauri';

type UseMediaControlsArgs = {
  nowPlaying: { title: string; videoId: string };
  isPlaying: () => boolean;
  nextVideo: () => void;
  previousVideo: () => void;
  togglePause: () => void;
};

/** Media keys (browser media session or global shortcuts on desktop) and the space bar. */
export function useMediaControls({
  nowPlaying,
  isPlaying,
  nextVideo,
  previousVideo,
  togglePause
}: UseMediaControlsArgs) {
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    if (isTauriRuntime()) {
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
      if (!isPlaying()) {
        togglePause();
      }
    });
    setActionHandler('pause', () => {
      if (isPlaying()) {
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
  }, [isPlaying, nextVideo, previousVideo, togglePause]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    if (isTauriRuntime()) {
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

    mediaSession.playbackState = isPlaying() ? 'playing' : 'paused';
  }, [isPlaying, nowPlaying]);

  useEffect(() => {
    if (!isTauriRuntime()) {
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
}
