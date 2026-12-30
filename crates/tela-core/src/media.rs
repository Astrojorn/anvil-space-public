use std::collections::HashSet;
use std::fs;
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

use image::{
    codecs::png::PngEncoder, DynamicImage, ImageDecoder, ImageEncoder, ImageFormat, ImageReader,
    Limits,
};
use jxl_oxide::integration::JxlDecoder;
use regex::Regex;
use sha2::{Digest, Sha256};

use crate::{Error, Result, Workspace, READ_MAX_FILE};

const MIN_POSTER_BYTES: u64 = 1024 * 1024;
const POSTER_BUDGET: u64 = 48 * 1024 * 1024;
static MEDIA_REF: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"media:[a-f0-9]{64}\.[a-z0-9]{1,8}\b").unwrap());

pub(crate) fn media_path(reference: &str) -> Option<String> {
    let matched = MEDIA_REF.find(reference)?;
    if matched.as_str() != reference {
        return None;
    }
    let filename = reference.strip_prefix("media:")?;
    Some(format!(".tela/media/{}/{filename}", &filename[..2]))
}

pub fn audio_mime(reference: &str) -> Option<&'static str> {
    Some(match reference.rsplit_once('.')?.1 {
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "webm" => "audio/webm",
        "flac" => "audio/flac",
        _ => return None,
    })
}

impl Workspace {
    pub fn read_audio(&self, reference: &str) -> Result<Vec<u8>> {
        const MAX_AUDIO_BYTES: u64 = 24 * 1024 * 1024;
        let path = media_path(reference)
            .filter(|_| audio_mime(reference).is_some())
            .ok_or_else(|| Error::InvalidPath("referência de áudio".into()))?;
        let mut file = fs::File::open(self.resolve(&path)?)?.take(MAX_AUDIO_BYTES + 1);
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)?;
        if bytes.len() as u64 > MAX_AUDIO_BYTES {
            return Err(Error::TooLarge("áudio".into()));
        }
        Ok(bytes)
    }
    pub fn list_media(&self) -> Result<Vec<String>> {
        let base = ".tela/media";
        if self.stat(base)?.is_none() {
            return Ok(Vec::new());
        }
        let mut refs = Vec::new();
        for bucket in self
            .list(base)?
            .into_iter()
            .filter(|entry| entry.is_dir && entry.name.len() == 2)
        {
            let dir = format!("{base}/{}", bucket.name);
            for entry in self.list(&dir)?.into_iter().filter(|entry| !entry.is_dir) {
                let reference = format!("media:{}", entry.name);
                if media_path(&reference)
                    .is_some_and(|path| path == format!("{dir}/{}", entry.name))
                {
                    refs.push(reference);
                }
            }
        }
        Ok(refs)
    }

    pub fn put_media(&self, bytes: &[u8], extension: &str) -> Result<String> {
        self.put_media_checked(bytes, extension, None)
    }

    pub fn put_media_checked(
        &self,
        bytes: &[u8],
        extension: &str,
        expected: Option<&str>,
    ) -> Result<String> {
        if extension.is_empty()
            || extension.len() > 8
            || !extension
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
        {
            return Err(Error::InvalidPath(extension.into()));
        }
        if bytes.len() as u64 > READ_MAX_FILE {
            return Err(Error::TooLarge("mídia".into()));
        }
        let reference = format!("media:{:x}.{extension}", Sha256::digest(bytes));
        if expected.is_some_and(|expected| expected != reference) {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "Uma mídia do código chegou corrompida.",
            )
            .into());
        }
        let path = media_path(&reference).expect("referência gerada pelo hash");
        if self.stat(&path)?.is_none() {
            self.write_bytes(&path, bytes)?;
        }
        Ok(reference)
    }

    pub fn collect_media(&self, candidates: &[String], retained: &[String]) -> Result<usize> {
        if candidates.is_empty() {
            return Ok(0);
        }
        let mut expanded = HashSet::new();
        let mut retired = candidates.to_vec();
        while let Some(reference) = retired.pop() {
            if !expanded.insert(reference.clone()) || !reference.ends_with(".json") {
                continue;
            }
            let Some(path) = media_path(&reference) else {
                continue;
            };
            match self.read_text(&path) {
                Ok(json) => retired.extend(
                    MEDIA_REF
                        .find_iter(&json)
                        .map(|matched| matched.as_str().to_owned()),
                ),
                Err(Error::NotFound(_)) => (),
                Err(error) => return Err(error),
            }
        }
        let mut pending = retained.to_vec();
        let mut directories = vec![self.root().to_path_buf()];
        let scratchpad = self.resolve(".tela/scratchpad")?;
        if scratchpad.is_dir() {
            directories.push(scratchpad);
        }
        while let Some(dir) = directories.pop() {
            for entry in fs::read_dir(dir)? {
                let entry = entry?;
                let kind = entry.file_type()?;
                let path = entry.path();
                if kind.is_dir() {
                    if !matches!(entry.file_name().to_str(), Some(".tela" | ".git")) {
                        directories.push(path);
                    }
                } else if kind.is_file()
                    && path
                        .extension()
                        .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
                {
                    let bytes = fs::read(path)?;
                    // Mesmo um arquivo externo com codificação inválida pode conter referências ASCII.
                    let text = String::from_utf8_lossy(&bytes);
                    pending.extend(
                        MEDIA_REF
                            .find_iter(&text)
                            .map(|matched| matched.as_str().to_owned()),
                    );
                }
            }
        }
        let mut live = HashSet::new();
        while let Some(reference) = pending.pop() {
            if !live.insert(reference.clone()) || !reference.ends_with(".json") {
                continue;
            }
            let Some(path) = media_path(&reference) else {
                continue;
            };
            match self.read_text(&path) {
                Ok(json) => pending.extend(
                    MEDIA_REF
                        .find_iter(&json)
                        .map(|matched| matched.as_str().to_owned()),
                ),
                Err(Error::NotFound(_)) => (),
                Err(error) => return Err(error),
            }
        }
        let mut removed = 0;
        for reference in expanded {
            if live.contains(&reference) {
                continue;
            }
            if let Some(path) = media_path(&reference) {
                if self.stat(&path)?.is_some() {
                    self.remove_file(&path)?;
                    removed += 1;
                }
            }
        }
        Ok(removed)
    }

    pub fn media_poster(&self, path: &str) -> Result<Vec<u8>> {
        let Some(stat) = self.stat(path)? else {
            return Ok(Vec::new());
        };
        if stat.is_dir || stat.size < MIN_POSTER_BYTES || stat.size > READ_MAX_FILE {
            return Ok(Vec::new());
        }
        let key = if path.starts_with(".tela/media/") {
            self.resolve(path)?
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned()
        } else {
            format!(
                "{:x}",
                Sha256::digest(format!("{path}\0{}\0{}", stat.size, stat.mtime))
            )
        };
        let cache = format!(".tela/cache/posters/v1-{key}.png");
        if let Ok(bytes) = self.read_bytes(&cache) {
            return Ok(bytes);
        }
        let original = self.read_bytes(path)?;
        let Some(poster) = make_poster(&original) else {
            return Ok(Vec::new());
        };
        self.write_bytes(&cache, &poster)?;
        self.prune_image_cache(&cache)?;
        Ok(poster)
    }

    pub fn read_display_image(&self, path: &str) -> Result<Vec<u8>> {
        if !Path::new(path)
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("jxl"))
        {
            return self.read_bytes(path);
        }
        let stat = self
            .stat(path)?
            .ok_or_else(|| Error::NotFound(path.into()))?;
        let key = Sha256::digest(format!("{path}\0{}\0{}", stat.size, stat.mtime));
        let cache = format!(".tela/cache/jpeg-xl/v1-{key:x}.png");
        if let Ok(bytes) = self.read_bytes(&cache) {
            return Ok(bytes);
        }
        let bytes = decode_jpeg_xl(&self.read_bytes(path)?).map_err(Error::Image)?;
        if bytes.len() as u64 <= POSTER_BUDGET && self.write_bytes(&cache, &bytes).is_ok() {
            let _ = self.prune_image_cache(&cache);
        }
        Ok(bytes)
    }

    fn prune_image_cache(&self, current: &str) -> Result<()> {
        let keep = self.resolve(current)?;
        let directory = keep.parent().unwrap_or(Path::new("."));
        let mut files: Vec<(PathBuf, fs::Metadata)> = fs::read_dir(directory)?
            .filter_map(|entry| {
                let entry = entry.ok()?;
                let metadata = entry.metadata().ok()?;
                (metadata.is_file() && entry.path().extension().is_some_and(|ext| ext == "png"))
                    .then(|| (entry.path(), metadata))
            })
            .collect();
        let mut bytes: u64 = files.iter().map(|(_, meta)| meta.len()).sum();
        files.sort_by_key(|(_, meta)| meta.modified().ok());
        for (file, meta) in files {
            if bytes <= POSTER_BUDGET {
                break;
            }
            if file != keep && fs::remove_file(file).is_ok() {
                bytes -= meta.len();
            }
        }
        Ok(())
    }
}

fn decode_jpeg_xl(bytes: &[u8]) -> image::ImageResult<Vec<u8>> {
    let mut decoder = JxlDecoder::new(bytes)?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(256 * 1024 * 1024);
    decoder.set_limits(limits)?;
    let profile = decoder.icc_profile()?;
    let orientation = decoder.orientation()?;
    let mut image = DynamicImage::from_decoder(decoder)?;
    if matches!(
        image,
        DynamicImage::ImageRgb32F(_) | DynamicImage::ImageRgba32F(_)
    ) {
        image = DynamicImage::ImageRgba16(image.into_rgba16());
    }
    image.apply_orientation(orientation);
    let mut output = Vec::new();
    let mut encoder = PngEncoder::new(&mut output);
    if let Some(profile) = profile {
        encoder
            .set_icc_profile(profile)
            .map_err(image::ImageError::Unsupported)?;
    }
    image.write_with_encoder(encoder)?;
    Ok(output)
}

fn make_poster(bytes: &[u8]) -> Option<Vec<u8>> {
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(96 * 1024 * 1024);
    reader.limits(limits);
    let decoder = reader.into_decoder().ok()?;
    let (width, height) = decoder.dimensions();
    if u64::from(width) * u64::from(height) > 24 * 1024 * 1024 {
        return None;
    }
    let image = DynamicImage::from_decoder(decoder)
        .ok()?
        .thumbnail(960, 640);
    let mut output = Cursor::new(Vec::new());
    image.write_to(&mut output, ImageFormat::Png).ok()?;
    Some(output.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::prelude::{Engine, BASE64_STANDARD};

    #[test]
    fn jpeg_xl_display_is_cached_without_replacing_the_original() {
        let sample = BASE64_STANDARD
            .decode(concat!(
                "/woN0gATiAIAPAG1nyAAABUqo4wbvJzr+fJDh8W0jesMbbVtYQljs70wSAiAC8gTGRnj",
                "NY4FAQAP0dBCE8LbbWNgbgCQMU3MqILCEEIIHM0T8mDAXfiHtpIE"
            ))
            .unwrap();
        let directory = tempfile::tempdir().unwrap();
        let workspace = Workspace::open(directory.path()).unwrap();
        let reference = workspace.put_media(&sample, "jxl").unwrap();
        let path = media_path(&reference).unwrap();
        let png = workspace.read_display_image(&path).unwrap();
        assert_eq!(image::guess_format(&png).unwrap(), ImageFormat::Png);
        let image = image::load_from_memory(&png).unwrap();
        assert_eq!((image.width(), image.height()), (80, 56));
        assert_eq!(workspace.read_bytes(&path).unwrap(), sample);
        assert_eq!(workspace.read_display_image(&path).unwrap(), png);
        assert_eq!(workspace.list(".tela/cache/jpeg-xl").unwrap().len(), 1);

        workspace
            .write_bytes("assets/broken.JXL", b"bad image")
            .unwrap();
        assert!(matches!(
            workspace.read_display_image("assets/broken.JXL"),
            Err(Error::Image(_))
        ));
    }

    #[test]
    fn media_is_shared_and_collected_only_after_the_last_reference() {
        let directory = tempfile::tempdir().unwrap();
        let workspace = Workspace::open(directory.path()).unwrap();
        let image = workspace.put_media(b"thumbnail", "jpg").unwrap();
        assert_eq!(image, workspace.put_media(b"thumbnail", "jpg").unwrap());
        let preview = workspace
            .put_media(format!(r#"{{"image":"{image}"}}"#).as_bytes(), "json")
            .unwrap();
        assert_eq!(workspace.list_media().unwrap().len(), 2);
        workspace
            .write_text(".trash/objetos_x/entry.md", &preview)
            .unwrap();
        assert_eq!(workspace.collect_media(&[preview.clone()], &[]).unwrap(), 0);
        workspace.remove_file(".trash/objetos_x/entry.md").unwrap();
        assert_eq!(workspace.collect_media(&[preview], &[]).unwrap(), 2);
        assert!(workspace.list_media().unwrap().is_empty());
    }

    #[test]
    fn scratchpad_keeps_media_after_source_card_is_removed() {
        let directory = tempfile::tempdir().unwrap();
        let workspace = Workspace::open(directory.path()).unwrap();
        let image = workspace.put_media(b"saved model", "jpg").unwrap();
        workspace
            .write_text(".tela/scratchpad/modelo_abcdefgh/board.md", &image)
            .unwrap();
        assert_eq!(workspace.collect_media(&[image.clone()], &[]).unwrap(), 0);
        workspace
            .remove_file(".tela/scratchpad/modelo_abcdefgh/board.md")
            .unwrap();
        assert_eq!(workspace.collect_media(&[image], &[]).unwrap(), 1);
    }

    #[test]
    fn cached_poster_is_smaller_than_a_large_original() {
        let mut bytes = Cursor::new(Vec::new());
        DynamicImage::new_rgb8(1600, 1200)
            .write_to(&mut bytes, ImageFormat::Png)
            .unwrap();
        let poster = make_poster(bytes.get_ref()).unwrap();
        assert_eq!(image::load_from_memory(&poster).unwrap().width(), 853);
        assert!(make_poster(b"not an image").is_none());
    }
}
