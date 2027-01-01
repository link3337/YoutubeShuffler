import {
  createTheme,
  darken,
  lighten,
  mergeThemeOverrides,
  type MantineColorsTuple
} from '@mantine/core';

/** Taken from the note in the app icon. */
export const DEFAULT_ACCENT = '#147c82';

const DEFAULT_SHADES: MantineColorsTuple = [
  '#e6f8f8',
  '#cdeeee',
  '#a0dddf',
  '#6fcbce',
  '#49b9be',
  '#2fa9af',
  '#147c82',
  '#116d73',
  '#0f6469',
  '#0b4b4f'
];

/** Mantine fills buttons with shade 6 in light mode and shade 8 in dark mode. */
function toShades(accent: string): MantineColorsTuple {
  if (accent === DEFAULT_ACCENT) {
    return DEFAULT_SHADES;
  }
  return [
    lighten(accent, 0.9),
    lighten(accent, 0.8),
    lighten(accent, 0.62),
    lighten(accent, 0.42),
    lighten(accent, 0.25),
    lighten(accent, 0.12),
    accent,
    darken(accent, 0.1),
    darken(accent, 0.2),
    darken(accent, 0.35)
  ];
}

const baseTheme = createTheme({
  primaryColor: 'brand',
  // Keeps button labels readable on bright accent colors.
  autoContrast: true,
  colors: {
    // Mantine's dark surfaces with a slight teal tint.
    dark: [
      '#c9d3d6',
      '#b4c0c4',
      '#8a989d',
      '#66757b',
      '#354248',
      '#2a363b',
      '#1b2529',
      '#12191c',
      '#0d1315',
      '#090d0f'
    ]
  },
  components: {
    Card: { defaultProps: { radius: 'lg', shadow: 'sm' } }
  }
});

export const createAppTheme = (accent: string) =>
  mergeThemeOverrides(baseTheme, { colors: { brand: toShades(accent) } });
