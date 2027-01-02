import { Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { AppearanceCard } from '../AppearanceCard';
import { FaqModal } from '../FaqModal';
import { NowPlayingOutputCard } from '../NowPlayingOutputCard';
import { OverlayCard } from '../OverlayCard';
import type { PlaylistShufflerOutletContext } from '../PlaylistShufflerApp';
import { TwitchCommandsCard } from '../TwitchCommandsCard';
import { TwitchRequestCard } from '../TwitchRequestCard';
import SettingsHeader from '../layout/SettingsHeader';

export default function SettingsRoute() {
  const [faqOpened, setFaqOpened] = useState(false);

  const {
    isDarkMode,
    onToggleTheme,
    connectTwitchChat,
    disconnectTwitchChat,
    overlayPath,
    overlayPreview,
    gifPreviewUrl,
    chooseOverlayGif,
    songTempo,
    setSongTempo,
    overlayOptions,
    setOverlayOptions,
    nowPlayingFolder,
    nowPlayingFilePath,
    isWebNowPlayingMode,
    nowPlayingTemplate,
    needsWebNowPlayingReauth,
    handleNowPlayingTemplateChange,
    handleResetNowPlayingTemplate,
    handleChooseNowPlayingFolder,
    handleClearNowPlayingFolder,
    handleReauthorizeWebNowPlayingFile
  } = useOutletContext<PlaylistShufflerOutletContext>();

  return (
    <>
      <SettingsHeader onOpenFaq={() => setFaqOpened(true)} />
      <Stack gap="md">
        <AppearanceCard isDarkMode={isDarkMode} onToggleTheme={onToggleTheme} />

        <TwitchRequestCard onConnect={connectTwitchChat} onDisconnect={disconnectTwitchChat} />

        <TwitchCommandsCard />

        <NowPlayingOutputCard
          nowPlayingFolder={nowPlayingFolder}
          nowPlayingFilePath={nowPlayingFilePath}
          isWebNowPlayingMode={isWebNowPlayingMode}
          nowPlayingTemplate={nowPlayingTemplate}
          needsWebNowPlayingReauth={needsWebNowPlayingReauth}
          onNowPlayingTemplateChange={handleNowPlayingTemplateChange}
          onResetNowPlayingTemplate={handleResetNowPlayingTemplate}
          onChooseNowPlayingFolder={handleChooseNowPlayingFolder}
          onClearNowPlayingFolder={handleClearNowPlayingFolder}
          onReauthorizeWebNowPlayingFile={handleReauthorizeWebNowPlayingFile}
        />

        {!isWebNowPlayingMode && (
          <OverlayCard
            overlayPath={overlayPath}
            preview={overlayPreview}
            gifPreviewUrl={gifPreviewUrl}
            onChooseGif={chooseOverlayGif}
            songTempo={songTempo}
            onSongTempoChange={setSongTempo}
            options={overlayOptions}
            onOptionsChange={setOverlayOptions}
          />
        )}

        {isWebNowPlayingMode && (
          <Text size="xs" c="dimmed">
            Browser media keys are best-effort. Play/pause usually works, but next/previous may be
            limited by Chrome/OS media focus or another active media app/tab.
          </Text>
        )}
      </Stack>
      <FaqModal opened={faqOpened} onClose={() => setFaqOpened(false)} />
    </>
  );
}
