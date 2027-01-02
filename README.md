<div align="center">

<img src="public/app-icon.png" alt="" width="96">

# YouTube Playlist Shuffler

Shuffle YouTube playlists, manage the queue, and take song requests from Twitch chat.

[Download](https://github.com/link3337/YoutubeShuffler/releases) · [Getting started](#getting-started) · [Twitch requests](#twitch-song-requests) · [OBS](#obs) · [Development](#development)

</div>

## Features

- **Shuffle** whole playlists, and optionally reshuffle each time the queue ends
- **Save, refresh and share** playlists
- **Undo** for removed songs, removed playlists and a cleared queue
- **Twitch song requests** with per-command permissions and request limits
- **OBS output** as a now-playing overlay or a text file
- **Themes** with any accent color, in dark and light mode

The app runs on the desktop (Windows, macOS, Linux) or as a website. Some features need the desktop app:

| Feature | Desktop | Website |
| --- | :---: | :---: |
| Import and share playlist files | ✅ | ✅ |
| Twitch song requests by link or video ID | ✅ | ✅ |
| Now-playing text file for OBS | ✅ | Chrome / Edge |
| Import a playlist by URL | ✅ | ❌ |
| Refresh a saved playlist | ✅ | ❌ |
| Twitch song requests by name | ✅ | ❌ |
| OBS overlay | ✅ | ❌ |

## Getting started

**Desktop app:** paste a YouTube playlist URL into the **Import** card. Private playlists are not supported.

**Website:** [export the playlist with yt-dlp](#export-a-playlist-with-yt-dlp), then load the file with **Import playlist .json**.

### Playlists

- **Refresh** (desktop) adds songs that are new on YouTube to a saved playlist. Nothing is removed from it. Playlists saved by older versions ask for their link once.
- **Export** saves a playlist as a file you can send to others. They load it with **Import playlist .json**, in the desktop app or on the website. Files from **Export** in the queue work too.
- **Shuffle at end**, below the player, creates a new order each time the queue ends instead of repeating the same one.

### Export a playlist with yt-dlp

[Install yt-dlp](https://github.com/yt-dlp/yt-dlp#installation), then run one of these commands. They are written for Windows; on other systems, use `yt-dlp` instead of `yt-dlp.exe`.

**Fast (recommended).** Lists only the playlist entries. Durations may be missing, in which case the app cannot calculate the total length.

```bat
yt-dlp.exe --flat-playlist -J "PLAYLIST_URL" > playlist.json
```

**With full metadata, including durations.** Slower, but does not download any media or need ffmpeg.

```bat
yt-dlp.exe --skip-download --dump-single-json --no-warnings --sleep-requests 1 "PLAYLIST_URL" > playlist.json
```

> [!TIP]
> Keep `--sleep-requests 1` for the full export. Without a delay, YouTube may block further requests for up to an hour.

## Twitch song requests

Viewers can request songs in chat with a link or video ID:

```
!sr https://www.youtube.com/watch?v=dQw4w9WgXcQ
!songrequest dQw4w9WgXcQ
```

In the desktop app they can also request by name, such as `!sr yoasobi idol`. This searches the official releases on YouTube Music.

### Connect to chat

1. Open [twitchtokengenerator.com](https://twitchtokengenerator.com/) and click **Generate Token** under **Bot Chat Token**.
2. Sign in with the Twitch account the app should use in chat.
3. Make sure these scopes are checked, then approve the request:
   - `chat:read`
   - `chat:edit`
   - `user:read:chat`
   - `user:write:chat`
   - `moderator:read:followers` (only if you set a command to **Followers and up**; the token must then belong to the streamer or a moderator)
4. In the app, go to **Settings** > **Twitch song requests**, enter your channel name, paste the token and connect.

If connecting fails, check that the token starts with `oauth:` (add it if it is missing), or generate a new one with all scopes selected.

> [!WARNING]
> Keep the token private. Anyone who has it can read and post in chat as that account.

### Chat commands

| Command | What it does | Default |
| --- | --- | --- |
| `!sr`, `!songrequest` | Request a song | Everyone |
| `!wrongsong` | Take back your own last request | Everyone |
| `!currentsong` | Show the current song | Everyone |
| `!lastsong` | Show the song before this one | Everyone |
| `!queue` | Show the next songs | Everyone |
| `!when` | Show when your own next request plays | Everyone |
| `!voteskip` | Skip once enough viewers have voted | Off |
| `!skip` | Skip right away | Moderators |

Under **Settings** > **Chat commands**, choose who can use each command: everyone, followers, subscribers, VIPs, moderators, only the streamer, or nobody.

The same card has the request limits: waiting songs per viewer, time between requests and, in the desktop app, song length.

## OBS

### Overlay (desktop)

Shows the thumbnail, title, artist and requester of the current song.

1. In OBS, add a **Browser** source and tick **Local file**.
2. Choose the file shown under **Settings** > **OBS overlay**.
3. Set the size to about 600 × 160.

Everything except the title can be switched off in the same card, which also has a live preview. Turn on **Show a progress bar** and **Show the next song** to add those, or **Choose GIF** to have one dance next to the song while it plays.

On Windows, the GIF bounces with the bass and dances at the tempo of the song, which takes about 20 seconds to find the first time. If a song is read at half or double its tempo, correct it with **½×** or **2×** in the same card while it plays.

The overlay can also use the colors of the app theme, which you choose under **Settings** > **Appearance**.

### Text file

The app can write the current song to a text file, which an OBS **Text** source can read. Set it up under **Settings** > **Now Playing Output**:

- **Desktop:** choose a folder. The app writes `current_song.txt` there.
- **Website:** in Chrome or Edge, click **Choose local output file** and pick or create a `.txt` file. This needs HTTPS or localhost. If the browser revokes its permission, choose the file again.

## Development

You need [Node.js](https://nodejs.org) and, for the desktop app, the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

```sh
npm install
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Run the website at `http://localhost:1420` |
| `npm run tauri dev` | Run the desktop app |
| `npm run build` | Build the website |
| `npm run tauri build` | Build the desktop app |
| `npm run test:run` | Run the unit tests |
| `npm run e2e` | Run the Playwright tests (first run `npx playwright install`) |

Built with [Tauri](https://tauri.app), [React](https://react.dev), [Mantine](https://mantine.dev) and [Vite](https://vite.dev).

### Bundled yt-dlp

The desktop app ships with a fixed yt-dlp version, which `npm run tauri` downloads and verifies. If YouTube changes break it, update the version and checksums in `scripts/fetch-yt-dlp.mjs` and release a new app version.

When running `cargo` directly on a fresh checkout, run `node scripts/fetch-yt-dlp.mjs` first.
