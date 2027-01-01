import {
  Badge,
  Button,
  Card,
  Group,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Textarea
} from '@mantine/core';
import { IconBrandTwitch } from '@tabler/icons-react';
import { saveTwitchToken, useTwitchStore } from '../stores/twitchStore';
import { isTauriRuntime } from '../utils/tauri';
import { normalizeTwitchChannelInput } from '../utils/twitch';
import { CardTitle } from './CardTitle';

type TwitchRequestCardProps = {
  onConnect: () => void;
  onDisconnect: () => void;
};

export function TwitchRequestCard({ onConnect, onDisconnect }: TwitchRequestCardProps) {
  const channel = useTwitchStore((state) => state.twitchChannel);
  const oauthToken = useTwitchStore((state) => state.twitchOauthToken);
  const shadowbannedUsers = useTwitchStore((state) => state.shadowbannedUsers);
  const blacklistedSongs = useTwitchStore((state) => state.blacklistedSongs);
  const connected = useTwitchStore((state) => state.twitchConnected);
  const reconnecting = useTwitchStore((state) => state.twitchReconnecting);
  const active = connected || reconnecting;
  const requestCount = useTwitchStore((state) => state.requestCount);

  const onChannelChange = useTwitchStore((state) => state.setTwitchChannel);
  const onOauthTokenChange = useTwitchStore((state) => state.setTwitchOauthToken);
  const onShadowbannedUsersChange = useTwitchStore((state) => state.setShadowbannedUsers);
  const onBlacklistedSongsChange = useTwitchStore((state) => state.setBlacklistedSongs);

  const trimmedChannel = channel.trim();
  const normalizedChannel = normalizeTwitchChannelInput(channel);
  const channelValidationError =
    trimmedChannel && !normalizedChannel
      ? 'Use a channel name (example: ohnepixel) or a Twitch URL like https://www.twitch.tv/ohnepixel.'
      : null;

  return (
    <Card withBorder>
      <Stack gap="sm">
        <Group justify="space-between" align="center">
          <CardTitle icon={IconBrandTwitch}>Twitch song requests</CardTitle>
          <Group gap="xs">
            <Badge color={connected ? 'green' : reconnecting ? 'yellow' : 'gray'} variant="light">
              {connected ? 'Connected' : reconnecting ? 'Reconnecting' : 'Disconnected'}
            </Badge>
            <Badge variant="light">{requestCount} added</Badge>
          </Group>
        </Group>

        <TextInput
          label={
            <Group gap={4} align="center">
              <Text size="sm">Channel</Text>
            </Group>
          }
          placeholder="your_channel or https://www.twitch.tv/your_channel"
          value={channel}
          onChange={(event) => onChannelChange(event.currentTarget.value)}
          description="Accepted: channel name or Twitch channel URL."
          error={channelValidationError}
          disabled={active}
        />

        <PasswordInput
          label="OAuth token"
          placeholder="oauth:xxxxxxxxxxxxxxxx"
          value={oauthToken}
          onChange={(event) => onOauthTokenChange(event.currentTarget.value)}
          onBlur={() => void saveTwitchToken()}
          disabled={active}
        />

        <Textarea
          label="Shadowbanned users (one username per line)"
          placeholder={'baduser1\nbaduser2'}
          value={shadowbannedUsers}
          onChange={(event) => onShadowbannedUsersChange(event.currentTarget.value)}
          autosize
          minRows={3}
        />

        <Textarea
          label="Blacklisted songs (YouTube ID or URL, one per line)"
          placeholder={'dQw4w9WgXcQ\nhttps://youtu.be/J---aiyznGQ'}
          value={blacklistedSongs}
          onChange={(event) => onBlacklistedSongsChange(event.currentTarget.value)}
          autosize
          minRows={3}
        />

        <Group gap="xs" wrap="wrap">
          <Button onClick={onConnect} disabled={active}>
            Connect chat
          </Button>
          <Button variant="default" onClick={onDisconnect} disabled={!active}>
            Disconnect
          </Button>
        </Group>

        <Text size="xs" c="dimmed">
          Viewers can request with <b>!sr</b> or <b>!songrequest</b> followed by a YouTube URL/ID
          {isTauriRuntime() ? ' or a song name' : ''}.
        </Text>
      </Stack>
    </Card>
  );
}
