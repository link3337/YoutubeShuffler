import { Button, CloseButton, Paper, Portal, Text } from '@mantine/core';
import { useEffect } from 'react';
import { usePlaylistStore } from '../stores/playlistStore';
import './UndoToast.css';

const VISIBLE_MS = 10_000;

export function UndoToast() {
  const undo = usePlaylistStore((state) => state.undo);
  const dismissUndo = usePlaylistStore((state) => state.dismissUndo);

  useEffect(() => {
    if (!undo) {
      return;
    }
    const timer = setTimeout(dismissUndo, VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [dismissUndo, undo]);

  return (
    <Portal>
      <div role="status" className="undo-toast">
        {undo && (
          <Paper withBorder shadow="lg" radius="lg" p="sm" className="undo-toast-content">
            <Text size="sm" lineClamp={2}>
              {undo.text}
            </Text>
            <Button
              size="compact-sm"
              variant="light"
              onClick={() => {
                dismissUndo();
                undo.run();
              }}
            >
              Undo
            </Button>
            <CloseButton size="sm" aria-label="Dismiss" onClick={dismissUndo} />
          </Paper>
        )}
      </div>
    </Portal>
  );
}
