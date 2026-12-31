import { useCallback, useEffect, useRef } from 'react';
import { useTwitchStore } from '../../stores/twitchStore';
import {
  extractChatMessageFromIrcLine,
  normalizeTwitchChannelInput,
  type TwitchChatMessage
} from '../../utils/twitch';

type UseTwitchRequestsArgs = {
  updateMessage: (text: string, ok?: boolean) => void;
  setStatus: (text: string) => void;
  onChatMessage: (message: TwitchChatMessage, reply: (text: string) => void) => Promise<void>;
};

const MAX_RECONNECT_DELAY_MS = 30_000;

export function useTwitchRequests({
  updateMessage,
  setStatus,
  onChatMessage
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

  const twitchSocketRef = useRef<WebSocket | null>(null);

  const reconnectTimerRef = useRef<number | undefined>(undefined);

  // The socket outlives renders, so its handlers go through a ref to the latest callback.
  const onChatMessageRef = useRef(onChatMessage);
  useEffect(() => {
    onChatMessageRef.current = onChatMessage;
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
      if (ircSocket && ircSocket.readyState === WebSocket.OPEN) {
        // Prefer IRC send path when connected; this works with standard chat OAuth scopes.
        ircSocket.send(`PRIVMSG #${normalizedChannel} :${sanitizedText}`);
        return;
      }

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
            ? `Listening for chat commands in #${channel}`
            : `Listening for chat commands in #${channel} (anonymous mode: replies disabled)`,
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

          void onChatMessageRef.current(chatMessage, (text) => {
            if (hasOauth) {
              void sendMessageToTwitchChannel(channel, `@${chatMessage.username} ${text}`);
            }
          });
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
    setTwitchReconnecting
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
