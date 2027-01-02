//! Passes the strength of the beat to the overlay as a script. OBS does not let the page connect to the
//! app.

use std::fs::{File, OpenOptions};
use std::io::{Seek, Write};
use std::os::windows::fs::OpenOptionsExt;
use std::path::Path;
use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_TEMPORARY;

pub struct LevelFile(File);

impl LevelFile {
    pub fn create(path: &Path) -> std::io::Result<Self> {
        // Windows keeps temporary files in memory if it can, rather than writing each change to
        // the disk.
        let file = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .attributes(FILE_ATTRIBUTE_TEMPORARY.0)
            .open(path)?;
        let mut file = Self(file);
        file.write(0.0)?;
        Ok(file)
    }

    /// The text always has the same length, so the page never reads a cut off script.
    pub fn write(&mut self, level: f64) -> std::io::Result<()> {
        self.0.rewind()?;
        self.0
            .write_all(format!("showLevel({level:.2});\n").as_bytes())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_the_level_while_others_read_it() {
        let path = std::env::temp_dir().join(format!("level-test-{}.js", std::process::id()));
        let mut file = LevelFile::create(&path).unwrap();
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            "showLevel(0.00);\n"
        );
        file.write(0.756).unwrap();
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            "showLevel(0.76);\n"
        );
        drop(file);
        std::fs::remove_file(path).unwrap();
    }
}
