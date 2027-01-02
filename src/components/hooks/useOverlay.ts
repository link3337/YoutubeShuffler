import { rgba, useComputedColorScheme, useMantineTheme } from '@mantine/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useMemo, useState } from 'react';
import type { OverlaySong } from '../../../src-tauri/overlay/render.js';
import { usePlaylistStore } from '../../stores/playlistStore';
import { fetchChannelName, pickArtist } from '../../utils/artist';
import { getUpNextTitle, parseRequestTitle } from '../../utils/queue';
import { getGifSpeed, loadSongTempos, saveSongTempo } from '../../utils/songTempo';
import { isTauriRuntime, safeInvoke } from '../../utils/tauri';

const STORAGE_KEY = 'ytpl_overlay_options';

export type OverlayOptions = {
  thumbnail: boolean;
  artist: boolean;
  requester: boolean;
  themed: boolean;
  progress: boolean;
  next: boolean;
  gif: boolean;
  /** Changes with every chosen GIF, so that OBS loads the new one. 0 without one. */
  gifVersion: number;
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
    next: false,
    gif: false,
    gifVersion: 0
  };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') };
  } catch {
    return defaults;
  }
}

/** As a data URL, because the security policy allows those but not files. */
async function loadGif(): Promise<string> {
  const contents = await safeInvoke<ArrayBuffer>('load_overlay_gif');
  if (!contents) {
    return '';
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([contents], { type: 'image/gif' }));
  });
}

/** Keeps the OBS overlay page up to date. Desktop only. */
export function useOverlay() {
  const [overlayPath, setOverlayPath] = useState('');
  const [overlayOptions, setOptions] = useState(loadOptions);
  const [gifPreviewUrl, setGifPreviewUrl] = useState('');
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
  const gif =
    overlayOptions.gif && overlayOptions.gifVersion
      ? `dancing.gif?${overlayOptions.gifVersion}`
      : '';
  const dancing = usePlaylistStore((state) => Boolean(gif && state.progress?.playing));
  const [tempos, setTempos] = useState(loadSongTempos);
  const bpm = videoId ? tempos[videoId] : undefined;
  const gifSpeed = getGifSpeed(bpm);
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
            progress,
            gif,
            dancing,
            gifSpeed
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
  }, [dancing, gif, gifSpeed, next, overlayColors, overlayOptions, progress, title, videoId]);

  useEffect(() => {
    if (!isTauriRuntime() || !dancing) {
      return;
    }
    const follow = (song: { videoId: string; findTempo: boolean } | null) =>
      safeInvoke('follow_sound', { song }).catch((error) =>
        console.warn('The overlay cannot follow the sound', error)
      );
    // Not measured again, because that would undo a correction.
    void follow({ videoId, findTempo: !loadSongTempos()[videoId] });
    return () => void follow(null);
  }, [dancing, videoId]);

  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }
    const listening = listen<{ videoId: string; bpm: number }>('song-tempo', ({ payload }) =>
      setTempos(saveSongTempo(payload.videoId, payload.bpm))
    );
    listening.catch((error) => console.warn('Could not listen for the tempo', error));
    return () => void listening.then((stop) => stop()).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!isTauriRuntime() || !gif) {
      return;
    }
    let outdated = false;
    loadGif()
      .then((url) => !outdated && setGifPreviewUrl(url))
      .catch((error) => console.warn('Could not load the GIF', error));
    return () => {
      outdated = true;
    };
  }, [gif]);

  const overlayPreview = useMemo<OverlaySong>(
    () =>
      shownSong ?? {
        ...SAMPLE,
        artist: overlayOptions.artist ? SAMPLE.artist : '',
        requestedBy: overlayOptions.requester ? SAMPLE.requestedBy : '',
        next: overlayOptions.next ? 'Another song' : '',
        showThumbnail: overlayOptions.thumbnail,
        colors: overlayColors,
        progress: overlayOptions.progress ? SAMPLE_PROGRESS : null,
        gif,
        dancing: true,
        gifSpeed: 1
      },
    [gif, overlayColors, overlayOptions, shownSong]
  );

  const setOverlayOptions = (options: OverlayOptions) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(options));
    setOptions(options);
  };

  /** Returns what went wrong, or '' otherwise. */
  const chooseOverlayGif = async (): Promise<string> => {
    try {
      if (await safeInvoke<boolean>('choose_overlay_gif')) {
        setOverlayOptions({ ...overlayOptions, gif: true, gifVersion: Date.now() });
      }
      return '';
    } catch (error) {
      return String(error);
    }
  };

  return {
    overlayPath,
    overlayOptions,
    setOverlayOptions,
    overlayPreview,
    gifPreviewUrl,
    chooseOverlayGif,
    songTempo: gif ? bpm : undefined,
    setSongTempo: (value: number) => setTempos(saveSongTempo(videoId, value))
  };
}
