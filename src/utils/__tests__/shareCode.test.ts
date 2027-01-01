import { describe, expect, it } from 'vitest';
import { parseSharedPlaylist } from '../playlist';
import { createShareCode, isShareCode, readShareCode } from '../shareCode';

describe('share codes', () => {
  const items = [
    { videoId: 'dQw4w9WgXcQ', title: 'アイドル – 🎵', durationSeconds: 213 },
    { videoId: 'kJQP7kiw5Fk', title: 'Despacito' }
  ];

  it('bring back the playlist, even with line breaks', async () => {
    const code = await createShareCode('Mix', items);
    expect(isShareCode(` ${code}`)).toBe(true);
    const broken = ` ${code.slice(0, 20)}\n${code.slice(20)}\n`;
    expect(parseSharedPlaylist(await readShareCode(broken))).toEqual({ name: 'Mix', items });
  });

  it('report damaged and oversized codes', async () => {
    const code = await createShareCode('Mix', items);
    await expect(readShareCode(code.slice(0, -8))).rejects.toThrow('incomplete or damaged');
    await expect(readShareCode('ytpl1:%%%')).rejects.toThrow('incomplete or damaged');
    const bomb = await createShareCode('x'.repeat(11 * 1024 * 1024), items);
    await expect(readShareCode(bomb)).rejects.toThrow('incomplete or damaged');
  });
});
