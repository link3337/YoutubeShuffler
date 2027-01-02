//! A now-playing page for OBS. It is a local file rather than a web server, so its address stays
//! the same and it works before the app has started.

use serde::{Deserialize, Serialize};
use std::fs;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use tauri::{ipc::Response, AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

const PAGE: &str = include_str!("../overlay/overlay.html");
const RENDER: &str = include_str!("../overlay/render.js");
const GIF_NAME: &str = "dancing.gif";
const PACED_GIF_PREFIX: &str = "dancing-";
const MAX_GIF_BYTES: u64 = 20 * 1024 * 1024;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Song {
    video_id: String,
    title: String,
    artist: String,
    requested_by: String,
    next: String,
    show_thumbnail: bool,
    /// The page uses its own colors without these.
    colors: Option<Colors>,
    progress: Option<Progress>,
    gif: String,
    dancing: bool,
    gif_speed: f64,
}

/// CSS colors of the app theme.
#[derive(Deserialize, Serialize)]
pub struct Colors {
    background: String,
    text: String,
    accent: String,
}

/// Where playback was at the time `at`, in milliseconds since 1970.
#[derive(Deserialize, Serialize)]
pub struct Progress {
    position: f64,
    duration: f64,
    playing: bool,
    at: f64,
}

/// Shows a song, or hides the overlay. Returns the path of the page.
#[tauri::command]
pub fn update_overlay(app: AppHandle, song: Option<Song>) -> Result<String, String> {
    write(&app, song.as_ref()).map(|page| page.display().to_string())
}

/// Asks for a GIF and copies it next to the page, as `GIF_NAME`. Returns whether one was chosen.
#[tauri::command(async)]
pub fn choose_overlay_gif(window: tauri::WebviewWindow) -> Result<bool, String> {
    let Some(file) = window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("GIF", &["gif"])
        .blocking_pick_file()
    else {
        return Ok(false);
    };

    let path = file.into_path().map_err(|e| e.to_string())?;
    let size = fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if size > MAX_GIF_BYTES {
        return Err("Choose a GIF of at most 20 MB.".into());
    }
    let contents = fs::read(&path).map_err(|e| e.to_string())?;
    if !contents.starts_with(b"GIF8") {
        return Err("This file is not a GIF.".into());
    }
    let folder = folder(window.app_handle())?;
    fs::write(folder.join(GIF_NAME), contents).map_err(|e| e.to_string())?;
    remove_paced_gifs(&folder);
    Ok(true)
}

/// Returns the chosen GIF for the preview in the app.
#[tauri::command(async)]
pub fn load_overlay_gif(app: AppHandle) -> Result<Response, String> {
    fs::read(folder(&app)?.join(GIF_NAME))
        .map(Response::new)
        .map_err(|e| e.to_string())
}

pub fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("overlay");
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    Ok(folder)
}

/// Returns the name of a copy that plays at this speed. Without one, the GIF keeps its own speed.
fn gif_with_speed(folder: &Path, speed: f64) -> Option<String> {
    let percent = (speed * 100.0).round();
    if percent == 100.0 {
        return None;
    }
    let name = format!("{PACED_GIF_PREFIX}{percent}.gif");
    let path = folder.join(&name);
    if !path.exists() {
        let gif = fs::read(folder.join(GIF_NAME)).ok()?;
        let paced = crate::gif::with_speed(&gif, percent / 100.0)?;
        remove_paced_gifs(folder);
        fs::write(path, paced).ok()?;
    }
    Some(name)
}

fn remove_paced_gifs(folder: &Path) {
    for file in fs::read_dir(folder).into_iter().flatten().flatten() {
        if file
            .file_name()
            .to_string_lossy()
            .starts_with(PACED_GIF_PREFIX)
        {
            let _ = fs::remove_file(file.path());
        }
    }
}

pub fn write(app: &AppHandle, song: Option<&Song>) -> Result<PathBuf, String> {
    let folder = folder(app)?;

    // The app imports render.js as a module, which OBS cannot load from a local file.
    let html = PAGE.replace(
        "/* render.js */",
        &RENDER.replace("export function", "function"),
    );
    let mut hasher = DefaultHasher::new();
    html.hash(&mut hasher);
    let version = format!("{:x}", hasher.finish());
    let html = html.replace("__VERSION__", &version);

    // Written before now-playing.js, whose version makes an open page reload.
    let page = folder.join("overlay.html");
    if fs::read_to_string(&page).ok().as_deref() != Some(html.as_str()) {
        fs::write(&page, &html).map_err(|e| e.to_string())?;
    }

    // JSON is also valid JavaScript, so titles cannot break out of it.
    let mut song = serde_json::to_value(song).map_err(|e| e.to_string())?;
    if let Some(name) = song["gif"]
        .as_str()
        .and_then(|gif| gif.strip_prefix(GIF_NAME))
        .zip(song["gifSpeed"].as_f64())
        .and_then(|(version, speed)| Some(gif_with_speed(&folder, speed)? + version))
    {
        song["gif"] = name.into();
    }
    let json = song.to_string();
    fs::write(
        folder.join("now-playing.js"),
        format!("showSong({json}, \"{version}\");\n"),
    )
    .map_err(|e| e.to_string())?;
    Ok(page)
}
