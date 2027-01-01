import { Button, Card, Code, Group, Stack, Switch, Text } from '@mantine/core';
import { IconScreenShare } from '@tabler/icons-react';
import { useState } from 'react';
import copyTextToClipboard from '../utils/util';
import type { OverlayOptions } from './hooks/useOverlay';
import { CardTitle } from './CardTitle';

type OverlayCardProps = {
  overlayPath: string;
  options: OverlayOptions;
  onOptionsChange: (options: OverlayOptions) => void;
};

const SWITCHES: Array<{ option: keyof OverlayOptions; label: string }> = [
  { option: 'thumbnail', label: 'Show the thumbnail' },
  { option: 'artist', label: 'Show the artist' },
  { option: 'requester', label: 'Show who requested the song' },
  { option: 'themed', label: 'Use the colors of the app theme' }
];

export function OverlayCard({ overlayPath, options, onOptionsChange }: OverlayCardProps) {
  const [copied, setCopied] = useState(false);

  return (
    <Card withBorder>
      <Stack gap="sm">
        <CardTitle icon={IconScreenShare}>OBS overlay</CardTitle>
        <Text size="sm">
          Shows the current song, its artist and thumbnail, and who requested it. In OBS, add a{' '}
          <b>Browser</b> source, tick <b>Local file</b> and choose this file. A size of 600 × 120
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
        <Text size="xs" c="dimmed">
          The title is always shown. If it already names the artist, the artist is not repeated.
        </Text>
      </Stack>
    </Card>
  );
}
