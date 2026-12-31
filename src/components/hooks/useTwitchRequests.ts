import { useCallback, useEffect, useRef } from 'react';
import { useTwitchStore } from '../../stores/twitchStore';
import { extractVideoIdFromLine } from '../../utils/playlist';
import {
  extractChatMessageFromIrcLine,
  extractRequestedVideoId,
  normalizeTwitchChannelInput
} from '../../utils/twitch';

type UseTwitchRequestsArgs = {
  updateMessage: (text: string, ok?: boolean) => void;
  setStatus: (text: string) => void;
  queueSongRequest: (
    videoId: string,
    requestedBy: string
  ) => { accepted: boolean; reason?: string };
  getCurrentSong: () => { title: string; videoId: string };
};

const MAX_RECONNECT_DELAY_MS = 30_000;

function parseListLines(input: string): string[] {
  return input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

// Read from the store per request so edits apply without reconnecting.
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

export function useTwitchRequests({
  updateMessage,
  setStatus,
  queueSongRequest,
  getCurrentSong
}: UseTwitchRequestsArgs) {
  const twitchChannel = useTwitchStore((state) => state.twitchChannel);
  const twitchUsername = useTwitchStore((state) => state.twitchUsername);
  const twitchOauthToken = useTwitchStore((state) => state.twitchOauthToken);
  const twitchConnected = useTwitchStore((state) => state.twitchConnected);
  const requestCount = useTwitchStore((state) => state.requestCount);

  const setTwitchChannel = useTwitchStore((state) => state.setTwitchChannel);
  const setTwitchOauthToken = useTwitchStore((state) => state.setTwitchOauthToken);
  const setTwitchConnected = useTwitchStore((state) => state.setTwitchConnected);
  const setTwitchReconnecting = useTwitchStore((state) => state.setTwitchReconnecting);
  const incrementRequestCount = useTwitchStore((state) => state.incrementRequestCount);

  const twitchSocketRef = useRef<WebSocket | null>(null);

  const reconnectTimerRef = useRef<number | undefined>(undefined);

  // The socket outlives renders, so its handlers go through a ref to the latest callbacks.
  const callbacksRef = useRef({ queueSongRequest, getCurrentSong });
  useEffect(() => {
    callbacksRef.current = { queueSongRequest, getCurrentSong };
  });

  const closeConnection = useCallback(() => {
    window.clearTimeout(reconnectTimerRef.current);
    const socket = twitchSocketRef.current;
    // Cleared before closing: handlers of a socket that is no longer current do nothing.
    twitchSocketRef.current = null;
    if (socket && socket.readyState <= WebSocket.OPEN) {
      socket.close();
    }
    setTwitchConnected(false);
    setTwitchReconnecting(false);
  }, [setTwitchConnected, setTwitchReconnecting]);

  useEffect(() => closeConnection, [closeConnection]);

  const disconnectTwitchChat = useCallback(() => {
    closeConnection();
    updateMessage('Disconnected from Twitch chat.', true);
  }, [closeConnection, updateMessage]);

  const sendMessageToTwitchChannel = useCallback(
    async (channelName: string, text: string) => {
      const normalizedToken = twitchOauthToken.trim();
      const accessToken = normalizedToken.toLowerCase().startsWith('oauth:')
        ? normalizedToken.slice(6)
        : normalizedToken;
      const normalizedChannel = normalizeTwitchChannelInput(channelName);
      const sanitizedText = text
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .slice(0, 450);

      if (!accessToken) {
        updateMessage('Cannot send message: missing OAuth token.');
        return;
      }

      if (!normalizedChannel) {
        updateMessage('Cannot send message: missing Twitch channel.');
        return;
      }

      if (!sanitizedText) {
        return;
      }

      const ircSocket = twitchSocketRef.current;
      updateMessage(
        `[twitch-debug] sending chat message to #${normalizedChannel}: ${sanitizedText}`
      );
      if (ircSocket && ircSocket.readyState === WebSocket.OPEN) {
        // Prefer IRC send path when connected; this works with standard chat OAuth scopes.
        ircSocket.send(`PRIVMSG #${normalizedChannel} :${sanitizedText}`);
        updateMessage('[twitch-debug] sent via IRC PRIVMSG.', true);
        return;
      }

      updateMessage('[twitch-debug] IRC socket not open, attempting Helix fallback.');

      try {
        const validateResponse = await fetch('https://id.twitch.tv/oauth2/validate', {
          headers: {
            Authorization: `OAuth ${accessToken}`
          }
        });

        if (!validateResponse.ok) {
          throw new Error('Token validation failed. Re-authenticate Twitch and try again.');
        }

        const validation = (await validateResponse.json()) as {
          client_id?: string;
          user_id?: string;
          login?: string;
          scopes?: string[];
        };

        if (!validation.client_id || !validation.user_id) {
          throw new Error('Token is missing required Twitch identity data.');
        }

        const scopes = validation.scopes || [];
        if (!scopes.includes('user:write:chat')) {
          throw new Error('Token missing user:write:chat scope. Re-login with chat write scope.');
        }

        let broadcasterId = '';
        if (validation.login?.toLowerCase() === normalizedChannel) {
          broadcasterId = validation.user_id;
        } else {
          const userLookupResponse = await fetch(
            `https://api.twitch.tv/helix/users?login=${encodeURIComponent(normalizedChannel)}`,
            {
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Client-Id': validation.client_id
              }
            }
          );

          if (!userLookupResponse.ok) {
            throw new Error('Unable to resolve target Twitch channel.');
          }

          const userLookup = (await userLookupResponse.json()) as {
            data?: Array<{ id?: string }>;
          };

          broadcasterId = userLookup.data?.[0]?.id || '';
          if (!broadcasterId) {
            throw new Error('Channel not found for chat message send.');
          }
        }

        const sendResponse = await fetch('https://api.twitch.tv/helix/chat/messages', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Client-Id': validation.client_id,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            broadcaster_id: broadcasterId,
            sender_id: validation.user_id,
            message: sanitizedText
          })
        });

        const sendPayload = (await sendResponse.json()) as {
          message?: string;
          data?: Array<{ is_sent?: boolean; drop_reason?: { message?: string } }>;
        };

        const sent = sendPayload.data?.[0]?.is_sent;
        if (!sendResponse.ok || !sent) {
          const dropReason = sendPayload.data?.[0]?.drop_reason?.message;
          throw new Error(
            dropReason || sendPayload.message || 'Twitch rejected channel message send.'
          );
        }

        updateMessage('[twitch-debug] sent via Helix chat/messages.', true);
      } catch (error) {
        updateMessage(`Could not send channel message: ${String(error)}`);
      }
    },
    [twitchOauthToken, updateMessage]
  );

  const connectTwitchChat = useCallback(() => {
    const rawChannelInput = twitchChannel.trim();
    const channel = normalizeTwitchChannelInput(twitchChannel);
    if (!rawChannelInput) {
      updateMessage('Enter a Twitch channel name before connecting.');
      return;
    }
    if (!channel) {
      updateMessage(
        'Invalid Twitch channel. Use a channel name (for example: ohnepixel) or a Twitch URL like https://www.twitch.tv/ohnepixel.'
      );
      return;
    }

    const cleanedUsername = twitchUsername.trim().toLowerCase();
    const normalizedToken = twitchOauthToken.trim();
    const oauthTokenForIrc = normalizedToken
      ? normalizedToken.toLowerCase().startsWith('oauth:')
        ? normalizedToken
        : `oauth:${normalizedToken}`
      : '';
    const hasOauth = Boolean(oauthTokenForIrc);
    const anonymousNick = `bingoman${Math.floor(100000 + Math.random() * 900000)}`;
    const nick = cleanedUsername || anonymousNick;
    const pass = hasOauth ? oauthTokenForIrc : 'e';

    closeConnection();
    let failedAttempts = 0;

    const openSocket = () => {
      let loginRejected = false;
      const socket = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
      twitchSocketRef.current = socket;

      socket.onopen = () => {
        socket.send('CAP REQ :twitch.tv/tags twitch.tv/commands twitch.tv/membership');
        socket.send(`PASS ${pass}`);
        socket.send(`NICK ${nick}`);
        socket.send(`JOIN #${channel}`);
        setTwitchConnected(true);
        setTwitchReconnecting(false);
        setStatus(`Connected to Twitch chat: #${channel}`);
        updateMessage(
          hasOauth
            ? `Listening for !sr and !currentsong in #${channel}`
            : `Listening for !sr in #${channel} (anonymous mode: replies disabled)`,
          true
        );
      };

      socket.onmessage = (event) => {
        if (twitchSocketRef.current !== socket) {
          return;
        }

        const raw = String(event.data || '');
        const lines = raw.split(/\r?\n/).filter(Boolean);
        for (const line of lines) {
          if (line.startsWith('PING')) {
            socket.send(`PONG ${line.slice(5)}`);
            continue;
          }

          if (/^:tmi\.twitch\.tv 001 /.test(line)) {
            failedAttempts = 0;
            continue;
          }

          // Twitch only addresses a notice to "*" when it refuses the login.
          if (/^:tmi\.twitch\.tv NOTICE \* /.test(line)) {
            loginRejected = true;
          }

          if (line.includes(' NOTICE ')) {
            const notice = line.split(' :')[1] || line;
            updateMessage(`Twitch notice: ${notice}`);
            continue;
          }

          const chatMessage = extractChatMessageFromIrcLine(line);
          if (!chatMessage) {
            continue;
          }

          const trimmedText = chatMessage.text.trim();

          if (/^!currentsong\b/i.test(trimmedText)) {
            const currentSong = callbacksRef.current.getCurrentSong();
            const title = currentSong.title || '(nothing)';
            const videoId = currentSong.videoId;
            const response = videoId
              ? `Now playing: ${title} https://youtu.be/${videoId}`
              : `Now playing: ${title}`;
            void sendMessageToTwitchChannel(channel, response);
            continue;
          }

          const isSongRequestCommand = /^!(?:sr|songrequest)\b/i.test(trimmedText);
          if (isSongRequestCommand) {
            const hasRequestArgument = /^!(?:sr|songrequest)\s+.+/i.test(trimmedText);
            if (!hasRequestArgument && hasOauth) {
              void sendMessageToTwitchChannel(
                channel,
                `@${chatMessage.username} usage: !sr <youtube url or id>`
              );
            }
          }

          const requestedVideoId = extractRequestedVideoId(chatMessage.text);
          if (!requestedVideoId) {
            if (isSongRequestCommand && hasOauth) {
              void sendMessageToTwitchChannel(
                channel,
                `@${chatMessage.username} could not parse that YouTube URL/ID.`
              );
            }
            continue;
          }

          if (isShadowbanned(chatMessage.username)) {
            continue;
          }

          if (isBlacklisted(requestedVideoId)) {
            updateMessage(
              `Blocked blacklisted song request (${requestedVideoId}) from ${chatMessage.username}.`
            );
            if (hasOauth) {
              void sendMessageToTwitchChannel(
                channel,
                `@${chatMessage.username} that song is blacklisted and cannot be requested.`
              );
            }
            continue;
          }

          const result = callbacksRef.current.queueSongRequest(
            requestedVideoId,
            chatMessage.username
          );
          if (result.accepted) {
            incrementRequestCount();
            if (hasOauth) {
              void sendMessageToTwitchChannel(
                channel,
                `@${chatMessage.username} song request successfully added.`
              );
            }
          } else if (hasOauth) {
            const reason = result.reason || 'request could not be added.';
            void sendMessageToTwitchChannel(channel, `@${chatMessage.username} ${reason}`);
          }
        }
      };

      // An error is always followed by a close event.
      socket.onclose = () => {
        if (twitchSocketRef.current !== socket) {
          return;
        }

        twitchSocketRef.current = null;
        setTwitchConnected(false);

        if (loginRejected) {
          setTwitchReconnecting(false);
          setStatus('Disconnected from Twitch chat.');
          updateMessage('Twitch rejected the login. Check the OAuth token and connect again.');
          return;
        }

        const delayMs = Math.min(1000 * 2 ** failedAttempts, MAX_RECONNECT_DELAY_MS);
        failedAttempts += 1;
        setTwitchReconnecting(true);
        setStatus(`Reconnecting to Twitch chat: #${channel}`);
        updateMessage(`Twitch chat connection lost. Reconnecting in ${delayMs / 1000}s.`);
        reconnectTimerRef.current = window.setTimeout(openSocket, delayMs);
      };
    };

    openSocket();
  }, [
    twitchChannel,
    twitchUsername,
    twitchOauthToken,
    closeConnection,
    setStatus,
    updateMessage,
    sendMessageToTwitchChannel,
    setTwitchConnected,
    setTwitchReconnecting,
    incrementRequestCount
  ]);

  return {
    twitchChannel,
    twitchOauthToken,
    twitchConnected,
    requestCount,
    setTwitchChannel,
    setTwitchOauthToken,
    connectTwitchChat,
    disconnectTwitchChat
  };
}
