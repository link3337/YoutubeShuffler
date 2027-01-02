import { CodeHighlight } from '@mantine/code-highlight';
import {
  Accordion,
  Anchor,
  Button,
  Card,
  Code,
  Group,
  Stack,
  Text,
  TextInput
} from '@mantine/core';
import { IconDownload } from '@tabler/icons-react';
import { useState, type FormEvent } from 'react';
import { EXTERNAL_LINKS } from '../constants/links';
import { CardTitle } from './CardTitle';

const COMMAND_STYLES = {
  codeHighlight: { overflow: 'visible' },
  pre: {
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    borderRadius: 'var(--mantine-radius-sm)',
    overflow: 'hidden'
  },
  controls: {
    top: 'calc(-1 * var(--mantine-spacing-lg))',
    borderRadius: 'var(--mantine-radius-sm)',
    right: 0
  },
  // The default color is almost invisible in light mode.
  control: { color: 'var(--mantine-color-dimmed)' }
} as const;

type ImportCardProps = {
  onImportYtdlp: () => void;
  onImportHtml: () => void;
  onImportUrl?: (input: string) => Promise<boolean>;
  onOpenManualInput: () => void;
};

export function ImportCard({
  onImportYtdlp,
  onImportHtml,
  onImportUrl,
  onOpenManualInput
}: ImportCardProps) {
  const [url, setUrl] = useState('');
  const [isImportingUrl, setIsImportingUrl] = useState(false);

  const handleUrlSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!onImportUrl || isImportingUrl) {
      return;
    }

    setIsImportingUrl(true);
    if (await onImportUrl(url)) {
      setUrl('');
    }
    setIsImportingUrl(false);
  };

  return (
    <Card withBorder>
      <Stack gap="sm">
        <CardTitle icon={IconDownload}>Import</CardTitle>

        {onImportUrl && (
          <form onSubmit={handleUrlSubmit}>
            <Group gap="xs" align="flex-end" wrap="nowrap">
              <TextInput
                label="YouTube playlist URL"
                placeholder="https://www.youtube.com/playlist?list=..."
                value={url}
                onChange={(event) => setUrl(event.currentTarget.value)}
                disabled={isImportingUrl}
                flex={1}
              />
              <Button type="submit" loading={isImportingUrl} disabled={!url.trim()}>
                Import
              </Button>
            </Group>
          </form>
        )}

        <Group gap="xs" wrap="wrap">
          <Button variant="light" onClick={onImportYtdlp}>
            Import playlist&nbsp;<Code>.json</Code>
          </Button>
          <Button variant="light" onClick={onImportHtml}>
            Import playlist page source&nbsp;<Code>.html</Code>
          </Button>
          <Button variant="default" onClick={onOpenManualInput}>
            Open Manual Input
          </Button>
        </Group>

        {/* The website cannot import by URL, so the commands are needed there. */}
        <Accordion variant="separated" defaultValue={onImportUrl ? null : 'yt-dlp'}>
          <Accordion.Item value="yt-dlp">
            <Accordion.Control>Export a playlist with yt-dlp</Accordion.Control>
            <Accordion.Panel>
              <Stack gap="sm">
                <Text size="xs" c="dimmed">
                  <b>Recommended: Faster export without metadata:</b> generate playlist.json via{' '}
                  <Anchor href={EXTERNAL_LINKS.ytDlpRepo} target="_blank" rel="noreferrer">
                    yt-dlp
                  </Anchor>
                </Text>
                <CodeHighlight
                  language="bash"
                  code={'yt-dlp.exe --flat-playlist -J "PLAYLIST_URL" > playlist.json'}
                  styles={COMMAND_STYLES}
                />
                <Text size="xs" c="dimmed">
                  <b>For playlist including metadata (duration, etc.):</b>
                </Text>
                <CodeHighlight
                  language="bash"
                  code={
                    'yt-dlp.exe --skip-download --dump-single-json --no-warnings "PLAYLIST_URL" > playlist.json'
                  }
                  styles={COMMAND_STYLES}
                />
              </Stack>
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion>
      </Stack>
    </Card>
  );
}
