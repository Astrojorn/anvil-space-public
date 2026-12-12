use std::collections::HashSet;
use std::fs::File;
use std::io::{self, Seek, Write};
use std::path::{Component, Path};

use serde::Deserialize;
use zip::write::SimpleFileOptions;

use crate::Workspace;

#[derive(Deserialize)]
pub struct ExportEntry {
    name: String,
    source: Option<String>,
    text: Option<String>,
}

impl Workspace {
    pub fn write_page_package(
        &self,
        output: impl Write + Seek,
        entries: Vec<ExportEntry>,
    ) -> Result<(), String> {
        let mut zip = zip::ZipWriter::new(output);
        let mut names = HashSet::new();
        for entry in entries {
            if entry.name.is_empty()
                || entry.name.contains(['\\', ':', '\0'])
                || Path::new(&entry.name)
                    .components()
                    .any(|part| !matches!(part, Component::Normal(_)))
                || !names.insert(entry.name.clone())
            {
                return Err(format!("Nome inválido no pacote: {}", entry.name));
            }
            let options =
                SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
            zip.start_file(&entry.name, options)
                .map_err(|error| error.to_string())?;
            match (entry.source, entry.text) {
                (Some(source), None) => {
                    let path = self.resolve(&source).map_err(|error| error.to_string())?;
                    let mut file = File::open(path).map_err(|error| error.to_string())?;
                    io::copy(&mut file, &mut zip).map_err(|error| error.to_string())?;
                }
                (None, Some(text)) => zip
                    .write_all(text.as_bytes())
                    .map_err(|error| error.to_string())?,
                _ => return Err("Entrada inválida no pacote.".into()),
            }
        }
        zip.finish().map_err(|error| error.to_string())?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Read};

    #[test]
    fn portable_package_contains_board_and_original_bytes() {
        let directory = tempfile::tempdir().unwrap();
        let workspace = Workspace::open(directory.path()).unwrap();
        workspace
            .write_bytes(".tela/media/sample.png", b"original")
            .unwrap();
        let mut output = Cursor::new(Vec::new());
        workspace
            .write_page_package(
                &mut output,
                vec![
                    ExportEntry {
                        name: "board.md".into(),
                        source: None,
                        text: Some("# Página".into()),
                    },
                    ExportEntry {
                        name: ".tela/media/sample.png".into(),
                        source: Some(".tela/media/sample.png".into()),
                        text: None,
                    },
                ],
            )
            .unwrap();
        let mut zip = zip::ZipArchive::new(output).unwrap();
        let mut data = Vec::new();
        zip.by_name(".tela/media/sample.png")
            .unwrap()
            .read_to_end(&mut data)
            .unwrap();
        assert_eq!(data, b"original");
        assert!(zip.by_name("board.md").is_ok());
    }
}
