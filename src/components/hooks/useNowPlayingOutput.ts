import { open } from '@tauri-apps/plugin-dialog';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePlaylistStore } from '../../stores/playlistStore';
import { sanitizeTitleForTextFile } from '../../utils/playlist';
import { isTauriRuntime, safeInvoke } from '../../utils/tauri';
import {
  canUseWebNowPlayingFileOutput,
  clearWebNowPlayingFileHandle,
  getWebNowPlayingFilePermission,
  loadWebNowPlayingFileHandle,
  pickWebNowPlayingFile,
  requestWebNowPlayingFilePermission,
  saveWebNowPlayingFileHandle,
  writeToWebNowPlayingFile
} from '../../utils/webNowPlayingFile';

const NOW_PLAYING_FILE_NAME = 'current_song.txt';

/** Writes the current title to a text file, for example for OBS. */
export function useNowPlayingOutput() {
  const isWebNowPlayingMode = !isTauriRuntime();
  const nowPlayingFolder = usePlaylistStore((state) => state.nowPlayingFolder);
  const nowPlayingTemplate = usePlaylistStore((state) => state.nowPlayingTemplate);
  const updateMessage = usePlaylistStore((state) => state.updateMessage);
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
  const webNowPlayingFileHandleRef = useRef<FileSystemFileHandle | null>(null);
  const [webNowPlayingFileLabel, setWebNowPlayingFileLabel] = useState('Not selected');
  const [needsWebNowPlayingReauth, setNeedsWebNowPlayingReauth] = useState(false);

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

  useEffect(() => {
    initializeNowPlayingFolder();
  }, [initializeNowPlayingFolder]);

  useEffect(() => {
    initializeNowPlayingTemplate();
  }, [initializeNowPlayingTemplate]);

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

  const writeNowPlaying = useCallback(
    async (title: string) => {
      try {
        // Without a song, the text around the title is left out too.
        const renderedTitle = title ? applyNowPlayingTemplate(nowPlayingTemplate, title) : '';
        if (isWebNowPlayingMode) {
          const handle = webNowPlayingFileHandleRef.current;
          if (!handle) {
            // The file is optional, so this is not an error.
            return;
          }

          await writeToWebNowPlayingFile(handle, `${renderedTitle}\n`);
          setNeedsWebNowPlayingReauth(false);
          return;
        }

        await safeInvoke('write_now_playing', {
          title: renderedTitle,
          path: resolveNowPlayingPath(nowPlayingFolder)
        });
      } catch (error) {
        updateMessage(`Could not write now playing file: ${String(error)}`);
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

  return {
    writeNowPlaying,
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
}
