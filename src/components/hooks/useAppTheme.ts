import { useLocalStorage } from '@mantine/hooks';
import { APP_THEMES } from '../../theme';

// Read right away, so the app does not start in the default colors.
const STORAGE_OPTIONS = {
  defaultValue: '',
  getInitialValueInEffect: false,
  serialize: (value: string) => value
};

export function useAppTheme() {
  const [themeId, setThemeId] = useLocalStorage({
    ...STORAGE_OPTIONS,
    key: 'ytpl-theme',
    deserialize: (value) => value ?? ''
  });
  // Empty while the accent color of the theme is used.
  const [customAccent, setCustomAccent] = useLocalStorage({
    ...STORAGE_OPTIONS,
    key: 'ytpl-accent-color',
    deserialize: (value) => (value && /^#[0-9a-f]{6}$/i.test(value) ? value : '')
  });

  const appTheme = APP_THEMES.find(({ id }) => id === themeId) ?? APP_THEMES[0];
  return {
    appTheme,
    accent: customAccent || appTheme.accent,
    setThemeId,
    setCustomAccent
  };
}
