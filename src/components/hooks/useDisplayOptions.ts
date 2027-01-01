import { useLocalStorage } from '@mantine/hooks';

/** 0 is off and 1 is the normal strength. */
export const MAX_GLOW = 2;

export function useBackgroundGlow() {
  return useLocalStorage<number>({
    key: 'ytpl-background-glow',
    defaultValue: 1,
    getInitialValueInEffect: false,
    serialize: String,
    deserialize: (value) => {
      const glow = value ? Number(value) : NaN;
      return glow >= 0 && glow <= MAX_GLOW ? glow : 1;
    }
  });
}

export function useCompactQueue() {
  return useLocalStorage<boolean>({
    key: 'ytpl-compact-queue',
    defaultValue: false,
    getInitialValueInEffect: false,
    serialize: String,
    deserialize: (value) => value === 'true'
  });
}
