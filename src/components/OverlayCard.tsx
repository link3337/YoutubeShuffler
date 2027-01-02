import { Button, Card, Code, Group, Stack, Switch, Text } from '@mantine/core';
import { IconScreenShare } from '@tabler/icons-react';
import { useState } from 'react';
import type { OverlaySong } from '../../src-tauri/overlay/render.js';
import copyTextToClipboard from '../utils/util';
import type { OverlayOptions } from './hooks/useOverlay';
import { isPossibleTempo } from '../utils/songTempo';
import { CardTitle } from './CardTitle';
import { OverlayPreview } from './OverlayPreview';

type OverlayCardProps = {
  overlayPath: string;
  preview: OverlaySong;
  gifPreviewUrl: string;
  onChooseGif: () => Promise<string>;
  /** Beats per minute of the current song, once known. */
  songTempo: number | undefined;
  onSongTempoChange: (bpm: number) => void;
  options: OverlayOptions;
  onOptionsChange: (options: OverlayOptions) => void;
};

const SWITCHES: Array<{
  option: Exclude<keyof OverlayOptions, 'gif' | 'gifVersion'>;
  label: string;
}> = [
  { option: 'thumbnail', label: 'Show the thumbnail' },
  { option: 'artist', label: 'Show the artist' },
  { option: 'requester', label: 'Show who requested the song' },
  { option: 'progress', label: 'Show a progress bar' },
  { option: 'next', label: 'Show the next song' },
  { option: 'themed', label: 'Use the colors of the app theme' }
];

export function OverlayCard({
  overlayPath,
  preview,
  gifPreviewUrl,
  onChooseGif,
  songTempo,
  onSongTempoChange,
  options,
  onOptionsChange
}: OverlayCardProps) {
  const [copied, setCopied] = useState(false);
  const [gifError, setGifError] = useState('');

  return (
    <Card withBorder>
      <Stack gap="sm">
        <CardTitle icon={IconScreenShare}>OBS overlay</CardTitle>
        <Text size="sm">
          Shows the current song, its artist and thumbnail, and who requested it. In OBS, add a{' '}
          <b>Browser</b> source, tick <b>Local file</b> and choose this file. A size of 600 × 160
          works well.
        </Text>
        <Group gap="xs" wrap="wrap">
          <Code style={{ overflowWrap: 'anywhere' }}>{overlayPath}</Code>
          <Button
            size="compact-sm"
            variant="default"
            disabled={!overlayPath}
            onClick={async () => setCopied(await copyTextToClipboard(overlayPath))}
          >
            {copied ? 'Copied' : 'Copy path'}
          </Button>
        </Group>
        <OverlayPreview song={preview} gifUrl={gifPreviewUrl} />
        {SWITCHES.map(({ option, label }) => (
          <Switch
            key={option}
            label={label}
            checked={options[option]}
            onChange={(event) =>
              onOptionsChange({ ...options, [option]: event.currentTarget.checked })
            }
          />
        ))}
        <Group gap="sm">
          <Switch
            label="Show a dancing GIF while a song plays"
            checked={options.gif && options.gifVersion > 0}
            disabled={!options.gifVersion}
            onChange={(event) => onOptionsChange({ ...options, gif: event.currentTarget.checked })}
          />
          <Button
            size="compact-sm"
            variant="default"
            onClick={async () => setGifError(await onChooseGif())}
          >
            Choose GIF
          </Button>
        </Group>
        {songTempo && (
          <Group gap="xs">
            <Text size="sm">
              The GIF dances to {Math.round(songTempo)} BPM. Too fast or too slow for this song?
            </Text>
            {[
              { label: '½×', name: 'Half the tempo', bpm: songTempo / 2 },
              { label: '2×', name: 'Double the tempo', bpm: songTempo * 2 }
            ].map(({ label, name, bpm }) => (
              <Button
                key={name}
                size="compact-sm"
                variant="default"
                aria-label={name}
                disabled={!isPossibleTempo(bpm)}
                onClick={() => onSongTempoChange(bpm)}
              >
                {label}
              </Button>
            ))}
          </Group>
        )}
        {gifError && (
          <Text size="sm" c="red">
            {gifError}
          </Text>
        )}
        <Text size="xs" c="dimmed">
          The title is always shown. If it already names the artist, the artist is not repeated.
        </Text>
      </Stack>
    </Card>
  );
}
