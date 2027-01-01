import '@mantine/code-highlight/styles.css';
import { MantineProvider, localStorageColorSchemeManager } from '@mantine/core';
import '@mantine/core/styles.css';
import React, { useLayoutEffect, useMemo } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { useAppTheme } from './components/hooks/useAppTheme';
import { useBackgroundGlow } from './components/hooks/useDisplayOptions';
import { initializeTwitchToken } from './stores/twitchStore';
import { createMantineTheme } from './theme';

const colorSchemeManager = localStorageColorSchemeManager({
  key: 'ytpl-color-scheme'
});

registerSW({
  immediate: true
});

void initializeTwitchToken();

/** A component of its own, so moving the slider does not render the whole app again. */
function BackgroundGlow() {
  const [glow] = useBackgroundGlow();
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--app-glow', String(glow));
  }, [glow]);
  return null;
}

function Root() {
  const { appTheme, accent } = useAppTheme();
  const theme = useMemo(() => createMantineTheme(appTheme, accent), [appTheme, accent]);

  return (
    <MantineProvider
      theme={theme}
      colorSchemeManager={colorSchemeManager}
      defaultColorScheme="dark"
    >
      <BackgroundGlow />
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
