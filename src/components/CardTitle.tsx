import { Group, Title } from '@mantine/core';
import type { Icon } from '@tabler/icons-react';

export function CardTitle({ icon: TitleIcon, children }: { icon: Icon; children: string }) {
  return (
    <Group gap={8} wrap="nowrap">
      <TitleIcon size={20} color="var(--mantine-primary-color-light-color)" aria-hidden />
      <Title order={2} size="h4">
        {children}
      </Title>
    </Group>
  );
}
