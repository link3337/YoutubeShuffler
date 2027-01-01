import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const host = process.env.TAURI_DEV_HOST;
const isTauriBuild = Boolean(process.env.TAURI_ENV_PLATFORM);

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // Desktop assets ship with the executable, so a service worker could only
      // serve outdated ones. src-tauri/src/lib.rs removes those left by older builds.
      disable: isTauriBuild,
      includeAssets: ['icon.ico', 'app-icon.png'],
      manifest: {
        name: 'Youtube Playlist Shuffler',
        short_name: 'Youtube Shuffler',
        description: 'Shuffle YouTube playlists and manage queue playback.',
        theme_color: '#1a1b1e',
        background_color: '#1a1b1e',
        display: 'standalone',
        start_url: '/home',
        scope: '/',
        icons: [
          {
            src: 'app-icon.png',
            sizes: 'any',
            type: 'image/png'
          },
          {
            src: 'icon.ico',
            sizes: '64x64 32x32 24x24 16x16',
            type: 'image/x-icon'
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,json,txt}']
      }
    })
  ],
  build: {
    // React and Mantine are most of the bundle and are needed on first render,
    // so splitting would not help. Still warn if the bundle grows well past that.
    chunkSizeWarningLimit: 800
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx']
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
        protocol: 'ws',
        host,
        port: 1421
      }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ['**/src-tauri/**']
    }
  }
}));
