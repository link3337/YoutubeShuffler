import { createTheme, darken, lighten, type MantineColorsTuple } from '@mantine/core';

/** `background` is the page color in dark mode. Light mode only uses the accent. */
export const APP_THEMES = [
  // The accent is taken from the note in the app icon.
  { id: 'teal', name: 'Teal', background: '#12191c', accent: '#147c82' },
  { id: 'midnight', name: 'Midnight', background: '#0f1424', accent: '#3b5bdb' },
  { id: 'synthwave', name: 'Synthwave', background: '#1a1026', accent: '#c2258f' },
  { id: 'forest', name: 'Forest', background: '#101a13', accent: '#2b8a3e' },
  { id: 'sunset', name: 'Sunset', background: '#1f1413', accent: '#d9480f' },
  { id: 'black', name: 'Black', background: '#000000', accent: '#1971c2' }
] as const;

export type AppTheme = (typeof APP_THEMES)[number];

/** Hand-picked versions of the shades that are otherwise calculated below. */
const TEAL_ACCENT_SHADES: MantineColorsTuple = [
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
const TEAL_SURFACES: MantineColorsTuple = [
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
];

/** Mantine fills buttons with shade 6 in light mode and shade 8 in dark mode. */
function toAccentShades(accent: string): MantineColorsTuple {
  if (accent === APP_THEMES[0].accent) {
    return TEAL_ACCENT_SHADES;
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

/** Dark mode uses 0 to 3 for text, 4 and 5 for borders, 6 for cards and 7 for the page. */
function toSurfaces({ id, background }: AppTheme): MantineColorsTuple {
  if (id === 'teal') {
    return TEAL_SURFACES;
  }
  return [
    lighten(background, 0.8),
    lighten(background, 0.72),
    lighten(background, 0.55),
    lighten(background, 0.4),
    lighten(background, 0.19),
    lighten(background, 0.13),
    lighten(background, 0.06),
    background,
    darken(background, 0.25),
    darken(background, 0.45)
  ];
}

export const createMantineTheme = (appTheme: AppTheme, accent: string) =>
  createTheme({
    primaryColor: 'brand',
    // Keeps button labels readable on bright accent colors.
    autoContrast: true,
    colors: { brand: toAccentShades(accent), dark: toSurfaces(appTheme) },
    components: {
      Card: { defaultProps: { radius: 'lg', shadow: 'sm' } }
    }
  });
