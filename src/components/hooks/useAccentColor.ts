import { useLocalStorage } from '@mantine/hooks';
import { DEFAULT_ACCENT } from '../../theme';

export function useAccentColor() {
  return useLocalStorage<string>({
    key: 'ytpl-accent-color',
    defaultValue: DEFAULT_ACCENT,
    // Read right away, so the app does not start in the default color.
    getInitialValueInEffect: false,
    serialize: (value) => value,
    deserialize: (value) => (value && /^#[0-9a-f]{6}$/i.test(value) ? value : DEFAULT_ACCENT)
  });
}
