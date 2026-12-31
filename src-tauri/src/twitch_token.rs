//! Keeps the Twitch OAuth token in the operating system's credential store.

use keyring::{Entry, Error};

const ACCOUNT: &str = "twitch-oauth-token";

#[tauri::command(async)]
pub fn load_twitch_token(app: tauri::AppHandle) -> Result<Option<String>, String> {
    load(&app.config().identifier).map_err(|e| e.to_string())
}

/// An empty token removes the stored one.
#[tauri::command(async)]
pub fn save_twitch_token(app: tauri::AppHandle, token: String) -> Result<(), String> {
    save(&app.config().identifier, &token).map_err(|e| e.to_string())
}

fn load(service: &str) -> Result<Option<String>, Error> {
    match Entry::new(service, ACCOUNT)?.get_password() {
        Ok(token) => Ok(Some(token)),
        Err(Error::NoEntry) => Ok(None),
        Err(error) => Err(error),
    }
}

fn save(service: &str, token: &str) -> Result<(), Error> {
    let entry = Entry::new(service, ACCOUNT)?;
    if !token.is_empty() {
        return entry.set_password(token);
    }
    match entry.delete_credential() {
        Err(Error::NoEntry) => Ok(()),
        result => result,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Headless Linux machines have no credential store.
    #[cfg(not(target_os = "linux"))]
    #[test]
    fn stores_replaces_and_removes_the_token() {
        let service = "com.lingo.yt-playlist-shuffler.test";
        save(service, "first").unwrap();
        save(service, "second").unwrap();
        assert_eq!(load(service).unwrap().as_deref(), Some("second"));
        save(service, "").unwrap();
        assert_eq!(load(service).unwrap(), None);
        save(service, "").unwrap();
    }
}
