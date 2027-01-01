import type { VideoItem } from '../types';

const PREFIX = 'ytpl1:';
// Codes come from other people, and a short one can unpack to a huge text.
const MAX_UNPACKED_BYTES = 10 * 1024 * 1024;

export function isShareCode(input: string): boolean {
  return input.trim().startsWith(PREFIX);
}

/** Packs a playlist into text that can be pasted in a chat, so sharing needs no server. */
export async function createShareCode(name: string, items: VideoItem[]): Promise<string> {
  const json = JSON.stringify({ kind: 'ytpl-playlist', name, items });
  const packed = new Response(json).body!.pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(packed).arrayBuffer());
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return PREFIX + btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Returns the same JSON an exported playlist file has; see parseSharedPlaylist. */
export async function readShareCode(code: string): Promise<string> {
  try {
    // Chat apps may break long lines.
    const base64 = code.replace(/\s/g, '').slice(PREFIX.length);
    const binary = atob(base64.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const reader = new Response(bytes)
      .body!.pipeThrough(new DecompressionStream('deflate-raw'))
      .getReader();

    const decoder = new TextDecoder();
    let text = '';
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      size += value.byteLength;
      if (size > MAX_UNPACKED_BYTES) {
        await reader.cancel();
        throw new Error('Share code is too large.');
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    JSON.parse(text);
    return text;
  } catch {
    throw new Error('That share code is incomplete or damaged. Ask for it again, or for a file.');
  }
}
