import { ActionIcon, Box, Button, Group, Text } from '@mantine/core';
import {
  IconArrowsShuffle,
  IconLink,
  IconPlayerSkipBack,
  IconPlayerSkipForward,
  IconRepeat
} from '@tabler/icons-react';
import type { RefObject } from 'react';
import { useState } from 'react';
import copyTextToClipboard from '../utils/util';
import { NowPlayingCard } from './NowPlayingCard';
import './PlayerArea.css';

type PlayerAreaProps = {
  nowPlaying: { title: string; videoId: string };
  playerRef: RefObject<HTMLDivElement | null>;
  queueLength: number;
  currentIndex: number;
  onPrev: () => void;
  onNext: () => void;
  loopCurrentSong: boolean;
  onToggleLoopCurrentSong: () => void;
  reshuffleAtEnd: boolean;
  onToggleReshuffleAtEnd: () => void;
};

export function PlayerArea({
  nowPlaying,
  playerRef,
  queueLength,
  currentIndex,
  onPrev,
  onNext,
  loopCurrentSong,
  onToggleLoopCurrentSong,
  reshuffleAtEnd,
  onToggleReshuffleAtEnd
}: PlayerAreaProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyLink = async () => {
    if (!nowPlaying?.videoId) return;
    const url = `https://youtu.be/${nowPlaying.videoId}`;
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };
  return (
    <Box className="player-area">
      <NowPlayingCard
        title={nowPlaying.title}
        videoId={nowPlaying.videoId}
        positionInQueue={currentIndex >= 0 ? currentIndex + 1 : undefined}
        queueLength={queueLength}
      />
      <Group gap="xs" my="md" wrap="wrap">
        <ActionIcon
          size={42}
          radius="xl"
          variant="light"
          onClick={onPrev}
          disabled={!queueLength}
          aria-label="Previous"
        >
          <IconPlayerSkipBack size={20} />
        </ActionIcon>
        <ActionIcon
          size={42}
          radius="xl"
          onClick={onNext}
          disabled={!queueLength}
          aria-label="Next"
        >
          <IconPlayerSkipForward size={20} />
        </ActionIcon>
        <Button
          radius="xl"
          variant={loopCurrentSong ? 'filled' : 'default'}
          onClick={onToggleLoopCurrentSong}
          disabled={!queueLength}
          aria-pressed={loopCurrentSong}
          aria-label="Toggle loop"
        >
          <IconRepeat size={16} style={{ marginRight: 8 }} /> Loop
        </Button>
        <Button
          radius="xl"
          variant={reshuffleAtEnd ? 'filled' : 'default'}
          onClick={onToggleReshuffleAtEnd}
          aria-pressed={reshuffleAtEnd}
          title="Play the queue in a new order each time it ends"
        >
          <IconArrowsShuffle size={16} style={{ marginRight: 8 }} /> Shuffle at end
        </Button>
        <Button
          radius="xl"
          variant="default"
          onClick={handleCopyLink}
          disabled={!nowPlaying?.videoId}
          aria-label="Copy link"
        >
          {copied ? (
            'Copied'
          ) : (
            <>
              <IconLink size={16} style={{ marginRight: 8 }} />
              Copy link
            </>
          )}
        </Button>
      </Group>

      <div id="player" ref={playerRef} className="player-iframe" />

      <Text c="dimmed" size="xs" mt="xs">
        Unplayable/private/region-blocked videos are auto-skipped.
      </Text>
    </Box>
  );
}

export default PlayerArea;
