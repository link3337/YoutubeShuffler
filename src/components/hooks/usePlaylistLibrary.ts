import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { usePlaylistStore } from '../../stores/playlistStore';
import type { ImportedPlaylistSummary, MessageState, VideoItem } from '../../types';
import { exportJson } from '../../utils/exportJson';
import {
  addItemsToImportedPlaylist,
  deleteImportedPlaylist,
  getImportedPlaylist,
  getImportedVideoTitles,
  listImportedPlaylists,
  removeItemFromImportedPlaylist,
  renameImportedPlaylist,
  syncImportedPlaylist,
  saveImportedPlaylist
} from '../../utils/importedPlaylistsDb';
import {
  extractPlaylistId,
  extractVideoIdFromLine,
  fetchYouTubeVideoTitle,
  isPrivateVideoTitle,
  parsePlaylistHtml,
  parseSharedPlaylist,
  getYtDlpPlaylistId,
  parseYtDlpJson,
  uniqueBy
} from '../../utils/playlist';
import { collectVideoIds } from '../../utils/queue';
import { createShareCode, isShareCode, readShareCode } from '../../utils/shareCode';
import { isTauriRuntime, safeInvoke } from '../../utils/tauri';
import copyTextToClipboard from '../../utils/util';

// Discord's limit for one message.
const LONG_SHARE_CODE = 2000;

type UsePlaylistLibraryArgs = {
  setQueueAndPlay: (items: VideoItem[], sourceLabel: string) => void;
  addToQueue: (items: VideoItem[], playNext: boolean) => void;
};

/** Imports playlists, and saves, shares and edits them. */
export function usePlaylistLibrary({ setQueueAndPlay, addToQueue }: UsePlaylistLibraryArgs) {
  const manualInput = usePlaylistStore((state) => state.manualInput);
  const setStatus = usePlaylistStore((state) => state.setStatus);
  const updateMessage = usePlaylistStore((state) => state.updateMessage);
  const [importedPlaylists, setImportedPlaylists] = useState<ImportedPlaylistSummary[]>([]);
  const [queueSourcePlaylist, setQueueSourcePlaylist] = useState<{
    id: string;
    name: string;
    videoIds: ReadonlySet<string>;
  } | null>(null);

  const fileInputYtdlpRef = useRef<HTMLInputElement | null>(null);
  const fileInputHtmlRef = useRef<HTMLInputElement | null>(null);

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
    void refreshImportedPlaylists();
  }, [refreshImportedPlaylists]);

  const handleImportYtdlp = useCallback(() => {
    fileInputYtdlpRef.current?.click();
  }, []);

  const handleImportHtml = useCallback(() => {
    fileInputHtmlRef.current?.click();
  }, []);

  // Loading a queue forgets the previous source; callers set the new one afterwards.
  const loadQueue = useCallback(
    (items: VideoItem[], sourceLabel: string) => {
      setQueueAndPlay(items, sourceLabel);
      setQueueSourcePlaylist(null);
    },
    [setQueueAndPlay]
  );

  const forgetQueueSource = useCallback(() => setQueueSourcePlaylist(null), []);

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
      loadQueue(items, shared ? 'Shared playlist' : 'yt-dlp import');
      try {
        const savedSummary = await saveImportedPlaylist({
          name: shared?.name || fallbackName,
          source: shared ? 'shared' : 'yt-dlp',
          items,
          playlistId: shared ? undefined : getYtDlpPlaylistId(text)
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
    [refreshImportedPlaylists, restoreSavedTitles, loadQueue]
  );

  const handleImportUrl = useCallback(
    async (input: string): Promise<boolean> => {
      if (isShareCode(input)) {
        try {
          updateMessage('');
          await importPlaylistJson(await readShareCode(input), 'Shared playlist');
          return true;
        } catch (error) {
          updateMessage(error instanceof Error ? error.message : String(error));
          return false;
        }
      }
      if (!isTauriRuntime()) {
        updateMessage('Paste a share code. It starts with "ytpl1:".');
        return false;
      }

      const playlistId = extractPlaylistId(input);
      if (!playlistId) {
        updateMessage(
          'Paste a YouTube playlist URL (it contains "list="), a playlist ID or a share code.'
        );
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
        loadQueue(items, 'HTML import (best-effort)');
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
      loadQueue,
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

          loadQueue(saved.items, `Saved import: ${saved.name}`);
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
    [refreshImportedPlaylists, loadQueue, updateMessage]
  );

  const handleLoadImportedPlaylists = useCallback(
    (ids: string[]) => {
      void (async () => {
        try {
          const saved = (await Promise.all(ids.map(getImportedPlaylist))).filter(
            (playlist) => playlist !== null
          );
          loadQueue(
            saved.flatMap((playlist) => playlist.items),
            `${saved.length} saved playlists`
          );
        } catch (error) {
          updateMessage(`Could not load the saved playlists: ${String(error)}`);
        }
      })();
    },
    [loadQueue, updateMessage]
  );

  /** Playlists saved before the app remembered their source need a link once. */
  const handleRefreshImportedPlaylist = useCallback(
    async (id: string, url?: string): Promise<MessageState> => {
      let result: MessageState;
      try {
        const playlistId = url
          ? extractPlaylistId(url)
          : (importedPlaylists.find((playlist) => playlist.id === id)?.playlistId ?? null);
        if (!playlistId) {
          throw new Error('Paste the link of this playlist on YouTube.');
        }

        const text = (await safeInvoke<string>('fetch_playlist', { playlistId })) ?? '';
        const added = await syncImportedPlaylist(
          id,
          playlistId,
          await restoreSavedTitles(parseYtDlpJson(text))
        );
        await refreshImportedPlaylists();
        result = {
          ok: true,
          text: !added.length
            ? 'Already up to date.'
            : added.length === 1
              ? `Added 1 new song: ${added[0].title}`
              : `Added ${added.length} new songs.`
        };
      } catch (error) {
        result = { ok: false, text: error instanceof Error ? error.message : String(error) };
      }
      updateMessage(result.text, result.ok);
      return result;
    },
    [importedPlaylists, refreshImportedPlaylists, restoreSavedTitles, updateMessage]
  );

  const handleExportImportedPlaylist = useCallback(
    async (id: string): Promise<MessageState | null> => {
      let result: MessageState | null;
      try {
        const saved = await getImportedPlaylist(id);
        if (!saved) {
          throw new Error('Saved playlist not found.');
        }

        const fileName = saved.name.replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim() || 'playlist';
        result = await exportJson(
          {
            kind: 'ytpl-playlist',
            name: saved.name,
            createdAt: new Date().toISOString(),
            items: saved.items
          },
          `${fileName}.json`
        );
      } catch (error) {
        result = { ok: false, text: `Could not export playlist: ${String(error)}` };
      }
      if (result) {
        updateMessage(result.text, result.ok);
      }
      return result;
    },
    [updateMessage]
  );

  const handleCopyShareCode = useCallback(
    async (id: string): Promise<MessageState> => {
      let result: MessageState;
      try {
        const saved = await getImportedPlaylist(id);
        if (!saved) {
          throw new Error('Saved playlist not found.');
        }

        const code = await createShareCode(saved.name, saved.items);
        if (!(await copyTextToClipboard(code))) {
          throw new Error('The clipboard is not available.');
        }
        result = {
          ok: true,
          text:
            code.length > LONG_SHARE_CODE
              ? `Copied share code (${code.length} characters). If that is too long for your chat app, use Export and send the file.`
              : 'Copied share code.'
        };
      } catch (error) {
        result = { ok: false, text: `Could not copy share code: ${String(error)}` };
      }
      updateMessage(result.text, result.ok);
      return result;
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
      const items = usePlaylistStore.getState().queue.filter((item) => item.videoId);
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
          const currentQueue = usePlaylistStore.getState().queue;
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
            loadQueue(items, 'Manual');
            return;
          }

          addToQueue(items, playNext);
          updateMessage(
            `Added ${items.length} song(s) ${playNext ? 'as up next' : 'to the end of the queue'}.`,
            true
          );
        } catch (error) {
          updateMessage(`Could not add songs: ${String(error)}`);
        }
      })();
    },
    [addToQueue, loadQueue, manualInput, resolveSongItems, updateMessage]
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

      loadQueue(ids, 'Manual IDs');
    } catch (error) {
      setStatus('');
      updateMessage(String(error instanceof Error ? error.message : error));
    }
  }, [manualInput, loadQueue, updateMessage]);

  const removeQueueItemFromSavedPlaylist = useCallback(
    (index: number) => {
      const videoId = usePlaylistStore.getState().queue[index]?.videoId;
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

  return {
    fileInputYtdlpRef,
    fileInputHtmlRef,
    handleYtdlpFileChange,
    handleHtmlFileChange,
    queueSourcePlaylist,
    forgetQueueSource,
    removeQueueItemFromSavedPlaylist,
    importedPlaylists,
    handleImportYtdlp,
    handleImportHtml,
    handleImportUrl,
    handleLoadManual,
    handleAddManualToQueue,
    handleLoadImportedPlaylist,
    handleLoadImportedPlaylists,
    handleRefreshImportedPlaylist,
    handleDeleteImportedPlaylist,
    handleExportImportedPlaylist,
    handleCopyShareCode,
    handleRenameImportedPlaylist,
    handleAddSongToImportedPlaylist,
    handleSaveQueueAsPlaylist
  };
}
