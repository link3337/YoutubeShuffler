import { Box, Stack } from '@mantine/core';
import { useCallback } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import '../App.css';
import {
  selectCurrentIndex,
  selectLoopCurrentSong,
  selectNowPlaying,
  selectQueue,
  usePlaylistStore
} from '../stores/playlistStore';
import type { ImportedPlaylistSummary, MessageState, VideoItem } from '../types';
import { useChatCommands } from './hooks/useChatCommands';
import { useMediaControls } from './hooks/useMediaControls';
import { useNowPlayingOutput } from './hooks/useNowPlayingOutput';
import type { OverlaySong } from '../../src-tauri/overlay/render.js';
import { useOverlay, type OverlayOptions } from './hooks/useOverlay';
import { usePlaylistLibrary } from './hooks/usePlaylistLibrary';
import { useQueuePlayer } from './hooks/useQueuePlayer';
import { useTwitchRequests } from './hooks/useTwitchRequests';
import { PlayerQueueSection } from './PlayerQueueSection';
import { UndoToast } from './UndoToast';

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
  handleExportQueue: () => Promise<MessageState | null>;
  handleLoadManual: () => void;
  handleClear: () => void;
  importedPlaylists: ImportedPlaylistSummary[];
  handleLoadImportedPlaylist: (id: string) => void;
  handleDeleteImportedPlaylist: (id: string) => void;
  handleExportImportedPlaylist: (id: string) => Promise<MessageState | null>;
  handleLoadImportedPlaylists: (ids: string[]) => void;
  handleRefreshImportedPlaylist: (id: string, url?: string) => Promise<MessageState>;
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
  overlayPath: string;
  overlayOptions: OverlayOptions;
  setOverlayOptions: (options: OverlayOptions) => void;
  overlayPreview: OverlaySong;
  gifPreviewUrl: string;
  chooseOverlayGif: () => Promise<string>;
  songTempo: number | undefined;
  setSongTempo: (bpm: number) => void;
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

  const manualInput = usePlaylistStore((state) => state.manualInput);
  const setManualInput = usePlaylistStore((state) => state.setManualInput);
  const queue = usePlaylistStore(selectQueue);
  const currentIndex = usePlaylistStore(selectCurrentIndex);
  const loopCurrentSong = usePlaylistStore(selectLoopCurrentSong);
  const setLoopCurrentSong = usePlaylistStore((state) => state.setLoopCurrentSong);
  const reshuffleAtEnd = usePlaylistStore((state) => state.reshuffleAtEnd);
  const setReshuffleAtEnd = usePlaylistStore((state) => state.setReshuffleAtEnd);
  const status = usePlaylistStore((state) => state.status);
  const setStatus = usePlaylistStore((state) => state.setStatus);
  const message = usePlaylistStore((state) => state.message);
  const nowPlaying = usePlaylistStore(selectNowPlaying);
  const updateMessage = usePlaylistStore((state) => state.updateMessage);
  const offerUndo = usePlaylistStore((state) => state.offerUndo);

  const { writeNowPlaying, ...nowPlayingOutput } = useNowPlayingOutput();
  const player = useQueuePlayer(writeNowPlaying);
  const library = usePlaylistLibrary(player);
  const overlay = useOverlay();
  const { queueSourcePlaylist, setQueueSourcePlaylist } = library;
  const { clearQueue } = player;

  useMediaControls({ nowPlaying, ...player });

  const handleChatMessage = useChatCommands(player);
  const { connectTwitchChat, disconnectTwitchChat, twitchConnected } = useTwitchRequests({
    updateMessage,
    setStatus,
    onChatMessage: handleChatMessage
  });

  const handleClear = useCallback(() => {
    const restoreQueue = clearQueue();
    setQueueSourcePlaylist(null);
    offerUndo({
      text: 'Cleared the queue.',
      run: () => {
        restoreQueue();
        setQueueSourcePlaylist(queueSourcePlaylist);
      },
      affectsQueue: true
    });
  }, [clearQueue, offerUndo, queueSourcePlaylist, setQueueSourcePlaylist]);

  const outletContext: PlaylistShufflerOutletContext = {
    ...player,
    ...library,
    ...nowPlayingOutput,
    ...overlay,
    manualInput,
    setManualInput,
    queue,
    currentIndex,
    loopCurrentSong,
    setLoopCurrentSong,
    status,
    message,
    nowPlaying,
    handleClear,
    isDarkMode,
    onToggleTheme,
    connectTwitchChat,
    disconnectTwitchChat
  };

  return (
    <Stack gap="md">
      {/* Moved with CSS when the queue is empty: moving the element would reload the player. */}
      <Box display={isHomeRoute ? undefined : 'none'} style={{ order: queue.length ? 0 : 1 }}>
        <PlayerQueueSection
          nowPlaying={nowPlaying}
          playerRef={player.playerContainerRef}
          queue={queue}
          currentIndex={currentIndex}
          onPlayIndex={player.playIndex}
          onRemoveIndex={player.removeQueueItem}
          onMoveIndex={player.moveQueueItem}
          onPlayIndexNext={player.playItemNext}
          onRemoveAllRequests={player.removeAllRequestedSongs}
          onReshuffle={player.reshuffleKeepCurrent}
          onExportQueue={player.handleExportQueue}
          savedPlaylistName={queueSourcePlaylist?.name ?? null}
          savedPlaylistVideoIds={queueSourcePlaylist?.videoIds}
          onRemoveFromSavedPlaylist={
            queueSourcePlaylist ? library.removeQueueItemFromSavedPlaylist : undefined
          }
          twitchConnected={twitchConnected}
          onPrev={player.previousVideo}
          onNext={player.nextVideo}
          loopCurrentSong={loopCurrentSong}
          onToggleLoopCurrentSong={() => setLoopCurrentSong(!loopCurrentSong)}
          reshuffleAtEnd={reshuffleAtEnd}
          onToggleReshuffleAtEnd={() => setReshuffleAtEnd(!reshuffleAtEnd)}
          isDarkMode={isDarkMode}
        />
      </Box>

      <Outlet context={outletContext} />

      <UndoToast />

      <div className="hidden-inputs">
        <input
          ref={library.fileInputYtdlpRef}
          type="file"
          accept=".json,application/json"
          onChange={library.handleYtdlpFileChange}
        />
        <input
          ref={library.fileInputHtmlRef}
          type="file"
          accept=".html,text/html"
          onChange={library.handleHtmlFileChange}
        />
      </div>
    </Stack>
  );
}
