import { Modal, SimpleGrid } from '@mantine/core';
import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { ImportCard } from '../ImportCard';
import { ImportedPlaylistsCard } from '../ImportedPlaylistsCard';
import { ManualInputCard } from '../ManualInputCard';
import type { PlaylistShufflerOutletContext } from '../PlaylistShufflerApp';
import { StatusMessage } from '../StatusMessage';
import Header from '../layout/Header';

export default function HomeRoute() {
  const [manualModalOpened, setManualModalOpened] = useState(false);

  const {
    manualInput,
    setManualInput,
    queue,
    loopCurrentSong,
    setLoopCurrentSong,
    status,
    message,
    handleImportYtdlp,
    handleImportHtml,
    handleImportUrl,
    isWebNowPlayingMode,
    reshuffleKeepCurrent,
    handleExportQueue,
    handleLoadManual,
    handleClear,
    importedPlaylists,
    handleLoadImportedPlaylist,
    handleDeleteImportedPlaylist,
    handleExportImportedPlaylist,
    handleLoadImportedPlaylists,
    handleRefreshImportedPlaylist,
    handleRenameImportedPlaylist,
    handleAddSongToImportedPlaylist,
    handleSaveQueueAsPlaylist,
    handleAddManualToQueue
  } = useOutletContext<PlaylistShufflerOutletContext>();

  return (
    <>
      {!queue.length && <Header />}
      <SimpleGrid cols={{ base: 1, md: 2, xl: 2 }} spacing="md">
        <ImportCard
          hasQueue={queue.length > 0}
          onImportYtdlp={handleImportYtdlp}
          onImportHtml={handleImportHtml}
          // yt-dlp only runs in the desktop app.
          onImportUrl={isWebNowPlayingMode ? undefined : handleImportUrl}
          onReshuffle={reshuffleKeepCurrent}
          onExportQueue={handleExportQueue}
          onOpenManualInput={() => setManualModalOpened(true)}
          onToggleLoopCurrentSong={() => setLoopCurrentSong(!loopCurrentSong)}
        />

        <ImportedPlaylistsCard
          playlists={importedPlaylists}
          onLoadPlaylist={handleLoadImportedPlaylist}
          onDeletePlaylist={handleDeleteImportedPlaylist}
          onExportPlaylist={handleExportImportedPlaylist}
          onLoadPlaylists={handleLoadImportedPlaylists}
          onRefreshPlaylist={handleRefreshImportedPlaylist}
          onRenamePlaylist={handleRenameImportedPlaylist}
          onAddSong={handleAddSongToImportedPlaylist}
          onSaveQueue={handleSaveQueueAsPlaylist}
          hasQueue={queue.length > 0}
        />
      </SimpleGrid>

      <Modal
        opened={manualModalOpened}
        onClose={() => setManualModalOpened(false)}
        title="Manual Input"
        size="lg"
      >
        <ManualInputCard
          value={manualInput}
          onChange={setManualInput}
          onLoad={handleLoadManual}
          onAddToQueue={() => handleAddManualToQueue(false)}
          onPlayNext={() => handleAddManualToQueue(true)}
          onClear={handleClear}
        />
      </Modal>

      <StatusMessage status={status} message={message} />
    </>
  );
}
