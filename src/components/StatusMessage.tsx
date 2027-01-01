import { Paper, Text } from '@mantine/core';
import type { MessageState } from '../types';

type StatusMessageProps = {
  status: string;
  message: MessageState | null;
};

export function StatusMessage({ status, message }: StatusMessageProps) {
  if (!status && !message?.text) {
    return null;
  }

  return (
    <Paper withBorder radius="lg" px="md" py="sm" mt="md">
      {status && (
        <Text c="dimmed" size="sm">
          {status}
        </Text>
      )}
      {message?.text && (
        <Text c={message.ok ? 'green' : 'red'} size="sm" style={{ whiteSpace: 'pre-wrap' }}>
          {message.text}
        </Text>
      )}
    </Paper>
  );
}
