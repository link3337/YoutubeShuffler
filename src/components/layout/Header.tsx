import { Group, Paper, Text, Title } from '@mantine/core';

export default function Header() {
  return (
    <Paper withBorder radius="lg" p="lg" className="panel hero">
      <Group gap="lg" wrap="nowrap">
        <img src="/app-icon.png" alt="" width={72} height={72} className="hero-icon" />
        <div>
          <Title order={1} mb={4} className="title">
            Shuffle your playlists
          </Title>
          <Text c="dimmed">
            Import a playlist, paste video IDs, or take song requests from Twitch chat. Then shuffle
            and let it play.
          </Text>
        </div>
      </Group>
    </Paper>
  );
}
