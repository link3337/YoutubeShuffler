import { sanitizeTitleForTextFile } from './playlist';

const channelNames = new Map<string, string>();

/**
 * Returns the artist to show next to a title, or '' when the title already names one. YouTube
 * calls the channels it creates for album tracks "<artist> - Topic".
 */
export function pickArtist(title: string, channelName: string): string {
  const artist = channelName.replace(/ - Topic$/, '').trim();
  const isAlbumTrack = artist !== channelName.trim();
  const namesArtist =
    title.toLowerCase().includes(artist.toLowerCase()) ||
    // "Artist - Song" on another channel, such as a label's.
    (!isAlbumTrack && / [-–—] /.test(title));
  return namesArtist ? '' : artist;
}

/** Returns '' when YouTube does not answer; the artist is only an extra. */
export async function fetchChannelName(videoId: string): Promise<string> {
  const known = channelNames.get(videoId);
  if (known !== undefined) {
    return known;
  }

  try {
    const watchUrl = encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`);
    const response = await fetch(`https://www.youtube.com/oembed?url=${watchUrl}&format=json`, {
      signal: AbortSignal.timeout(3000)
    });
    if (!response.ok) {
      return '';
    }
    const { author_name: name } = (await response.json()) as { author_name?: string };
    const channelName = sanitizeTitleForTextFile(name ?? '');
    channelNames.set(videoId, channelName);
    return channelName;
  } catch {
    return '';
  }
}
