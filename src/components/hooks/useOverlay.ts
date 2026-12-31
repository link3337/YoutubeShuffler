import { useEffect, useState } from 'react';
import { usePlaylistStore } from '../../stores/playlistStore';
import { fetchChannelName, pickArtist } from '../../utils/artist';
import { parseRequestTitle } from '../../utils/queue';
import { isTauriRuntime, safeInvoke } from '../../utils/tauri';

const HIDE_THUMBNAIL_STORAGE_KEY = 'ytpl_overlay_hide_thumbnail';

/** Keeps the OBS overlay page up to date. Desktop only. */
export function useOverlay() {
  const [overlayPath, setOverlayPath] = useState('');
  const [showOverlayThumbnail, setShowThumbnail] = useState(
    () => localStorage.getItem(HIDE_THUMBNAIL_STORAGE_KEY) !== 'true'
  );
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
      const artist = videoId ? pickArtist(parsed.title, await fetchChannelName(videoId)) : '';
      if (outdated) {
        return;
      }

      const song = videoId
        ? { videoId, ...parsed, artist, showThumbnail: showOverlayThumbnail }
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
  }, [showOverlayThumbnail, title, videoId]);

  const setShowOverlayThumbnail = (show: boolean) => {
    localStorage.setItem(HIDE_THUMBNAIL_STORAGE_KEY, String(!show));
    setShowThumbnail(show);
  };

  return { overlayPath, showOverlayThumbnail, setShowOverlayThumbnail };
}
