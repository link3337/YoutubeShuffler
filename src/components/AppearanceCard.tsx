import {
  Button,
  Card,
  ColorInput,
  ColorSwatch,
  Group,
  Radio,
  SimpleGrid,
  Slider,
  Stack,
  Switch,
  Text
} from '@mantine/core';
import { IconPalette } from '@tabler/icons-react';
import { useState } from 'react';
import { APP_THEMES } from '../theme';
import { CardTitle } from './CardTitle';
import './AppearanceCard.css';
import { useAppTheme } from './hooks/useAppTheme';
import { MAX_GLOW, useBackgroundGlow, useCompactQueue } from './hooks/useDisplayOptions';

const PRESETS = [
  '#147c82',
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
  const { appTheme, accent, setThemeId, setCustomAccent } = useAppTheme();
  const [glow, setGlow] = useBackgroundGlow();
  const [compactQueue, setCompactQueue] = useCompactQueue();
  // Follows the picker while dragging or typing. The app changes once a color is chosen.
  const [draft, setDraft] = useState(accent);

  const selectTheme = (id: string) => {
    setThemeId(id);
    setCustomAccent('');
    setDraft(APP_THEMES.find((theme) => theme.id === id)?.accent ?? accent);
  };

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
        <Radio.Group
          label="Theme"
          description="Light mode only uses the accent color of a theme."
          value={appTheme.id}
          onChange={selectTheme}
        >
          <SimpleGrid cols={{ base: 2, sm: 3, lg: 6 }} spacing="xs" mt="xs">
            {APP_THEMES.map((theme) => (
              <Radio.Card
                key={theme.id}
                value={theme.id}
                aria-label={theme.name}
                className="theme-option"
                style={{ backgroundColor: theme.background }}
              >
                <ColorSwatch component="span" color={theme.accent} size={22} />
                <Text span size="sm" fw={600} c="white">
                  {theme.name}
                </Text>
              </Radio.Card>
            ))}
          </SimpleGrid>
        </Radio.Group>
        <Group gap="xs" align="flex-end">
          <ColorInput
            label="Accent color"
            description="Replaces the accent color of the theme."
            value={draft}
            onChange={setDraft}
            onChangeEnd={setCustomAccent}
            swatches={PRESETS}
            swatchesPerRow={PRESETS.length}
            w={260}
          />
          <Button
            variant="default"
            disabled={accent === appTheme.accent}
            onClick={() => {
              setDraft(appTheme.accent);
              setCustomAccent('');
            }}
          >
            Reset color
          </Button>
        </Group>
        <div>
          <Text size="sm" fw={500} mb={4}>
            Background glow
          </Text>
          <Slider
            thumbLabel="Background glow"
            value={glow}
            onChange={setGlow}
            min={0}
            max={MAX_GLOW}
            step={0.1}
            label={(value) => `${Math.round(value * 100)}%`}
            marks={[
              { value: 0, label: 'Off' },
              { value: 1, label: 'Normal' },
              { value: MAX_GLOW, label: 'Strong' }
            ]}
            maw={360}
            mx="xs"
            mb="lg"
          />
        </div>
        <Switch
          label="Compact queue"
          description="Smaller rows, so more songs fit on the screen."
          checked={compactQueue}
          onChange={(event) => setCompactQueue(event.currentTarget.checked)}
        />
      </Stack>
    </Card>
  );
}
