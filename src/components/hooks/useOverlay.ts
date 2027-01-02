import { rgba, useComputedColorScheme, useMantineTheme } from '@mantine/core';
import { useEffect, useMemo, useState } from 'react';
import type { OverlaySong } from '../../../src-tauri/overlay/render.js';
import { usePlaylistStore } from '../../stores/playlistStore';
import { fetchChannelName, pickArtist } from '../../utils/artist';
import { getUpNextTitle, parseRequestTitle } from '../../utils/queue';
import { isTauriRuntime, safeInvoke } from '../../utils/tauri';

const STORAGE_KEY = 'ytpl_overlay_options';

export type OverlayOptions = {
  thumbnail: boolean;
  artist: boolean;
  requester: boolean;
  themed: boolean;
  progress: boolean;
  next: boolean;
};

const SAMPLE: Pick<OverlaySong, 'videoId' | 'title' | 'artist' | 'requestedBy'> = {
  videoId: '',
  title: 'Song title',
  artist: 'Artist',
  requestedBy: 'Viewer'
};
const SAMPLE_PROGRESS = { position: 80, duration: 200, playing: false, at: 0 };

function loadOptions(): OverlayOptions {
  const defaults = {
    thumbnail: true,
    artist: true,
    requester: true,
    themed: false,
    progress: false,
    next: false
  };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') };
  } catch {
    return defaults;
  }
}

/** Keeps the OBS overlay page up to date. Desktop only. */
export function useOverlay() {
  const [overlayPath, setOverlayPath] = useState('');
  const [overlayOptions, setOptions] = useState(loadOptions);
  const [shownSong, setShownSong] = useState<OverlaySong | null>(null);
  const videoId = usePlaylistStore((state) => state.nowPlaying.videoId);
  // The title of a request may arrive after the song has started.
  const queuedTitle = usePlaylistStore((state) => {
    const item = state.queue[state.currentIndex];
    return item?.videoId === state.nowPlaying.videoId ? item?.title : undefined;
  });
  const fallbackTitle = usePlaylistStore((state) => state.nowPlaying.title);
  const title = queuedTitle ?? fallbackTitle;
  // Not read while they are off, so the page is not rewritten for nothing.
  const progress = usePlaylistStore((state) => (overlayOptions.progress ? state.progress : null));
  const next = usePlaylistStore((state) =>
    overlayOptions.next && !state.loopCurrentSong
      ? getUpNextTitle(state.queue, state.currentIndex, state.reshuffleAtEnd)
      : ''
  );

  const { colors, white, black } = useMantineTheme();
  const isDark = useComputedColorScheme('dark') === 'dark';
  const background = rgba(isDark ? colors.dark[7] : white, 0.88);
  const text = isDark ? white : black;
  const accent = colors.brand[5];
  const overlayColors = useMemo(
    () => (overlayOptions.themed ? { background, text, accent } : null),
    [accent, background, overlayOptions.themed, text]
  );

  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }

    let outdated = false;
    void (async () => {
      const parsed = parseRequestTitle({ title });
      const artist =
        videoId && overlayOptions.artist
          ? pickArtist(parsed.title, await fetchChannelName(videoId))
          : '';
      if (outdated) {
        return;
      }

      const song = videoId
        ? {
            videoId,
            title: parsed.title,
            artist,
            requestedBy: overlayOptions.requester ? parsed.requestedBy : '',
            next,
            showThumbnail: overlayOptions.thumbnail,
            colors: overlayColors,
            progress
          }
        : null;
      setShownSong(song);
      try {
        setOverlayPath((await safeInvoke<string>('update_overlay', { song })) ?? '');
      } catch (error) {
        console.warn('Could not update the OBS overlay', error);
      }
    })();

    return () => {
      outdated = true;
    };
  }, [next, overlayColors, overlayOptions, progress, title, videoId]);

  const overlayPreview = useMemo<OverlaySong>(
    () =>
      shownSong ?? {
        ...SAMPLE,
        artist: overlayOptions.artist ? SAMPLE.artist : '',
        requestedBy: overlayOptions.requester ? SAMPLE.requestedBy : '',
        next: overlayOptions.next ? 'Another song' : '',
        showThumbnail: overlayOptions.thumbnail,
        colors: overlayColors,
        progress: overlayOptions.progress ? SAMPLE_PROGRESS : null
      },
    [overlayColors, overlayOptions, shownSong]
  );

  const setOverlayOptions = (options: OverlayOptions) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(options));
    setOptions(options);
  };

  return { overlayPath, overlayOptions, setOverlayOptions, overlayPreview };
}
