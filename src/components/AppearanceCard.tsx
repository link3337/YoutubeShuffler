import { Button, Card, ColorInput, Group, Stack, Switch } from '@mantine/core';
import { IconPalette } from '@tabler/icons-react';
import { useState } from 'react';
import { DEFAULT_ACCENT } from '../theme';
import { CardTitle } from './CardTitle';
import { useAccentColor } from './hooks/useAccentColor';

const PRESETS = [
  DEFAULT_ACCENT,
  '#1971c2',
  '#7048e8',
  '#c2255c',
  '#c92a2a',
  '#d9480f',
  '#2b8a3e',
  '#5c6b73'
];

type AppearanceCardProps = {
  isDarkMode: boolean;
  onToggleTheme: (isDark: boolean) => void;
};

export function AppearanceCard({ isDarkMode, onToggleTheme }: AppearanceCardProps) {
  const [accent, setAccent] = useAccentColor();
  // Follows the picker while dragging or typing. The app changes once a color is chosen.
  const [draft, setDraft] = useState(accent);

  return (
    <Card withBorder>
      <Stack gap="sm">
        <CardTitle icon={IconPalette}>Appearance</CardTitle>
        <Switch
          size="md"
          label={isDarkMode ? 'Dark mode' : 'Light mode'}
          checked={isDarkMode}
          onChange={(event) => onToggleTheme(event.currentTarget.checked)}
          onLabel="🌙"
          offLabel="☀️"
        />
        <Group gap="xs" align="flex-end">
          <ColorInput
            label="Accent color"
            description="Pick a preset or any color you like."
            value={draft}
            onChange={setDraft}
            onChangeEnd={setAccent}
            swatches={PRESETS}
            swatchesPerRow={PRESETS.length}
            w={260}
          />
          <Button
            variant="default"
            disabled={accent === DEFAULT_ACCENT}
            onClick={() => {
              setDraft(DEFAULT_ACCENT);
              setAccent(DEFAULT_ACCENT);
            }}
          >
            Reset color
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}
