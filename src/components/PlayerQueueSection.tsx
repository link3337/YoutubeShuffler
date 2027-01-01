import { SimpleGrid } from '@mantine/core';
import type { RefObject } from 'react';
import type { VideoItem } from '../types';
import PlayerArea from './PlayerArea';
import Queue from './Queue';

type PlayerQueueSectionProps = {
  nowPlaying: {
    title: string;
    videoId: string;
  };
  playerRef: RefObject<HTMLDivElement | null>;
  queue: VideoItem[];
  currentIndex: number;
  onPlayIndex: (index: number) => void;
  onRemoveIndex: (index: number) => void;
  onMoveIndex: (from: number, to: number) => void;
  onPlayIndexNext: (index: number) => void;
  onRemoveAllRequests: () => void;
  savedPlaylistName?: string | null;
  savedPlaylistVideoIds?: ReadonlySet<string>;
  onRemoveFromSavedPlaylist?: (index: number) => void;
  twitchConnected: boolean;
  onPrev: () => void;
  onNext: () => void;
  loopCurrentSong: boolean;
  onToggleLoopCurrentSong: () => void;
  reshuffleAtEnd: boolean;
  onToggleReshuffleAtEnd: () => void;
  isDarkMode?: boolean;
};

export function PlayerQueueSection({
  nowPlaying,
  playerRef,
  queue,
  currentIndex,
  onPlayIndex,
  onRemoveIndex,
  onMoveIndex,
  onPlayIndexNext,
  onRemoveAllRequests,
  savedPlaylistName,
  savedPlaylistVideoIds,
  onRemoveFromSavedPlaylist,
  twitchConnected,
  onPrev,
  onNext,
  loopCurrentSong,
  onToggleLoopCurrentSong,
  reshuffleAtEnd,
  onToggleReshuffleAtEnd,
  isDarkMode
}: PlayerQueueSectionProps) {
  return (
    <SimpleGrid cols={{ base: 1, md: 2 }} spacing={{ base: 'sm', md: 'md' }} mt="md">
      <PlayerArea
        nowPlaying={nowPlaying}
        playerRef={playerRef}
        queueLength={queue.length}
        currentIndex={currentIndex}
        onPrev={onPrev}
        onNext={onNext}
        loopCurrentSong={loopCurrentSong}
        onToggleLoopCurrentSong={onToggleLoopCurrentSong}
        reshuffleAtEnd={reshuffleAtEnd}
        onToggleReshuffleAtEnd={onToggleReshuffleAtEnd}
      />

      <Queue
        queue={queue}
        currentIndex={currentIndex}
        onPlayIndex={onPlayIndex}
        onRemoveIndex={onRemoveIndex}
        onMoveIndex={onMoveIndex}
        onPlayIndexNext={onPlayIndexNext}
        onRemoveAllRequests={onRemoveAllRequests}
        savedPlaylistName={savedPlaylistName}
        savedPlaylistVideoIds={savedPlaylistVideoIds}
        onRemoveFromSavedPlaylist={onRemoveFromSavedPlaylist}
        twitchConnected={twitchConnected}
        isDarkMode={isDarkMode}
      />
    </SimpleGrid>
  );
}
