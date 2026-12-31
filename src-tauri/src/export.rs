use std::fs;
use tauri_plugin_dialog::DialogExt;

/// Asks where to save an exported playlist. Returns the chosen path, or nothing when the
/// user cancels.
#[tauri::command(async)]
pub fn save_export(
    window: tauri::WebviewWindow,
    file_name: String,
    contents: String,
) -> Result<Option<String>, String> {
    let Some(file) = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_file_name(file_name)
        .add_filter("Playlist", &["json"])
        .blocking_save_file()
    else {
        return Ok(None);
    };

    let path = file.into_path().map_err(|e| e.to_string())?;
    fs::write(&path, contents).map_err(|e| e.to_string())?;
    Ok(Some(path.display().to_string()))
}
