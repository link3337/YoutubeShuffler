# Youtube Playlist Shuffler

Simple app to shuffle youtube playlists and queue the songs, with some basic twitch chat integration for song requests

## Import a playlist by URL

In the desktop app, paste a YouTube playlist URL into the **Import** card. Private playlists are not supported.

The app ships with a fixed yt-dlp version, which `npm run tauri` downloads and verifies at build time. If YouTube changes break it, update the version and checksums in `scripts/fetch-yt-dlp.mjs` and release a new app version. When running `cargo` directly on a fresh checkout, run `node scripts/fetch-yt-dlp.mjs` first.

The hosted website cannot run yt-dlp, so use a JSON export there, as described below.

## Refresh a saved playlist

In the desktop app, click **Refresh** on a saved playlist to add the songs that are new on YouTube. Playlists saved by older versions ask for their link once. Nothing is removed from the saved playlist.

## Share a playlist

Click **Export** on a saved playlist and send the file. Others load it with **Import playlist .json**, in the desktop app or on the website. Files from **Export queue JSON** work too.

Or click **Copy share code** and send the text. Others paste it into the **Import** card. The code holds the whole playlist, so it gets long: for big playlists, send the file instead.

## Shuffle at end

Turn on **Shuffle at end** below the player to get a new order each time the queue ends, instead of repeating the same one.

## download [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation)

For a faster export that only lists playlist entries, you can use `--flat-playlist`:

```
yt-dlp.exe --flat-playlist -J "PLAYLIST_ID" > playlist.json
```

Flat playlist mode avoids fetching full metadata for each video, so fields such as `duration` may be `null` and the app cannot calculate the total playlist length.

On Windows, run the executable directly and choose the JSON output filename:

```bat
yt-dlp.exe --skip-download --dump-single-json --no-warnings "PLAYLIST_ID" > playlist.json
```

This performs full metadata extraction without downloading media, so it does not require ffmpeg. Do not add `--flat-playlist`; that mode often leaves video durations as `null`.

YouTube can rate limit requests made during full metadata extraction, sometimes blocking further requests for up to an hour. It is recommended to use `--sleep-requests` (or `-t sleep`) to add a delay between video requests, e.g.:

```bat
yt-dlp.exe --skip-download --dump-single-json --no-warnings --sleep-requests 1 "PLAYLIST_ID" > playlist.json
```

## Twitch chat song requests

- Open the app and use the **Twitch song requests** card.
- Generate an OAUTH token and set it, press connect to chat.

### Generate a Twitch token (chat:read + chat:edit + user:read:chat + user:write:chat)

1. Go to https://twitchtokengenerator.com/.
2. Under **Bot Chat Token**, click **Generate Token**.
3. Sign in with the Twitch account you want the app to use in chat.
4. On the permissions/scopes page, make sure these are checked:
   - `chat:read`
   - `chat:edit`
   - `user:read:chat`
   - `user:write:chat`
5. Approve the authorization request.
6. Copy the generated token (it usually looks like `oauth:xxxxxxxx...`).
7. In this app's **Twitch song requests** card:
   - Set your Twitch channel/user name.
   - Paste the token into the OAuth token field.
   - Click **Connect**.

Notes:

- Keep this token private. It can post/read chat as that account.
- If your token does not start with `oauth:`, prepend `oauth:` before pasting.
- If connect fails, generate a new token and verify all scopes are selected.

```
!sr https://www.youtube.com/watch?v=dQw4w9WgXcQ
```

or

```
!songrequest dQw4w9WgXcQ
```

In the desktop app, viewers can also request by name, such as `!sr yoasobi idol`. This searches the official releases on YouTube Music.

### Chat commands and permissions

Under **Settings** > **Chat commands**, choose who can use each command: everyone, followers, subscribers, VIPs, moderators, only the streamer, or nobody.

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

The same card has the request limits: waiting songs per viewer, time between requests and, in the desktop app, song length.

**Followers and up** needs a token of the streamer or a moderator with the extra scope `moderator:read:followers`.

## OBS overlay

The desktop app keeps a now-playing page with the thumbnail, title, artist and requester. In OBS, add a **Browser** source, tick **Local file** and choose the file shown under **Settings** > **OBS overlay**. The same card has switches for everything but the title.

## Hosted Website + OBS text file output

You can use this app from a hosted website and still write a local `current_song.txt` for OBS.

1. Open the hosted app in Chrome or Edge.
2. Go to **Settings** > **Now Playing Output**.
3. Click **Choose local output file** and pick (or create) your local `.txt` file.
4. In OBS, add a Text source that reads from that same file path.
5. Start playback in the app; the selected file will be updated per song.

Notes:

- This requires HTTPS (or localhost) because browsers only allow local file access in secure contexts.
- If browser permission is revoked, choose the file again.
- Tauri desktop mode still uses the folder-based output behavior.
