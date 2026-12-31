import { Button, Card, Code, Group, Stack, Switch, Text } from '@mantine/core';
import { useState } from 'react';
import copyTextToClipboard from '../utils/util';

type OverlayCardProps = {
  overlayPath: string;
  showThumbnail: boolean;
  onShowThumbnailChange: (show: boolean) => void;
};

export function OverlayCard({
  overlayPath,
  showThumbnail,
  onShowThumbnailChange
}: OverlayCardProps) {
  const [copied, setCopied] = useState(false);

  return (
    <Card withBorder radius="md">
      <Stack gap="sm">
        <Text size="xs" c="dimmed" fw={500}>
          OBS overlay
        </Text>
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
        <Switch
          label="Show the video thumbnail"
          checked={showThumbnail}
          onChange={(event) => onShowThumbnailChange(event.currentTarget.checked)}
        />
      </Stack>
    </Card>
  );
}
