import { Badge, VisuallyHidden } from '@mantine/core';

/** Shows who requested a song, or nothing for songs that are not requests. */
export function RequesterBadge({ name }: { name: string }) {
  if (!name) {
    return null;
  }
  return (
    <Badge component="span" color="orange" variant="light" tt="none" title={`Requested by ${name}`}>
      <VisuallyHidden>Requested by </VisuallyHidden>
      {name}
    </Badge>
  );
}
