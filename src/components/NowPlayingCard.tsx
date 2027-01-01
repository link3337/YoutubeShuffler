import { Badge, Card, Group, Text } from '@mantine/core';
import './PlayerArea.css';

type NowPlayingCardProps = {
  title: string;
  videoId: string;
  positionInQueue?: number; // 1-based
  queueLength?: number;
};

export function NowPlayingCard({
  title,
  videoId,
  positionInQueue,
  queueLength
}: NowPlayingCardProps) {
  return (
    <Card withBorder className="now-playing-card">
      <Text size="sm" className="now-playing-label">
        Now playing: <b className="now-playing-title">{title || '(nothing)'}</b>
      </Text>
      <Group gap="xs" mt={8}>
        {typeof positionInQueue === 'number' && (
          <Badge variant="light" tt="none">
            {positionInQueue}
            {typeof queueLength === 'number' ? ` of ${queueLength}` : ''}
          </Badge>
        )}
        {videoId && (
          <Text c="dimmed" size="xs">
            Video ID: {videoId}
          </Text>
        )}
      </Group>
    </Card>
  );
}
