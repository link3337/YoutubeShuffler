//! Runs the yt-dlp build that ships with the app (see scripts/fetch-yt-dlp.mjs).

use serde_json::Value;
use std::path::Path;
use std::process::Command;
use tauri::Url;

#[cfg(windows)]
const EXECUTABLE: &str = "yt-playlist-shuffler-ytdlp.exe";
#[cfg(not(windows))]
const EXECUTABLE: &str = "yt-playlist-shuffler-ytdlp";

/// The fields the app needs to queue a requested song, as one line of JSON.
const SONG_FIELDS: &str = "%(.{id,title,artists,channel,duration})j";
const MAX_QUERY_CHARS: usize = 150;

/// Returns the playlist as `yt-dlp -J` JSON.
#[tauri::command]
pub async fn fetch_playlist(playlist_id: String) -> Result<String, String> {
    if !is_youtube_id(&playlist_id) {
        return Err("Invalid YouTube playlist ID.".into());
    }
    run(vec![
        "--flat-playlist".into(),
        "--dump-single-json".into(),
        format!("https://www.youtube.com/playlist?list={playlist_id}"),
    ])
    .await
}

#[tauri::command]
pub async fn look_up_video(video_id: String) -> Result<Option<Value>, String> {
    if !is_youtube_id(&video_id) {
        return Err("Invalid YouTube video ID.".into());
    }
    let mut args = song_args();
    args.push("--no-playlist".into());
    args.push(format!("https://www.youtube.com/watch?v={video_id}"));
    first_song(&run(args).await?)
}

/// Searches the song catalogue of YouTube Music, which only holds official releases, and
/// returns the first song that can play inside the app.
#[tauri::command]
pub async fn search_song(query: String, max_seconds: u32) -> Result<Option<Value>, String> {
    let mut filter = String::from("playable_in_embed");
    if max_seconds > 0 {
        filter.push_str(&format!(" & duration<={max_seconds}"));
    }
    let mut args = song_args();
    args.extend(["--playlist-end", "5", "--max-downloads", "1"].map(String::from));
    args.extend(["--match-filters".into(), filter, search_url(&query)?]);
    first_song(&run(args).await?)
}

fn song_args() -> Vec<String> {
    [
        "--ignore-no-formats-error",
        "--skip-download",
        "--encoding",
        "utf-8",
        "--print",
        SONG_FIELDS,
    ]
    .map(String::from)
    .to_vec()
}

fn search_url(query: &str) -> Result<String, String> {
    let query: String = query.trim().chars().take(MAX_QUERY_CHARS).collect();
    let mut url =
        Url::parse("https://music.youtube.com/search#songs").map_err(|e| e.to_string())?;
    url.query_pairs_mut().append_pair("q", &query);
    Ok(url.into())
}

fn first_song(output: &str) -> Result<Option<Value>, String> {
    output
        .lines()
        .next()
        .map(|line| serde_json::from_str(line).map_err(|e| e.to_string()))
        .transpose()
}

fn is_youtube_id(id: &str) -> bool {
    !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

async fn run(args: Vec<String>) -> Result<String, String> {
    // Tauri places bundled executables next to the app's own.
    let exe = tauri::utils::platform::current_exe()
        .map_err(|e| e.to_string())?
        .with_file_name(EXECUTABLE);

    tauri::async_runtime::spawn_blocking(move || run_blocking(&exe, &args))
        .await
        .map_err(|e| e.to_string())?
}

fn run_blocking(exe: &Path, args: &[String]) -> Result<String, String> {
    /// yt-dlp's exit code for stopping at --max-downloads.
    const LIMIT_REACHED: i32 = 101;

    let mut command = Command::new(exe);
    command
        .args(["--ignore-config", "--no-warnings"])
        .args(["--socket-timeout", "30", "--extractor-retries", "1"])
        .args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let output = command
        .output()
        .map_err(|e| format!("Could not run yt-dlp: {e}"))?;

    if output.status.success() || output.status.code() == Some(LIMIT_REACHED) {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        Err(error_message(&String::from_utf8_lossy(&output.stderr)))
    }
}

fn error_message(stderr: &str) -> String {
    stderr
        .lines()
        .rev()
        .find_map(|line| line.strip_prefix("ERROR: "))
        .unwrap_or("yt-dlp could not read this from YouTube.")
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_plain_ids() {
        assert!(is_youtube_id("PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf"));
        assert!(!is_youtube_id(""));
        assert!(!is_youtube_id("PL123&v=abc"));
        assert!(!is_youtube_id("PL123 --exec calc"));
    }

    #[test]
    fn search_text_cannot_change_the_url_or_become_an_option() {
        assert_eq!(
            search_url(" --exec calc&x=1#y ").unwrap(),
            "https://music.youtube.com/search?q=--exec+calc%26x%3D1%23y#songs"
        );
    }

    #[test]
    fn reads_the_first_song() {
        let song = first_song("{\"id\":\"a\"}\n{\"id\":\"b\"}\n")
            .unwrap()
            .unwrap();
        assert_eq!(song["id"], "a");
        assert!(first_song("").unwrap().is_none());
    }

    #[test]
    fn reports_the_last_yt_dlp_error() {
        assert_eq!(
            error_message("WARNING: slow\nERROR: [youtube:tab] PL1: Private playlist\n"),
            "[youtube:tab] PL1: Private playlist"
        );
        assert_eq!(
            error_message(""),
            "yt-dlp could not read this from YouTube."
        );
    }
}
