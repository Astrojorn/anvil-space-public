use std::ffi::OsStr;
use std::fs;
use std::path::Path;

use serde::Serialize;

use crate::{Result, Workspace};

#[derive(Debug, Default, Serialize)]
pub struct WorkspaceStorage {
    bytes: u64,
    files: u64,
    folders: u64,
    spaces: u64,
    media_bytes: u64,
    trash_bytes: u64,
    skipped: u64,
}

impl Workspace {
    pub fn storage(&self) -> Result<WorkspaceStorage> {
        let root = self.root();
        let mut stats = WorkspaceStorage::default();
        let mut directories = vec![fs::read_dir(root)?];
        while let Some(directory) = directories.last_mut() {
            let Some(entry) = directory.next() else {
                directories.pop();
                continue;
            };
            let Ok(entry) = entry else {
                stats.skipped += 1;
                continue;
            };
            let Ok(info) = entry.metadata() else {
                stats.skipped += 1;
                continue;
            };
            if is_redirect(&info) {
                stats.skipped += 1;
                continue;
            }
            let path = entry.path();
            if info.is_dir() {
                stats.folders += 1;
                match fs::read_dir(path) {
                    Ok(children) => directories.push(children),
                    Err(_) => stats.skipped += 1,
                }
            } else if info.is_file() {
                stats.count_file(&path, root, info.len());
            }
        }
        Ok(stats)
    }
}

impl WorkspaceStorage {
    fn count_file(&mut self, path: &Path, root: &Path, bytes: u64) {
        self.files += 1;
        self.bytes = self.bytes.saturating_add(bytes);
        let Ok(relative) = path.strip_prefix(root) else {
            return;
        };
        if relative.starts_with(".trash") {
            self.trash_bytes = self.trash_bytes.saturating_add(bytes);
        } else if relative.starts_with(".tela/media")
            || relative.parent().and_then(Path::file_name) == Some(OsStr::new("assets"))
        {
            self.media_bytes = self.media_bytes.saturating_add(bytes);
        } else if relative.file_name() == Some(OsStr::new("board.md"))
            && !relative.starts_with(".tela")
            && !relative.starts_with("plugins")
        {
            self.spaces += 1;
        }
    }
}

fn is_redirect(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        metadata.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        metadata.is_symlink()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn totals_include_media_and_trash_without_counting_archived_spaces() {
        let directory = tempfile::tempdir().unwrap();
        let ws = Workspace::open(directory.path()).unwrap();
        for (path, content) in [
            ("board.md", "root"),
            ("space/board.md", "space"),
            ("space/assets/old.png", "asset"),
            (".tela/media/ab/photo.webp", "media"),
            (".trash/archive/board.md", "trash"),
            ("plugins/sample/board.md", "plugin"),
        ] {
            ws.write_text(path, content).unwrap();
        }
        let stats = ws.storage().unwrap();
        assert_eq!(stats.bytes, 30);
        assert_eq!(stats.files, 6);
        assert_eq!(stats.spaces, 2);
        assert_eq!(stats.media_bytes, 10);
        assert_eq!(stats.trash_bytes, 5);
        assert_eq!(stats.skipped, 0);
    }
}
