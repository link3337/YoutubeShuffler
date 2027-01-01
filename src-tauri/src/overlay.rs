//! A now-playing page for OBS. It is a local file rather than a web server, so the app does not
//! have to open a port.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

const PAGE: &str = include_str!("../overlay/overlay.html");

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Song {
    video_id: String,
    title: String,
    artist: String,
    requested_by: String,
    show_thumbnail: bool,
    /// The page uses its own colors without these.
    colors: Option<Colors>,
}

/// CSS colors of the app theme.
#[derive(Deserialize, Serialize)]
pub struct Colors {
    background: String,
    text: String,
    accent: String,
}

/// Shows a song, or hides the overlay. Returns the path of the page.
#[tauri::command]
pub fn update_overlay(app: AppHandle, song: Option<Song>) -> Result<String, String> {
    write(&app, song.as_ref()).map(|page| page.display().to_string())
}

pub fn write(app: &AppHandle, song: Option<&Song>) -> Result<PathBuf, String> {
    let folder = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("overlay");
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;

    let page = folder.join("overlay.html");
    if fs::read_to_string(&page).ok().as_deref() != Some(PAGE) {
        fs::write(&page, PAGE).map_err(|e| e.to_string())?;
    }

    // JSON is also valid JavaScript, so titles cannot break out of it.
    let json = serde_json::to_string(&song).map_err(|e| e.to_string())?;
    fs::write(
        folder.join("now-playing.js"),
        format!("showSong({json});\n"),
    )
    .map_err(|e| e.to_string())?;
    Ok(page)
}
