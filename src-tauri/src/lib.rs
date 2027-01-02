mod export;
mod gif;
mod overlay;
#[cfg(windows)]
mod sound;
mod twitch_token;
mod ytdlp;

use std::fs;
use std::path::PathBuf;
use tauri::{Emitter, Manager, RunEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut, ShortcutState};

/// Older builds installed a service worker that serves the assets of the version
/// that installed it, and relying on it to update itself left it in place on some
/// profiles. This runs before the page's own scripts, so it also works when the
/// page itself is an outdated copy.
const REMOVE_SERVICE_WORKERS: &str = r#"
// WebView2 also runs this in subframes; leave the YouTube player alone.
if (window === window.top) navigator.serviceWorker?.getRegistrations().then(async (registrations) => {
  if (registrations.length === 0) return;
  const wasControlled = navigator.serviceWorker.controller !== null;
  await Promise.all(registrations.map((registration) => registration.unregister()));
  const cacheNames = await caches.keys();
  await Promise.all(cacheNames.map((name) => caches.delete(name)));
  if (wasControlled) location.reload();
});
"#;

#[tauri::command]
fn log_info(message: String) {
    log::info!("{message}");
}

#[tauri::command]
fn write_now_playing(title: String, path: Option<String>) -> Result<(), String> {
    // one line, trimmed
    let clean = title.split_whitespace().collect::<Vec<_>>().join(" ");

    let out_path: PathBuf = if let Some(p) = path {
        PathBuf::from(p)
    } else {
        PathBuf::from("current_song.txt")
    };

    fs::write(&out_path, format!("{clean}\n")).map_err(|e| e.to_string())?;
    Ok(())
}

/// Makes the overlay follow the sound of a song, or stops that. Only Windows can do this.
#[cfg(windows)]
#[tauri::command]
fn follow_sound(
    window: tauri::WebviewWindow,
    song: Option<sound::PlayingSong>,
) -> Result<(), String> {
    match window.try_state::<sound::Sound>() {
        Some(sound) => sound.follow(&window, song).map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

#[cfg(not(windows))]
#[tauri::command]
fn follow_sound() {}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let global_shortcuts = tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }

            let emit_result = match shortcut.key {
                Code::MediaTrackNext => app.emit("global-media-next", ()),
                Code::MediaTrackPrevious => app.emit("global-media-previous", ()),
                Code::MediaPlayPause => app.emit("global-media-play-pause", ()),
                _ => Ok(()),
            };

            if let Err(error) = emit_result {
                eprintln!("failed to emit global media shortcut event: {error}");
            }
        })
        .build();

    let mut builder = tauri::Builder::default();
    // Two windows would overwrite each other's saved queue. Development builds may still run
    // next to the installed app. This plugin has to be registered first.
    if !cfg!(debug_assertions) {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }));
    }

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_log::Builder::new().build())
        .plugin(global_shortcuts)
        .plugin(
            tauri::plugin::Builder::<_, ()>::new("remove-service-workers")
                .js_init_script(REMOVE_SERVICE_WORKERS)
                .build(),
        )
        .setup(|app| {
            // Another program may already own a media key; the app works without it.
            for key in [
                Code::MediaTrackNext,
                Code::MediaTrackPrevious,
                Code::MediaPlayPause,
            ] {
                if let Err(error) = app.global_shortcut().register(Shortcut::new(None, key)) {
                    log::warn!("media key {key} is unavailable: {error}");
                }
            }

            #[cfg(windows)]
            {
                let level_path = overlay::folder(app.handle())?.join("level.js");
                match sound::start(app.handle().clone(), &level_path) {
                    Ok(sound) => {
                        app.manage(sound);
                    }
                    Err(error) => log::warn!("the overlay cannot follow the sound: {error}"),
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            write_now_playing,
            log_info,
            follow_sound,
            export::save_export,
            overlay::update_overlay,
            overlay::choose_overlay_gif,
            overlay::load_overlay_gif,
            ytdlp::fetch_playlist,
            ytdlp::look_up_video,
            ytdlp::search_song,
            twitch_token::load_twitch_token,
            twitch_token::save_twitch_token
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // Otherwise OBS would keep showing the last song.
            if let RunEvent::Exit = event {
                let _ = overlay::write(app, None);
            }
        });
}
