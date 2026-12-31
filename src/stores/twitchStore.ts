import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { DEFAULT_PERMISSIONS, type ChatCommand, type Permission } from '../utils/chatCommands';
import { isTauriRuntime, safeInvoke } from '../utils/tauri';
import { usePlaylistStore } from './playlistStore';

const TWITCH_STORE_STORAGE_KEY = 'ytpl_twitch_store';

type TwitchStoreState = {
  twitchChannel: string;
  twitchUsername: string;
  twitchOauthToken: string;
  shadowbannedUsers: string;
  blacklistedSongs: string;
  maxRequestsPerUser: number;
  /** Only what the user changed; see resolvePermission. */
  commandPermissions: Partial<Record<ChatCommand, Permission>>;
  limitsExemptRole: Permission;
  maxRequestMinutes: number;
  requestCooldownSeconds: number;
  requestsByName: boolean;
  votesToSkip: number;
  twitchConnected: boolean;
  twitchReconnecting: boolean;
  requestCount: number;
  setTwitchChannel: (value: string) => void;
  setTwitchUsername: (value: string) => void;
  setTwitchOauthToken: (value: string) => void;
  setShadowbannedUsers: (value: string) => void;
  setBlacklistedSongs: (value: string) => void;
  setMaxRequestsPerUser: (value: number) => void;
  setCommandPermission: (command: ChatCommand, permission: Permission) => void;
  setTwitchConnected: (value: boolean) => void;
  setTwitchReconnecting: (value: boolean) => void;
  incrementRequestCount: () => void;
  resetRequestCount: () => void;
};

export const useTwitchStore = create<TwitchStoreState>()(
  persist(
    (set) => ({
      twitchChannel: '',
      twitchUsername: '',
      twitchOauthToken: '',
      shadowbannedUsers: '',
      blacklistedSongs: '',
      maxRequestsPerUser: 10,
      commandPermissions: {},
      limitsExemptRole: 'moderator',
      maxRequestMinutes: 0,
      requestCooldownSeconds: 0,
      requestsByName: true,
      votesToSkip: 5,
      twitchConnected: false,
      twitchReconnecting: false,
      requestCount: 0,
      setTwitchChannel: (value) => set({ twitchChannel: value }),
      setTwitchUsername: (value) => set({ twitchUsername: value }),
      setTwitchOauthToken: (value) => set({ twitchOauthToken: value }),
      setShadowbannedUsers: (value) => set({ shadowbannedUsers: value }),
      setBlacklistedSongs: (value) => set({ blacklistedSongs: value }),
      setMaxRequestsPerUser: (value) =>
        set({
          maxRequestsPerUser: Number.isFinite(value)
            ? Math.min(100, Math.max(0, Math.floor(value)))
            : 10
        }),
      setCommandPermission: (command, permission) =>
        set((state) => ({
          commandPermissions: { ...state.commandPermissions, [command]: permission }
        })),
      setTwitchConnected: (value) => set({ twitchConnected: value }),
      setTwitchReconnecting: (value) => set({ twitchReconnecting: value }),
      incrementRequestCount: () =>
        set((state) => ({
          requestCount: state.requestCount + 1
        })),
      resetRequestCount: () => set({ requestCount: 0 })
    }),
    {
      name: TWITCH_STORE_STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        twitchChannel: state.twitchChannel,
        twitchUsername: state.twitchUsername,
        // The desktop app keeps the token in the system's credential store instead.
        ...(isTauriRuntime() ? {} : { twitchOauthToken: state.twitchOauthToken }),
        shadowbannedUsers: state.shadowbannedUsers,
        blacklistedSongs: state.blacklistedSongs,
        maxRequestsPerUser: state.maxRequestsPerUser,
        commandPermissions: state.commandPermissions,
        limitsExemptRole: state.limitsExemptRole,
        maxRequestMinutes: state.maxRequestMinutes,
        requestCooldownSeconds: state.requestCooldownSeconds,
        requestsByName: state.requestsByName,
        votesToSkip: state.votesToSkip
      })
    }
  )
);

export function resolvePermission(
  permissions: Partial<Record<ChatCommand, Permission>>,
  command: ChatCommand
): Permission {
  return permissions[command] ?? DEFAULT_PERMISSIONS[command];
}

export function getPermission(command: ChatCommand): Permission {
  return resolvePermission(useTwitchStore.getState().commandPermissions, command);
}

const reportTokenError = (action: string, error: unknown) =>
  usePlaylistStore
    .getState()
    .updateMessage(`Could not ${action} the Twitch token securely: ${String(error)}`);

/** Desktop only; on the website the store itself persists the token. */
export async function saveTwitchToken(): Promise<void> {
  try {
    await safeInvoke('save_twitch_token', {
      token: useTwitchStore.getState().twitchOauthToken.trim()
    });
  } catch (error) {
    reportTokenError('save', error);
  }
}

export async function initializeTwitchToken(): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }

  try {
    // Older versions left the token in localStorage, from where the store has just read it.
    const plainTextToken = useTwitchStore.getState().twitchOauthToken.trim();
    if (plainTextToken) {
      await safeInvoke('save_twitch_token', { token: plainTextToken });
      // Any update rewrites localStorage, now without the token.
      useTwitchStore.setState({});
      return;
    }

    const token = await safeInvoke<string | null>('load_twitch_token');
    if (token && !useTwitchStore.getState().twitchOauthToken) {
      useTwitchStore.setState({ twitchOauthToken: token });
    }
  } catch (error) {
    reportTokenError('load', error);
  }
}
