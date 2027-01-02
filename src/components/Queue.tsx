import {
  Badge,
  Box,
  Button,
  Card,
  Checkbox,
  Group,
  Modal,
  ScrollArea,
  Text,
  TextInput
} from '@mantine/core';
import { IconArrowsShuffle, IconFileExport, IconPlaylist, IconVolume } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { MessageState, VideoItem } from '../types';
import { formatDuration, formatDurationClock } from '../utils/playlist';
import { isRequestItem, parseRequestTitle } from '../utils/queue';
import copyTextToClipboard from '../utils/util';
import { CardTitle } from './CardTitle';
import { RequesterBadge } from './RequesterBadge';
import { useCompactQueue } from './hooks/useDisplayOptions';
import './Queue.css';
import QueueContextMenu from './QueueContextMenu';

type QueueProps = {
  queue: VideoItem[];
  currentIndex: number;
  onPlayIndex: (index: number) => void;
  onRemoveIndex: (index: number) => void;
  onMoveIndex: (from: number, to: number) => void;
  onPlayIndexNext: (index: number) => void;
  onRemoveAllRequests: () => void;
  onReshuffle: () => void;
  onExportQueue: () => Promise<MessageState | null>;
  savedPlaylistName?: string | null;
  savedPlaylistVideoIds?: ReadonlySet<string>;
  onRemoveFromSavedPlaylist?: (index: number) => void;
  twitchConnected: boolean;
  isDarkMode?: boolean;
};

export function Queue({
  queue,
  currentIndex,
  onPlayIndex,
  onRemoveIndex,
  onMoveIndex,
  onPlayIndexNext,
  onRemoveAllRequests,
  onReshuffle,
  onExportQueue,
  savedPlaylistName,
  savedPlaylistVideoIds,
  onRemoveFromSavedPlaylist,
  twitchConnected,
  isDarkMode
}: QueueProps) {
  const [compact] = useCompactQueue();
  const [pendingPlaylistRemoval, setPendingPlaylistRemoval] = useState<number | null>(null);
  const [exportResult, setExportResult] = useState<MessageState | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [useRegexSearch, setUseRegexSearch] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    visible: boolean;
    x: number;
    y: number;
    index: number | null;
    message?: string;
  }>({ visible: false, x: 0, y: 0, index: null });

  // Set on the row itself: re-rendering a long queue on every drag event would be slow.
  const draggedIndexRef = useRef<number | null>(null);
  const markDropPosition = (event: DragEvent<HTMLElement>): 'before' | 'after' => {
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < top + height / 2 ? 'before' : 'after';
    event.currentTarget.dataset.drop = position;
    return position;
  };

  const filteredQueue = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const indexedQueue = queue.map((item, index) => ({ item, index }));
    if (!query) return indexedQueue;

    let titleRegex: RegExp | null = null;
    if (useRegexSearch) {
      try {
        titleRegex = new RegExp(searchQuery.trim(), 'i');
      } catch {
        titleRegex = null;
      }
    }

    return indexedQueue.filter(({ item }) => {
      const rawTitle = item.title || '';
      const title = rawTitle.toLowerCase();
      const videoId = (item.videoId || '').toLowerCase();

      if (titleRegex) {
        return titleRegex.test(rawTitle);
      }

      return title.includes(query) || videoId.includes(query);
    });
  }, [queue, searchQuery, useRegexSearch]);

  const requestCount = useMemo(
    () => queue.reduce((count, item) => (isRequestItem(item) ? count + 1 : count), 0),
    [queue]
  );

  const totalDuration = useMemo(
    () =>
      queue.reduce(
        (total, item) =>
          typeof item.durationSeconds === 'number' && Number.isFinite(item.durationSeconds)
            ? total + item.durationSeconds
            : total,
        0
      ),
    [queue]
  );
  const hasCompleteDuration = useMemo(
    () =>
      queue.length > 0 &&
      queue.every(
        (item) => typeof item.durationSeconds === 'number' && Number.isFinite(item.durationSeconds)
      ),
    [queue]
  );

  // Not on every index change: reordering the queue should not scroll it.
  const currentVideoId = queue[currentIndex]?.videoId;
  useEffect(() => {
    if (currentIndex == null || currentIndex < 0) return;
    const selector = `[data-queue-index=\"${currentIndex}\"]`;
    const el = document.querySelector(selector) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  }, [currentVideoId]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (!contextMenu.visible) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest && target.closest('.queue-context-menu')) return;
      setContextMenu({ visible: false, x: 0, y: 0, index: null });
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && contextMenu.visible) {
        setContextMenu({ visible: false, x: 0, y: 0, index: null });
      }
    };

    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [contextMenu.visible]);

  return (
    <Box className="queue-column">
      <Card withBorder p={0} className="queue-card" data-compact={compact || undefined}>
        <Box p="md" pb="xs">
          <Group justify="space-between" align="center" mb="xs">
            <Group gap="xs" wrap="wrap">
              <CardTitle icon={IconPlaylist}>Queue</CardTitle>
              <Badge variant="light">{queue.length}</Badge>
              {hasCompleteDuration && (
                <Text c="dimmed" size="sm">
                  Total length: {formatDuration(totalDuration)}
                </Text>
              )}
              {twitchConnected && (
                <>
                  <Badge variant="outline" color="orange">
                    Requests: {requestCount}
                  </Badge>
                  <Button
                    size="compact-xs"
                    variant="light"
                    color="orange"
                    disabled={requestCount === 0}
                    onClick={onRemoveAllRequests}
                  >
                    Remove Requests
                  </Button>
                </>
              )}
            </Group>
            <Group gap="xs">
              <Button
                size="compact-sm"
                leftSection={<IconArrowsShuffle size={14} />}
                disabled={!queue.length}
                onClick={onReshuffle}
              >
                Reshuffle
              </Button>
              <Button
                size="compact-sm"
                variant="default"
                leftSection={<IconFileExport size={14} />}
                disabled={!queue.length}
                onClick={async () => setExportResult(await onExportQueue())}
                aria-label="Export queue JSON"
                title="Export queue JSON"
              >
                Export
              </Button>
            </Group>
          </Group>
          {exportResult && (
            <Text
              size="sm"
              fw={600}
              mb="xs"
              c={exportResult.ok ? 'green' : 'red'}
              style={{ overflowWrap: 'anywhere' }}
            >
              {exportResult.text}
            </Text>
          )}
          <Group gap="sm" wrap="nowrap">
            <TextInput
              placeholder="Search queue by title or video ID"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.currentTarget.value)}
              flex={1}
            />
            <Checkbox
              label="Regex"
              size="xs"
              checked={useRegexSearch}
              onChange={(event) => setUseRegexSearch(event.currentTarget.checked)}
            />
          </Group>
        </Box>
        <ScrollArea className="queue-scroll">
          {filteredQueue.length ? (
            filteredQueue.map(({ item, index }) => (
              <Box
                key={`${item.videoId}-${index}`}
                data-queue-index={index}
                className={`queue-item ${index === currentIndex ? 'now' : ''}`}
                title={item.videoId}
                onClick={() => onPlayIndex(index)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({ visible: true, x: e.clientX, y: e.clientY, index });
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onPlayIndex(index);
                  }
                }}
                draggable
                onDragStart={(event) => {
                  draggedIndexRef.current = index;
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', item.title || item.videoId || '');
                }}
                onDragOver={(event) => {
                  if (draggedIndexRef.current !== null) {
                    event.preventDefault();
                    markDropPosition(event);
                  }
                }}
                onDragLeave={(event) => {
                  delete event.currentTarget.dataset.drop;
                }}
                onDrop={(event) => {
                  const from = draggedIndexRef.current;
                  if (from === null) {
                    return;
                  }
                  event.preventDefault();
                  const slot = markDropPosition(event) === 'before' ? index : index + 1;
                  delete event.currentTarget.dataset.drop;
                  onMoveIndex(from, slot > from ? slot - 1 : slot);
                }}
                onDragEnd={() => {
                  draggedIndexRef.current = null;
                }}
                role="button"
                tabIndex={0}
              >
                <Box className="queue-item-row">
                  <Text span className="queue-item-text">
                    <span className="queue-item-number">{index + 1}.</span>{' '}
                    {parseRequestTitle(item).title}{' '}
                    <RequesterBadge name={parseRequestTitle(item).requestedBy} />
                  </Text>
                  {index === currentIndex && (
                    <IconVolume size={18} className="queue-item-current" aria-hidden />
                  )}
                  {typeof item.durationSeconds === 'number' &&
                    Number.isFinite(item.durationSeconds) && (
                      <Text span size="sm" c="dimmed" className="queue-item-duration">
                        {formatDurationClock(item.durationSeconds)}
                      </Text>
                    )}
                  {isRequestItem(item) && (
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      color="red"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        onRemoveIndex(index);
                      }}
                    >
                      Remove
                    </Button>
                  )}
                </Box>
              </Box>
            ))
          ) : (
            <Text c="dimmed" size="sm" p="md">
              {queue.length
                ? 'No matching queue items.'
                : 'The queue is empty. Import a playlist or load a saved one to start.'}
            </Text>
          )}
        </ScrollArea>
        {contextMenu.visible && contextMenu.index != null && (
          <QueueContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            isDarkMode={!!isDarkMode}
            onCopyLink={async () => {
              const idx = contextMenu.index as number;
              const item = queue[idx];
              if (!item || !item.videoId) return;
              const url = `https://youtu.be/${item.videoId}`;
              const ok = await copyTextToClipboard(url);
              setContextMenu({
                visible: false,
                x: 0,
                y: 0,
                index: null,
                message: ok ? 'Copied' : 'Failed'
              });
            }}
            onPlayNext={() => {
              const idx = contextMenu.index;
              setContextMenu({ visible: false, x: 0, y: 0, index: null });
              if (idx != null) onPlayIndexNext(idx);
            }}
            onRemove={() => {
              const idx = contextMenu.index;
              if (idx == null || idx < 0) return;
              setContextMenu({ visible: false, x: 0, y: 0, index: null });
              onRemoveIndex(idx);
            }}
            onRemoveFromPlaylist={
              onRemoveFromSavedPlaylist &&
              savedPlaylistVideoIds?.has(queue[contextMenu.index]?.videoId ?? '')
                ? () => {
                    const idx = contextMenu.index;
                    setContextMenu({ visible: false, x: 0, y: 0, index: null });
                    if (idx != null && idx >= 0) setPendingPlaylistRemoval(idx);
                  }
                : undefined
            }
          />
        )}
        <Modal
          opened={pendingPlaylistRemoval != null}
          onClose={() => setPendingPlaylistRemoval(null)}
          title="Remove from saved playlist?"
          centered
        >
          <Text size="sm" mb="md">
            Remove &quot;
            {pendingPlaylistRemoval != null
              ? parseRequestTitle(queue[pendingPlaylistRemoval] ?? {}).title
              : ''}
            &quot; from {savedPlaylistName ? `"${savedPlaylistName}"` : 'the saved playlist'}? The
            current queue is not changed.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setPendingPlaylistRemoval(null)}>
              Cancel
            </Button>
            <Button
              color="red"
              onClick={() => {
                const idx = pendingPlaylistRemoval;
                setPendingPlaylistRemoval(null);
                if (idx != null) onRemoveFromSavedPlaylist?.(idx);
              }}
            >
              Remove
            </Button>
          </Group>
        </Modal>
      </Card>
    </Box>
  );
}

export default Queue;
