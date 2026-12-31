import { useEffect, useState } from 'react';
import { usePlaylistStore } from '../../stores/playlistStore';
import { fetchChannelName, pickArtist } from '../../utils/artist';
import { parseRequestTitle } from '../../utils/queue';
import { isTauriRuntime, safeInvoke } from '../../utils/tauri';

const STORAGE_KEY = 'ytpl_overlay_options';

export type OverlayOptions = { thumbnail: boolean; artist: boolean; requester: boolean };

function loadOptions(): OverlayOptions {
  const defaults = { thumbnail: true, artist: true, requester: true };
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
  const videoId = usePlaylistStore((state) => state.nowPlaying.videoId);
  // The title of a request may arrive after the song has started.
  const queuedTitle = usePlaylistStore((state) => {
    const item = state.queue[state.currentIndex];
    return item?.videoId === state.nowPlaying.videoId ? item?.title : undefined;
  });
  const fallbackTitle = usePlaylistStore((state) => state.nowPlaying.title);
  const title = queuedTitle ?? fallbackTitle;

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
            showThumbnail: overlayOptions.thumbnail
          }
        : null;
      try {
        setOverlayPath((await safeInvoke<string>('update_overlay', { song })) ?? '');
      } catch (error) {
        console.warn('Could not update the OBS overlay', error);
      }
    })();

    return () => {
      outdated = true;
    };
  }, [overlayOptions, title, videoId]);

  const setOverlayOptions = (options: OverlayOptions) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(options));
    setOptions(options);
  };

  return { overlayPath, overlayOptions, setOverlayOptions };
}
