import { Badge, Button, Card, Group, Modal, Stack, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import type { ImportedPlaylistSummary, MessageState } from '../types';

type ImportedPlaylistsCardProps = {
  playlists: ImportedPlaylistSummary[];
  onLoadPlaylist: (id: string) => void;
  onDeletePlaylist: (id: string) => void;
  onExportPlaylist: (id: string) => Promise<MessageState | null>;
  onRenamePlaylist: (id: string, nextName: string) => void;
  onAddSong: (id: string, input: string) => Promise<{ ok: boolean; text: string }>;
  onSaveQueue: () => void;
  hasQueue: boolean;
};

function formatImportedAt(value: string): string {
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) {
    return value;
  }

  return new Date(timestamp).toLocaleString();
}

export function ImportedPlaylistsCard({
  playlists,
  onLoadPlaylist,
  onDeletePlaylist,
  onExportPlaylist,
  onRenamePlaylist,
  onAddSong,
  onSaveQueue,
  hasQueue
}: ImportedPlaylistsCardProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [addingId, setAddingId] = useState<string | null>(null);
  const [songInput, setSongInput] = useState('');
  const [pendingDelete, setPendingDelete] = useState<ImportedPlaylistSummary | null>(null);
  const [actionResult, setActionResult] = useState<{
    id: string;
    ok: boolean;
    text: string;
  } | null>(null);

  const submitSong = async () => {
    if (!addingId || !songInput.trim()) {
      return;
    }
    const id = addingId;
    const result = await onAddSong(id, songInput);
    setActionResult({ id, ...result });
    if (result.ok) {
      setAddingId(null);
      setSongInput('');
    }
  };

  const exportPlaylist = async (id: string) => {
    const result = await onExportPlaylist(id);
    setActionResult(result && { id, ...result });
  };

  const beginEditing = (playlist: ImportedPlaylistSummary) => {
    setEditingId(playlist.id);
    setDraftName(playlist.name);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setDraftName('');
  };

  const saveEditing = () => {
    if (!editingId) {
      return;
    }

    const trimmedName = draftName.trim();
    if (!trimmedName) {
      return;
    }

    onRenamePlaylist(editingId, trimmedName);
    cancelEditing();
  };

  return (
    <Card withBorder radius="md">
      <Stack gap="sm">
        <Group justify="space-between" align="center">
          <Text size="xs" c="dimmed" fw={500}>
            Quick Load Imported Playlists
          </Text>
          <Badge variant="light">{playlists.length}</Badge>
        </Group>
        <Button size="compact-sm" variant="light" disabled={!hasQueue} onClick={onSaveQueue}>
          Save current queue as playlist
        </Button>

        {!playlists.length ? (
          <Text size="sm" c="dimmed">
            No imported playlists saved yet. Import a playlist to save it here.
          </Text>
        ) : (
          <Stack gap="xs">
            {playlists.map((playlist) => (
              <Card key={playlist.id} withBorder radius="sm" p="sm">
                <Stack gap={6}>
                  <Group justify="space-between" align="center" gap="xs" wrap="wrap">
                    {editingId === playlist.id ? (
                      <TextInput
                        value={draftName}
                        onChange={(event) => setDraftName(event.currentTarget.value)}
                        size="xs"
                        placeholder="Playlist name"
                        style={{ flex: 1, minWidth: 180 }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            saveEditing();
                          }
                          if (event.key === 'Escape') {
                            event.preventDefault();
                            cancelEditing();
                          }
                        }}
                      />
                    ) : (
                      <Text fw={600} size="sm">
                        {playlist.name}
                      </Text>
                    )}
                    <Badge variant="outline">{playlist.source}</Badge>
                  </Group>

                  <Text size="xs" c="dimmed">
                    {playlist.itemCount} items • imported {formatImportedAt(playlist.importedAt)}
                  </Text>

                  <Group gap="xs" wrap="wrap">
                    <Button size="compact-sm" onClick={() => onLoadPlaylist(playlist.id)}>
                      Load + Shuffle
                    </Button>
                    {editingId === playlist.id ? (
                      <>
                        <Button size="compact-sm" variant="light" onClick={saveEditing}>
                          Save Name
                        </Button>
                        <Button size="compact-sm" variant="default" onClick={cancelEditing}>
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="compact-sm"
                        variant="light"
                        onClick={() => beginEditing(playlist)}
                      >
                        Edit Name
                      </Button>
                    )}
                    <Button
                      size="compact-sm"
                      variant="light"
                      onClick={() => {
                        setAddingId(addingId === playlist.id ? null : playlist.id);
                        setSongInput('');
                        setActionResult(null);
                      }}
                    >
                      Add song
                    </Button>
                    <Button
                      size="compact-sm"
                      variant="light"
                      onClick={() => void exportPlaylist(playlist.id)}
                    >
                      Export
                    </Button>
                    <Button
                      size="compact-sm"
                      variant="default"
                      color="red"
                      onClick={() => setPendingDelete(playlist)}
                    >
                      Remove
                    </Button>
                  </Group>
                  {addingId === playlist.id && (
                    <Group gap="xs" wrap="nowrap">
                      <TextInput
                        value={songInput}
                        onChange={(event) => setSongInput(event.currentTarget.value)}
                        size="xs"
                        placeholder="YouTube URL or video ID"
                        style={{ flex: 1 }}
                        autoFocus
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            void submitSong();
                          }
                          if (event.key === 'Escape') {
                            setAddingId(null);
                          }
                        }}
                      />
                      <Button size="compact-sm" onClick={() => void submitSong()}>
                        Add
                      </Button>
                    </Group>
                  )}
                  {actionResult?.id === playlist.id && (
                    <Text
                      size="sm"
                      fw={600}
                      c={actionResult.ok ? 'green' : 'red'}
                      style={{ overflowWrap: 'anywhere' }}
                    >
                      {actionResult.text}
                    </Text>
                  )}
                </Stack>
              </Card>
            ))}
          </Stack>
        )}
      </Stack>

      <Modal
        opened={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title="Remove saved playlist?"
        size="sm"
        centered
      >
        <Stack gap="md">
          <Text size="sm">
            "{pendingDelete?.name}" ({pendingDelete?.itemCount} items) will be permanently removed.
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={() => setPendingDelete(null)}>
              Cancel
            </Button>
            <Button
              color="red"
              onClick={() => {
                if (pendingDelete) {
                  onDeletePlaylist(pendingDelete.id);
                }
                setPendingDelete(null);
              }}
            >
              Remove
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Card>
  );
}
