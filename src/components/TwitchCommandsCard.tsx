import { Card, NumberInput, Select, SimpleGrid, Stack, Switch, Text } from '@mantine/core';
import { IconMessage } from '@tabler/icons-react';
import { resolvePermission, useTwitchStore } from '../stores/twitchStore';
import type { ChatCommand, ChatRole, Permission } from '../utils/chatCommands';
import { isTauriRuntime } from '../utils/tauri';
import { CardTitle } from './CardTitle';

const COMMANDS: Array<{ command: ChatCommand; label: string; description: string }> = [
  { command: 'request', label: '!sr / !songrequest', description: 'Request a song' },
  { command: 'wrongSong', label: '!wrongsong', description: 'Take back your own last request' },
  { command: 'currentSong', label: '!currentsong', description: 'Show the current song' },
  { command: 'lastSong', label: '!lastsong', description: 'Show the song before this one' },
  { command: 'queue', label: '!queue', description: 'Show the next songs' },
  { command: 'when', label: '!when', description: 'Show when your own next request plays' },
  { command: 'voteSkip', label: '!voteskip', description: 'Vote to skip the current song' },
  { command: 'skip', label: '!skip', description: 'Skip the current song right away' }
];

const ROLE_LABELS: Array<{ value: ChatRole; label: string }> = [
  { value: 'subscriber', label: 'Subscribers and up' },
  { value: 'vip', label: 'VIPs and up' },
  { value: 'moderator', label: 'Moderators and up' },
  { value: 'broadcaster', label: 'Only the streamer' }
];

const PERMISSION_OPTIONS = [
  { value: 'off', label: 'Off' },
  { value: 'everyone', label: 'Everyone' },
  { value: 'follower', label: 'Followers and up' },
  ...ROLE_LABELS
];

const EXEMPT_OPTIONS = [{ value: 'off', label: 'Nobody' }, ...ROLE_LABELS];

type NumberSettingProps = {
  label: string;
  description: string;
  value: number;
  min?: number;
  max: number;
  onChange: (value: number) => void;
};

function NumberSetting({ min = 0, onChange, ...props }: NumberSettingProps) {
  return (
    <NumberInput
      {...props}
      min={min}
      step={1}
      allowDecimal={false}
      clampBehavior="strict"
      onChange={(value) => {
        if (typeof value === 'number' && Number.isFinite(value) && value >= min) {
          onChange(Math.min(props.max, Math.floor(value)));
        }
      }}
    />
  );
}

export function TwitchCommandsCard() {
  const settings = useTwitchStore();
  const isDesktop = isTauriRuntime();
  const permissionOf = (command: ChatCommand) =>
    resolvePermission(settings.commandPermissions, command);
  const checksFollowers = COMMANDS.some(({ command }) => permissionOf(command) === 'follower');

  return (
    <Card withBorder>
      <Stack gap="sm">
        <CardTitle icon={IconMessage}>Chat commands</CardTitle>
        <Text size="sm">Choose who can use each command.</Text>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          {COMMANDS.map(({ command, label, description }) => (
            <Select
              key={command}
              label={label}
              description={description}
              data={PERMISSION_OPTIONS}
              value={permissionOf(command)}
              allowDeselect={false}
              onChange={(value) =>
                value && settings.setCommandPermission(command, value as Permission)
              }
            />
          ))}
        </SimpleGrid>
        {checksFollowers && (
          <Text size="xs" c="yellow">
            Checking followers needs an OAuth token of the streamer or a moderator with the scope{' '}
            <b>moderator:read:followers</b>. Without it, only subscribers and up get through.
          </Text>
        )}

        <Text size="sm" fw={600} mt="xs">
          Limits
        </Text>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <NumberSetting
            label="Max requests per user"
            description="Songs one viewer can have waiting. 0 = no limit."
            value={settings.maxRequestsPerUser}
            max={100}
            onChange={settings.setMaxRequestsPerUser}
          />
          <NumberSetting
            label="Seconds between requests"
            description="Per viewer. 0 = no waiting time."
            value={settings.requestCooldownSeconds}
            max={3600}
            onChange={(requestCooldownSeconds) =>
              useTwitchStore.setState({ requestCooldownSeconds })
            }
          />
          {isDesktop && (
            <NumberSetting
              label="Max song length (minutes)"
              description="Also blocks live streams. 0 = no limit."
              value={settings.maxRequestMinutes}
              max={600}
              onChange={(maxRequestMinutes) => useTwitchStore.setState({ maxRequestMinutes })}
            />
          )}
          <NumberSetting
            label="Votes needed to skip"
            description="For !voteskip. Each viewer counts once per song."
            value={settings.votesToSkip}
            min={1}
            max={1000}
            onChange={(votesToSkip) => useTwitchStore.setState({ votesToSkip })}
          />
          <Select
            label="Who can ignore the request limits"
            description="They can still not request blacklisted songs."
            data={EXEMPT_OPTIONS}
            value={settings.limitsExemptRole}
            allowDeselect={false}
            onChange={(value) =>
              value && useTwitchStore.setState({ limitsExemptRole: value as Permission })
            }
          />
        </SimpleGrid>

        {isDesktop ? (
          <Switch
            label="Allow requests by song name"
            description="Searches official releases on YouTube Music, so memes and re-uploads are left out."
            checked={settings.requestsByName}
            onChange={(event) =>
              useTwitchStore.setState({ requestsByName: event.currentTarget.checked })
            }
          />
        ) : (
          <Text size="xs" c="dimmed">
            Requests by song name and a maximum song length are available in the desktop app.
          </Text>
        )}
      </Stack>
    </Card>
  );
}
