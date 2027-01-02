//! Listens to what the player plays, so that the GIF in the overlay can dance to it. Nothing is
//! recorded. The player itself is a YouTube page whose sound the app cannot read.

mod capture;
mod hits;
mod level_file;
mod tempo;

use hits::Hits;
use level_file::LevelFile;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::mpsc::{channel, Receiver, Sender, TryRecvError};
use tauri::{AppHandle, Emitter};
use tempo::TempoFinder;

const SAMPLE_RATE: u32 = 48_000;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayingSong {
    video_id: String,
    /// Off for songs whose tempo is already known.
    find_tempo: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SongTempo {
    video_id: String,
    bpm: f64,
}

struct Target {
    process_id: u32,
    song: PlayingSong,
}

pub struct Sound {
    targets: Sender<Option<Target>>,
}

/// Writes the levels to `level_path`.
pub fn start(app: AppHandle, level_path: &Path) -> std::io::Result<Sound> {
    let level_file = LevelFile::create(level_path)?;
    let (targets, receiver) = channel();
    std::thread::spawn(move || follow_targets(&app, &receiver, level_file));
    Ok(Sound { targets })
}

impl Sound {
    /// Listens to the song that is playing, or stops listening.
    pub fn follow(
        &self,
        window: &tauri::WebviewWindow,
        song: Option<PlayingSong>,
    ) -> tauri::Result<()> {
        let targets = self.targets.clone();
        window.with_webview(move |webview| {
            // The sound comes from the browser's processes, which Windows does not count as
            // children of the app.
            let mut process_id = 0;
            // SAFETY: called on the thread that owns the webview.
            let found = unsafe {
                webview
                    .controller()
                    .CoreWebView2()
                    .and_then(|core| core.BrowserProcessId(&mut process_id))
            };
            if let Err(error) = found {
                log::warn!("could not find the browser process: {error}");
            }
            let song = song.filter(|_| process_id != 0);
            let _ = targets.send(song.map(|song| Target { process_id, song }));
        })
    }
}

fn follow_targets(app: &AppHandle, targets: &Receiver<Option<Target>>, mut level_file: LevelFile) {
    let mut next = targets.recv();
    while let Ok(target) = next {
        let Some(Target { process_id, song }) = target else {
            next = targets.recv();
            continue;
        };

        let mut tempo_finder = TempoFinder::new();
        let mut hits = Hits::new();
        let mut find_tempo = song.find_tempo;
        let mut change = None;
        let result = capture::listen(process_id, |samples| {
            for sample in samples {
                tempo_finder.push(*sample);
                if let Some(level) = hits.push(*sample) {
                    let _ = level_file.write(level);
                }
            }
            if find_tempo {
                if let Some(bpm) = tempo_finder.tempo() {
                    find_tempo = false;
                    let video_id = song.video_id.clone();
                    let _ = app.emit("song-tempo", SongTempo { video_id, bpm });
                }
            }
            change = match targets.try_recv() {
                Ok(target) => Some(Ok(target)),
                Err(TryRecvError::Empty) => None,
                Err(TryRecvError::Disconnected) => Some(Err(std::sync::mpsc::RecvError)),
            };
            change.is_none()
        });
        let _ = level_file.write(0.0);
        if let Err(error) = result {
            // The GIF then dances at its normal speed.
            log::warn!("could not listen to the player: {error}");
        }
        next = change.unwrap_or_else(|| targets.recv());
    }
}
