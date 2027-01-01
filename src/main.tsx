import '@mantine/code-highlight/styles.css';
import { MantineProvider, localStorageColorSchemeManager } from '@mantine/core';
import '@mantine/core/styles.css';
import React, { useMemo } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { useAccentColor } from './components/hooks/useAccentColor';
import { initializeTwitchToken } from './stores/twitchStore';
import { createAppTheme } from './theme';

const colorSchemeManager = localStorageColorSchemeManager({
  key: 'ytpl-color-scheme'
});

registerSW({
  immediate: true
});

void initializeTwitchToken();

function Root() {
  const [accent] = useAccentColor();
  const theme = useMemo(() => createAppTheme(accent), [accent]);

  return (
    <MantineProvider
      theme={theme}
      colorSchemeManager={colorSchemeManager}
      defaultColorScheme="dark"
    >
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </MantineProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
