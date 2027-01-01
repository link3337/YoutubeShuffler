import { useCallback, useRef } from 'react';
import { usePlaylistStore } from '../../stores/playlistStore';
import { getPermission, useTwitchStore } from '../../stores/twitchStore';
import {
  SkipVotes,
  checkPermission,
  describeUpNext,
  describeWait,
  parseChatCommand,
  parseSongRequest,
  type RequestWait
} from '../../utils/chatCommands';
import { extractVideoIdFromLine } from '../../utils/playlist';
import { checkSongLength, lookUpVideo, searchSong, type FoundSong } from '../../utils/songLookup';
import { isTauriRuntime } from '../../utils/tauri';
import { isFollower, type TwitchChatMessage } from '../../utils/twitch';

export type SongRequest = { videoId: string; title?: string; durationSeconds?: number };

type UseChatCommandsArgs = {
  queueSongRequest: (
    song: SongRequest,
    requestedBy: string,
    ignoreLimit: boolean
  ) => { accepted: boolean; reason?: string };
  removeLastRequest: (requestedBy: string) => string | null;
  findRequestWait: (requestedBy: string) => RequestWait | null;
  nextVideo: () => void;
};

type Reply = (text: string) => void;

function parseListLines(input: string): string[] {
  return input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function isShadowbanned(username: string): boolean {
  const requester = username.trim().toLowerCase();
  return parseListLines(useTwitchStore.getState().shadowbannedUsers).some(
    (user) => user.toLowerCase() === requester
  );
}

function isBlacklisted(videoId: string): boolean {
  return parseListLines(useTwitchStore.getState().blacklistedSongs).some(
    (line) => (extractVideoIdFromLine(line) || line) === videoId
  );
}

/**
 * Carries out the commands viewers type in chat. Settings are read from the store per message,
 * so edits apply without reconnecting.
 */
export function useChatCommands({
  queueSongRequest,
  removeLastRequest,
  findRequestWait,
  nextVideo
}: UseChatCommandsArgs) {
  const updateMessage = usePlaylistStore((state) => state.updateMessage);
  const incrementRequestCount = useTwitchStore((state) => state.incrementRequestCount);

  const skipVotesRef = useRef(new SkipVotes());
  const lastRequestAtRef = useRef(new Map<string, number>());
  // Lookups run one at a time, so a busy chat cannot start many yt-dlp processes at once.
  const requestChainRef = useRef(Promise.resolve());
  const lookupUserIdsRef = useRef(new Set<string>());

  const isAllowed = useCallback(
    async (message: TwitchChatMessage, permission: Parameters<typeof checkPermission>[0]) => {
      const result = checkPermission(permission, message.role);
      if (result !== 'followers-only') {
        return result === 'allowed';
      }

      try {
        return await isFollower(
          useTwitchStore.getState().twitchOauthToken,
          message.channelId,
          message.userId
        );
      } catch (error) {
        updateMessage(
          `Could not check whether ${message.username} follows the channel: ${error instanceof Error ? error.message : String(error)}`
        );
        return false;
      }
    },
    [updateMessage]
  );

  const requestSong = useCallback(
    async (message: TwitchChatMessage, argument: string, reply: Reply) => {
      const { username, userId, role } = message;
      const settings = useTwitchStore.getState();
      const ignoreLimits = checkPermission(settings.limitsExemptRole, role) === 'allowed';
      const canLookUp = isTauriRuntime();
      const maxSeconds = ignoreLimits || !canLookUp ? 0 : settings.maxRequestMinutes * 60;

      const waitMs =
        (lastRequestAtRef.current.get(userId) ?? -Infinity) +
        settings.requestCooldownSeconds * 1000 -
        Date.now();
      if (!ignoreLimits && waitMs > 0) {
        reply(`you can request another song in ${Math.ceil(waitMs / 1000)}s.`);
        return;
      }

      let song: SongRequest | FoundSong | null;
      if (canLookUp) {
        const request = parseSongRequest(argument);
        if (!request) {
          reply('could not parse that YouTube URL/ID.');
          return;
        }
        if ('query' in request) {
          if (!settings.requestsByName) {
            reply('please request songs with a YouTube link.');
            return;
          }
          song = await searchSong(request.query, maxSeconds);
          if (!song) {
            reply('no matching song found. Try "artist - title" or a YouTube link.');
            return;
          }
        } else {
          song = maxSeconds > 0 ? await lookUpVideo(request.videoId) : request;
          if (!song) {
            reply('that video is not available.');
            return;
          }
        }
        const lengthProblem = checkSongLength(song as FoundSong, maxSeconds);
        if (lengthProblem) {
          reply(lengthProblem);
          return;
        }
      } else {
        const videoId = extractVideoIdFromLine(argument);
        if (!videoId) {
          reply('could not parse that YouTube URL/ID.');
          return;
        }
        song = { videoId };
      }

      if (isBlacklisted(song.videoId)) {
        updateMessage(`Blocked blacklisted song request (${song.videoId}) from ${username}.`);
        reply('that song is blacklisted and cannot be requested.');
        return;
      }

      const result = queueSongRequest(song, username, ignoreLimits);
      if (!result.accepted) {
        reply(result.reason || 'request could not be added.');
        return;
      }

      lastRequestAtRef.current.set(userId, Date.now());
      incrementRequestCount();
      reply(song.title ? `added: ${song.title}` : 'song request successfully added.');
    },
    [incrementRequestCount, queueSongRequest, updateMessage]
  );

  const enqueueRequest = useCallback(
    (message: TwitchChatMessage, argument: string, reply: Reply) => {
      if (!argument) {
        reply(`usage: !sr <youtube url or ${isTauriRuntime() ? 'song name' : 'id'}>`);
        return;
      }

      const lookingUp = lookupUserIdsRef.current;
      if (isTauriRuntime() && lookingUp.has(message.userId)) {
        reply('still working on your last request.');
        return;
      }

      lookingUp.add(message.userId);
      requestChainRef.current = requestChainRef.current.then(async () => {
        try {
          await requestSong(message, argument, reply);
        } catch (error) {
          updateMessage(`Song request from ${message.username} failed: ${String(error)}`);
          reply('that song could not be looked up. Try again or use a YouTube link.');
        } finally {
          lookingUp.delete(message.userId);
        }
      });
    },
    [requestSong, updateMessage]
  );

  return useCallback(
    async (message: TwitchChatMessage, reply: Reply) => {
      const parsed = parseChatCommand(message.text);
      if (!parsed || isShadowbanned(message.username)) {
        return;
      }

      const { command, argument } = parsed;
      const permission = getPermission(command);
      if (!(await isAllowed(message, permission))) {
        // Other commands stay silent, so nobody can use them to flood the chat.
        if (command === 'request' && permission !== 'off') {
          reply('you are not allowed to request songs right now.');
        }
        return;
      }

      const { nowPlaying, lastPlayed, queue, currentIndex, reshuffleAtEnd } =
        usePlaylistStore.getState();
      switch (command) {
        case 'request':
          enqueueRequest(message, argument, reply);
          break;
        case 'currentSong':
          reply(
            nowPlaying.videoId
              ? `Now playing: ${nowPlaying.title} https://youtu.be/${nowPlaying.videoId}`
              : 'Nothing is playing.'
          );
          break;
        case 'queue':
          reply(describeUpNext(queue, currentIndex, reshuffleAtEnd));
          break;
        case 'lastSong':
          reply(
            lastPlayed
              ? `Last song: ${lastPlayed.title} https://youtu.be/${lastPlayed.videoId}`
              : 'No song was played before this one.'
          );
          break;
        case 'when':
          reply(describeWait(findRequestWait(message.username)));
          break;
        case 'wrongSong': {
          const title = removeLastRequest(message.username);
          if (title) {
            // A mistake should not cost the viewer their turn.
            lastRequestAtRef.current.delete(message.userId);
          }
          reply(title ? `removed: ${title}` : 'you have no request waiting in the queue.');
          break;
        }
        case 'skip':
          if (nowPlaying.videoId) {
            nextVideo();
            updateMessage(`${message.username} skipped a song.`, true);
          }
          break;
        case 'voteSkip': {
          if (!nowPlaying.videoId) {
            break;
          }
          const votes = skipVotesRef.current.add(nowPlaying.videoId, message.userId);
          const { votesToSkip } = useTwitchStore.getState();
          if (votes === null) {
            break;
          }
          if (votes >= votesToSkip) {
            skipVotesRef.current.reset();
            nextVideo();
            updateMessage(`Chat voted to skip a song (${votes} votes).`, true);
            reply('vote passed, skipping this song.');
          } else {
            reply(`voted to skip (${votes}/${votesToSkip}).`);
          }
          break;
        }
      }
    },
    [enqueueRequest, findRequestWait, isAllowed, nextVideo, removeLastRequest, updateMessage]
  );
}
