import { CodeHighlight } from '@mantine/code-highlight';
import { Anchor, Button, Card, Code, Group, Stack, Text, TextInput } from '@mantine/core';
import { IconDownload } from '@tabler/icons-react';
import { useState, type FormEvent } from 'react';
import { EXTERNAL_LINKS } from '../constants/links';
import type { MessageState } from '../types';
import { CardTitle } from './CardTitle';

type ImportCardProps = {
  hasQueue: boolean;
  onImportYtdlp: () => void;
  onImportHtml: () => void;
  onImportUrl?: (input: string) => Promise<boolean>;
  onReshuffle: () => void;
  onExportQueue: () => Promise<MessageState | null>;
  onOpenManualInput: () => void;
  onToggleLoopCurrentSong: () => void;
};

export function ImportCard({
  hasQueue,
  onImportYtdlp,
  onImportHtml,
  onImportUrl,
  onReshuffle,
  onExportQueue,
  onOpenManualInput
}: ImportCardProps) {
  const [url, setUrl] = useState('');
  const [isImportingUrl, setIsImportingUrl] = useState(false);
  const [exportResult, setExportResult] = useState<MessageState | null>(null);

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
        </Group>

        <Group gap="xs" wrap="wrap">
          <Button onClick={onReshuffle} disabled={!hasQueue}>
            Reshuffle
          </Button>
          <Button
            variant="default"
            onClick={async () => setExportResult(await onExportQueue())}
            disabled={!hasQueue}
          >
            Export queue JSON
          </Button>
          <Button variant="default" onClick={onOpenManualInput}>
            Open Manual Input
          </Button>
        </Group>
        {exportResult && (
          <Text
            size="sm"
            fw={600}
            c={exportResult.ok ? 'green' : 'red'}
            style={{ overflowWrap: 'anywhere' }}
          >
            {exportResult.text}
          </Text>
        )}

        <Text size="xs" c="dimmed">
          <b>Recommended: Faster export without metadata:</b> generate playlist.json via{' '}
          <Anchor href={EXTERNAL_LINKS.ytDlpRepo} target="_blank" rel="noreferrer">
            yt-dlp
          </Anchor>
        </Text>
        <CodeHighlight
          language="bash"
          code={'yt-dlp.exe --flat-playlist -J "PLAYLIST_URL" > playlist.json'}
          styles={{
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
            }
          }}
        />
        <Text size="xs" c="dimmed">
          <b>For playlist including metadata (duration, etc.):</b>
        </Text>
        <CodeHighlight
          language="bash"
          code={
            'yt-dlp.exe --skip-download --dump-single-json --no-warnings "PLAYLIST_URL" > playlist.json'
          }
          styles={{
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
            }
          }}
        />
      </Stack>
    </Card>
  );
}
