//! Runs the yt-dlp build that ships with the app (see scripts/fetch-yt-dlp.mjs).

use std::path::Path;
use std::process::Command;

#[cfg(windows)]
const EXECUTABLE: &str = "yt-playlist-shuffler-ytdlp.exe";
#[cfg(not(windows))]
const EXECUTABLE: &str = "yt-playlist-shuffler-ytdlp";

/// Returns the playlist as `yt-dlp -J` JSON.
#[tauri::command]
pub async fn fetch_playlist(playlist_id: String) -> Result<String, String> {
    if !is_playlist_id(&playlist_id) {
        return Err("Invalid YouTube playlist ID.".into());
    }
    // Tauri places bundled executables next to the app's own.
    let exe = tauri::utils::platform::current_exe()
        .map_err(|e| e.to_string())?
        .with_file_name(EXECUTABLE);

    tauri::async_runtime::spawn_blocking(move || fetch(&exe, &playlist_id))
        .await
        .map_err(|e| e.to_string())?
}

fn is_playlist_id(id: &str) -> bool {
    !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn fetch(exe: &Path, playlist_id: &str) -> Result<String, String> {
    let mut command = Command::new(exe);
    command
        .args(["--ignore-config", "--no-warnings"])
        .args(["--socket-timeout", "30"])
        .args(["--flat-playlist", "--dump-single-json"])
        .arg(format!(
            "https://www.youtube.com/playlist?list={playlist_id}"
        ));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let output = command
        .output()
        .map_err(|e| format!("Could not run yt-dlp: {e}"))?;

    if output.status.success() {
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
        .unwrap_or("yt-dlp could not read this playlist.")
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_plain_playlist_ids() {
        assert!(is_playlist_id("PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf"));
        assert!(!is_playlist_id(""));
        assert!(!is_playlist_id("PL123&v=abc"));
        assert!(!is_playlist_id("PL123 --exec calc"));
    }

    #[test]
    fn reports_the_last_yt_dlp_error() {
        assert_eq!(
            error_message("WARNING: slow\nERROR: [youtube:tab] PL1: Private playlist\n"),
            "[youtube:tab] PL1: Private playlist"
        );
        assert_eq!(error_message(""), "yt-dlp could not read this playlist.");
    }
}
