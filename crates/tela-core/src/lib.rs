//! tela-core — camada de arquivos do Tela.
//!
//! Tudo o que o app grava vive dentro de uma pasta (o "workspace").
//! Este crate garante que nenhum caminho escape dessa pasta, que toda
//! escrita seja atômica e que "apagar" signifique mover para `.trash/`.
//!
//! Não depende de Tauri: pode ser testado com `cargo test -p tela-core`.

use std::fmt;
use std::fs;
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;

pub mod backup;
mod backup_crypto;
mod bookmark;
mod export;
mod graph;
mod graph_spatial;
pub mod mcp;
mod media;
pub mod spell;
mod storage;
mod workspace_mutation;
pub use bookmark::{fetch_bookmark, fetch_bookmark_icon, BookmarkPreview};
pub use export::ExportEntry;
pub use graph::{GraphOptions, WorkspaceGraph};
pub use storage::WorkspaceStorage;

/// Limite de tamanho de arquivo lido pela busca (8 MiB).
const SEARCH_MAX_FILE: u64 = 8 * 1024 * 1024;
/// Limite de arquivo aceito por read_text / read_base64 (64 MiB).
const READ_MAX_FILE: u64 = 64 * 1024 * 1024;

#[derive(Debug)]
pub enum Error {
    Io(io::Error),
    InvalidPath(String),
    NotFound(String),
    TooLarge(String),
    Base64(String),
    Image(image::ImageError),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Io(e) => write!(f, "erro de E/S: {e}"),
            Error::InvalidPath(p) => write!(f, "caminho inválido: {p}"),
            Error::NotFound(p) => write!(f, "não encontrado: {p}"),
            Error::TooLarge(p) => write!(f, "arquivo grande demais: {p}"),
            Error::Base64(e) => write!(f, "base64 inválido: {e}"),
            Error::Image(e) => write!(f, "imagem inválida ou não suportada: {e}"),
        }
    }
}

impl std::error::Error for Error {}

impl From<io::Error> for Error {
    fn from(e: io::Error) -> Self {
        if e.kind() == io::ErrorKind::NotFound {
            Error::NotFound(e.to_string())
        } else {
            Error::Io(e)
        }
    }
}

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Entry {
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    /// milissegundos desde a época Unix
    pub mtime: u64,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Stat {
    pub is_dir: bool,
    pub size: u64,
    pub mtime: u64,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Hit {
    pub path: String,
    pub line: usize,
    pub text: String,
    #[serde(rename = "cardId", skip_serializing_if = "Option::is_none")]
    pub card_id: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub context: Vec<String>,
}

mod block_search;
mod search_index;
pub use block_search::BlockFilter;

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SearchKind {
    Page,
    Document,
    Log,
    Other,
}

#[derive(Default, serde::Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SearchOptions {
    pub kind: Option<SearchKind>,
    pub page: Option<String>,
    pub descendants: bool,
    pub block: Option<BlockFilter>,
    pub contextual: bool,
    pub suggestions: bool,
}

fn search_location(path: &str) -> (SearchKind, &str) {
    let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
    if dir == "logs" || dir.starts_with("logs/") {
        (SearchKind::Log, dir)
    } else if name == "board.md" {
        (SearchKind::Page, dir)
    } else if dir == "topics"
        && name
            .strip_prefix("topic_")
            .and_then(|value| value.strip_suffix(".md"))
            .is_some_and(|id| {
                id.len() == 8
                    && id
                        .bytes()
                        .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
            })
    {
        (SearchKind::Document, dir)
    } else if dir == "docs" {
        (SearchKind::Document, "")
    } else if let Some(owner) = dir.strip_suffix("/docs") {
        (SearchKind::Document, owner)
    } else {
        (SearchKind::Other, dir)
    }
}

fn is_synced_directory(name: &str) -> bool {
    name.strip_prefix(".sync_").is_some_and(|id| {
        id.len() == 8
            && id
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
    })
}

/// Uma pasta de trabalho. Todos os caminhos recebidos são *relativos* a ela.
#[derive(Debug, Clone)]
pub struct Workspace {
    root: PathBuf,
    search_cache: std::sync::Arc<std::sync::Mutex<search_index::Cache>>,
}

fn mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

impl Workspace {
    /// Abre (e cria, se preciso) a pasta do workspace.
    pub fn open(root: impl AsRef<Path>) -> Result<Self> {
        fs::create_dir_all(root.as_ref())?;
        let root = fs::canonicalize(root.as_ref())?;
        Ok(Self {
            root,
            search_cache: Default::default(),
        })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Valida um caminho relativo e devolve o caminho absoluto dentro do workspace.
    /// Rejeita: vazio com `..`, absolutos, prefixos de unidade, NUL, e escapes via symlink.
    fn resolve(&self, rel: &str) -> Result<PathBuf> {
        if rel.contains('\0') {
            return Err(Error::InvalidPath(rel.into()));
        }
        let normalized = rel.replace('\\', "/");
        // Caminhos absolutos são sempre bug do chamador: falhar alto em vez de reinterpretar.
        if normalized.starts_with('/') {
            return Err(Error::InvalidPath(rel.into()));
        }
        let mut out = self.root.clone();
        for part in normalized.split('/') {
            match part {
                "" | "." => continue,
                ".." => return Err(Error::InvalidPath(rel.into())),
                p if p.contains(':') => return Err(Error::InvalidPath(rel.into())),
                p => out.push(p),
            }
        }
        // Garante que nada do caminho aponte para fora via symlink:
        // canonicaliza o ancestral existente mais profundo.
        let mut probe = out.clone();
        loop {
            if probe.exists() {
                let canon = fs::canonicalize(&probe)?;
                if !canon.starts_with(&self.root) {
                    return Err(Error::InvalidPath(rel.into()));
                }
                break;
            }
            if !probe.pop() || !probe.starts_with(&self.root) {
                break;
            }
        }
        // Defesa extra: nenhum componente pode ser absoluto/prefixo.
        for c in out
            .strip_prefix(&self.root)
            .unwrap_or(Path::new(""))
            .components()
        {
            if !matches!(c, Component::Normal(_)) {
                return Err(Error::InvalidPath(rel.into()));
            }
        }
        Ok(out)
    }

    pub fn read_text(&self, rel: &str) -> Result<String> {
        use std::io::Read as _;

        let file = fs::File::open(self.resolve(rel)?)?;
        let length = file.metadata()?.len();
        if length > READ_MAX_FILE {
            return Err(Error::TooLarge(rel.into()));
        }
        let mut bytes = Vec::with_capacity(length as usize);
        file.take(READ_MAX_FILE + 1).read_to_end(&mut bytes)?;
        if bytes.len() as u64 > READ_MAX_FILE {
            return Err(Error::TooLarge(rel.into()));
        }
        String::from_utf8(bytes)
            .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error).into())
    }

    /// Escrita atômica: grava em arquivo temporário vizinho e renomeia.
    pub fn write_text(&self, rel: &str, content: &str) -> Result<()> {
        if content.len() as u64 > READ_MAX_FILE {
            return Err(Error::TooLarge(rel.into()));
        }
        self.write_bytes(rel, content.as_bytes())
    }

    pub fn write_bytes(&self, rel: &str, data: &[u8]) -> Result<()> {
        self.write_file(rel, |file| file.write_all(data))
    }

    fn write_file(
        &self,
        rel: &str,
        write: impl FnOnce(&mut fs::File) -> io::Result<()>,
    ) -> Result<()> {
        self.stage_file(rel, true, write)
    }

    fn write_activity(&self, rel: &str, content: &str) -> Result<()> {
        // This transient UI signal may be lost on power failure. Keep atomic replacement.
        self.stage_file(rel, false, |f| f.write_all(content.as_bytes()))
    }

    fn stage_file(
        &self,
        rel: &str,
        durable: bool,
        write: impl FnOnce(&mut fs::File) -> io::Result<()>,
    ) -> Result<()> {
        let p = self.resolve(rel)?;
        if p == self.root {
            return Err(Error::InvalidPath(rel.into()));
        }
        let parent = p.parent().ok_or_else(|| Error::InvalidPath(rel.into()))?;
        fs::create_dir_all(parent)?;
        let mut staged = tempfile::Builder::new()
            .prefix(".tela-")
            .tempfile_in(parent)?;
        write(staged.as_file_mut())?;
        if durable {
            staged.as_file().sync_all()?;
        }
        staged.persist(p).map_err(|error| error.error)?;
        Ok(())
    }

    pub fn copy_file(&self, from: &str, to: &str) -> Result<()> {
        let mut input = fs::File::open(self.resolve(from)?)?;
        if !input.metadata()?.is_file() {
            return Err(Error::InvalidPath(from.into()));
        }
        self.write_file(to, |output| io::copy(&mut input, output).map(|_| ()))
    }

    pub fn remove_file(&self, rel: &str) -> Result<()> {
        let path = self.resolve(rel)?;
        match fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.into()),
        }
    }

    pub fn append_text(&self, rel: &str, content: &str) -> Result<()> {
        let p = self.resolve(rel)?;
        if let Some(parent) = p.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut f = fs::OpenOptions::new().create(true).append(true).open(p)?;
        f.write_all(content.as_bytes())?;
        Ok(())
    }

    pub fn read_bytes(&self, rel: &str) -> Result<Vec<u8>> {
        let p = self.resolve(rel)?;
        let meta = fs::metadata(&p)?;
        if meta.len() > READ_MAX_FILE {
            return Err(Error::TooLarge(rel.into()));
        }
        Ok(fs::read(p)?)
    }

    pub fn read_base64(&self, rel: &str) -> Result<String> {
        Ok(STANDARD.encode(self.read_bytes(rel)?))
    }

    pub fn write_base64(&self, rel: &str, b64: &str) -> Result<()> {
        let data = STANDARD
            .decode(b64.trim())
            .map_err(|e| Error::Base64(e.to_string()))?;
        self.write_bytes(rel, &data)
    }

    /// Lista uma pasta (sem arquivos ocultos), pastas primeiro, ordem alfabética.
    pub fn list(&self, rel: &str) -> Result<Vec<Entry>> {
        let p = self.resolve(rel)?;
        let mut out = Vec::new();
        for ent in fs::read_dir(p)? {
            let ent = ent?;
            let name = ent.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                continue;
            }
            let meta = ent.metadata()?;
            out.push(Entry {
                name,
                is_dir: meta.is_dir(),
                size: meta.len(),
                mtime: mtime_ms(&meta),
            });
        }
        out.sort_by(|a, b| {
            b.is_dir
                .cmp(&a.is_dir)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        Ok(out)
    }

    pub fn stat(&self, rel: &str) -> Result<Option<Stat>> {
        let p = self.resolve(rel)?;
        match fs::metadata(&p) {
            Ok(m) => Ok(Some(Stat {
                is_dir: m.is_dir(),
                size: m.len(),
                mtime: mtime_ms(&m),
            })),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    pub fn mkdir(&self, rel: &str) -> Result<()> {
        let p = self.resolve(rel)?;
        fs::create_dir_all(p)?;
        Ok(())
    }

    /// "Apagar" = mover para `.trash/<epoch>-<nome>`. Devolve o novo caminho relativo.
    pub fn trash(&self, rel: &str) -> Result<String> {
        let p = self.resolve(rel)?;
        if p == self.root {
            return Err(Error::InvalidPath(rel.into()));
        }
        if !p.exists() {
            return Err(Error::NotFound(rel.into()));
        }
        let name = p
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "item".into());
        let secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let trash_dir = self.root.join(".trash");
        fs::create_dir_all(&trash_dir)?;
        let mut candidate = format!("{secs}-{name}");
        let mut n = 1;
        while trash_dir.join(&candidate).exists() {
            candidate = format!("{secs}-{n}-{name}");
            n += 1;
        }
        fs::rename(&p, trash_dir.join(&candidate))?;
        Ok(format!(".trash/{candidate}"))
    }

    pub fn rename(&self, from: &str, to: &str) -> Result<()> {
        let a = self.resolve(from)?;
        let b = self.resolve(to)?;
        if a == self.root || b == self.root {
            return Err(Error::InvalidPath(from.into()));
        }
        if b.exists() {
            return Err(Error::InvalidPath(format!("já existe: {to}")));
        }
        if let Some(parent) = b.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::rename(a, b)?;
        Ok(())
    }

    /// Exclui somente uma entrada imediata da lixeira do workspace.
    pub fn purge_trash(&self, rel: &str) -> Result<()> {
        let Some(name) = rel.strip_prefix(".trash/") else {
            return Err(Error::InvalidPath(rel.into()));
        };
        if name.is_empty() || name == "." || name == ".." || name.contains(['/', '\\', ':']) {
            return Err(Error::InvalidPath(rel.into()));
        }
        let path = self.resolve(rel)?;
        if fs::canonicalize(&path)? != path {
            return Err(Error::InvalidPath(rel.into()));
        }
        if fs::symlink_metadata(&path)?.is_dir() {
            fs::remove_dir_all(path)?;
        } else {
            fs::remove_file(path)?;
        }
        Ok(())
    }

    /// Busca simples (sem diferenciar maiúsculas) em todos os `.md` do workspace.
    pub fn search(&self, query: &str, limit: usize) -> Result<Vec<Hit>> {
        self.search_filtered(query, limit, &SearchOptions::default())
    }

    pub fn search_filtered(
        &self,
        query: &str,
        limit: usize,
        options: &SearchOptions,
    ) -> Result<Vec<Hit>> {
        if options.contextual && !options.suggestions {
            return self
                .indexed_search(query, options, None, 0, limit, false)
                .map(|page| page.hits.into_iter().map(|h| h.hit).collect());
        }
        self.scan_markdown(query, limit, options, false, false)
    }

    pub fn link_sources(&self) -> Result<Vec<String>> {
        Ok(self
            .scan_markdown("[[", usize::MAX, &SearchOptions::default(), true, true)?
            .into_iter()
            .map(|hit| hit.path)
            .collect())
    }

    fn scan_markdown(
        &self,
        query: &str,
        limit: usize,
        options: &SearchOptions,
        links_only: bool,
        content_only: bool,
    ) -> Result<Vec<Hit>> {
        let q = query.trim().to_lowercase();
        let mut hits = Vec::new();
        if (q.is_empty() && options.block.is_none()) || limit == 0 {
            return Ok(hits);
        }
        let mut seen = std::collections::HashSet::new();
        let start = self.resolve(options.page.as_deref().unwrap_or(""))?;
        let direct = options.page.is_some() && !options.descendants;
        let mut stack = vec![start.clone()];
        while let Some(dir) = stack.pop() {
            let mut entries: Vec<_> = match fs::read_dir(&dir) {
                Ok(rd) => rd.filter_map(|e| e.ok()).collect(),
                Err(_) => continue,
            };
            entries.sort_by_key(|e| e.file_name());
            for ent in entries {
                let name = ent.file_name().to_string_lossy().into_owned();
                if name.starts_with('.')
                    && !((links_only || options.contextual || options.block.is_some())
                        && dir == self.root
                        && is_synced_directory(&name))
                {
                    continue;
                }
                let path = ent.path();
                let Ok(meta) = ent.metadata() else { continue };
                if meta.is_dir() {
                    if !direct || (dir == start && name == "docs") {
                        stack.push(path);
                    }
                    continue;
                }
                if !meta.is_file()
                    || !name.to_lowercase().ends_with(".md")
                    || meta.len() > SEARCH_MAX_FILE
                {
                    continue;
                }
                let rel = path
                    .strip_prefix(&self.root)
                    .map(|r| r.to_string_lossy().replace('\\', "/"))
                    .unwrap_or_default();
                let (kind, owner) = search_location(&rel);
                if (options.block.is_some() && kind != SearchKind::Page)
                    || options.kind.is_some_and(|filter| filter != kind)
                    || (content_only && !matches!(kind, SearchKind::Page | SearchKind::Document))
                    || options.page.as_deref().is_some_and(|page| {
                        owner != page
                            && !(options.descendants
                                && (page.is_empty()
                                    || owner
                                        .strip_prefix(page)
                                        .is_some_and(|tail| tail.starts_with('/'))))
                    })
                {
                    continue;
                }
                let Ok(text) = self.read_text(&rel) else {
                    continue;
                };
                let synced = rel.split('/').next().is_some_and(is_synced_directory);
                if kind == SearchKind::Page
                    && (options.block.is_some()
                        || (options.contextual
                            && (synced
                                || [
                                    "type=tag",
                                    "type=rating",
                                    "context=true",
                                    "groupId=",
                                    "contactId=",
                                ]
                                .iter()
                                .any(|marker| text.contains(marker)))))
                {
                    let board = block_search::Index::new(&text, synced, options.suggestions);
                    if let Some(filter) = options.block {
                        for hit in board.filtered(&rel, &q, filter, options.suggestions) {
                            if !options.suggestions || seen.insert(hit.text.to_lowercase()) {
                                hits.push(hit);
                                if hits.len() >= limit {
                                    return Ok(hits);
                                }
                            }
                        }
                        continue;
                    }
                    for mut hit in board.text_hits(&text, &q, limit - hits.len()) {
                        hit.path.clone_from(&rel);
                        hits.push(hit);
                    }
                    if hits.len() >= limit {
                        return Ok(hits);
                    }
                    continue;
                }
                for (i, line) in text.lines().enumerate() {
                    let matches = if links_only {
                        line.contains(&q)
                    } else {
                        line.to_lowercase().contains(&q)
                    };
                    if matches {
                        let mut t: String = line.trim().chars().take(200).collect();
                        if t.is_empty() {
                            t = "…".into();
                        }
                        hits.push(Hit {
                            path: rel.clone(),
                            line: i + 1,
                            text: t,
                            card_id: None,
                            context: Vec::new(),
                        });
                        if hits.len() >= limit {
                            return Ok(hits);
                        }
                        if links_only {
                            break;
                        }
                    }
                }
            }
        }
        Ok(hits)
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn text_round_trips_at_64_mib_and_oversize_does_not_replace_it() {
        let dir = tempfile::tempdir().unwrap();
        let workspace = Workspace::open(dir.path()).unwrap();
        let mut text = "a".repeat(READ_MAX_FILE as usize - 2);
        text.push('é');
        workspace.write_text("board.md", &text).unwrap();
        assert_eq!(workspace.read_text("board.md").unwrap(), text);

        text.push('b');
        assert!(matches!(
            workspace.write_text("board.md", &text),
            Err(Error::TooLarge(path)) if path == "board.md"
        ));
        assert!(matches!(
            workspace.write_text("absent/board.md", &text),
            Err(Error::TooLarge(_))
        ));
        assert!(!dir.path().join("absent").exists());
        text.pop();
        assert_eq!(workspace.read_text("board.md").unwrap(), text);

        fs::write(dir.path().join("oversized.md"), b"").unwrap();
        fs::OpenOptions::new()
            .write(true)
            .open(dir.path().join("oversized.md"))
            .unwrap()
            .set_len(READ_MAX_FILE + 1)
            .unwrap();
        assert!(matches!(
            workspace.read_text("oversized.md"),
            Err(Error::TooLarge(_))
        ));
    }

    use super::*;
    use tempfile::tempdir;

    fn ws() -> (tempfile::TempDir, Workspace) {
        let d = tempdir().unwrap();
        let w = Workspace::open(d.path()).unwrap();
        (d, w)
    }

    #[test]
    fn filtered_search_limits_results_after_selecting_type_and_page() {
        let (_directory, w) = ws();
        for path in [
            "trilha/board.md",
            "trilha/docs/a.md",
            "trilha/filha/docs/b.md",
            "trilha-outra/docs/c.md",
        ] {
            w.write_text(path, "Termo\n[[Alvo]]\n[[Alvo]]\n").unwrap();
        }
        w.write_text(".trash/board.md", "[[Alvo]]").unwrap();
        w.write_text(".sync_12345678/board.md", "[[Alvo]]").unwrap();
        let mut options = SearchOptions {
            kind: Some(SearchKind::Document),
            page: Some("trilha".into()),
            ..SearchOptions::default()
        };
        let exact = w.search_filtered("termo", 1, &options).unwrap();
        assert_eq!(exact[0].path, "trilha/docs/a.md");
        options.descendants = true;
        let nested = w.search_filtered("termo", 10, &options).unwrap();
        assert_eq!(nested.len(), 2);
        assert!(nested
            .iter()
            .any(|hit| hit.path == "trilha/filha/docs/b.md"));
        let candidates = w.link_sources().unwrap();
        assert_eq!(candidates.len(), 5);
        assert!(candidates
            .iter()
            .any(|path| path == ".sync_12345678/board.md"));
    }

    #[test]
    fn rejeita_escapes_de_caminho() {
        let (_d, w) = ws();
        for bad in [
            "../x.md",
            "a/../../b.md",
            "/etc/passwd",
            "C:\\Windows\\x",
            "a\0b",
            "..\\x",
        ] {
            assert!(w.write_text(bad, "x").is_err(), "deveria rejeitar {bad:?}");
            assert!(
                w.read_text(bad).is_err(),
                "deveria rejeitar leitura {bad:?}"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn rejeita_symlink_para_fora() {
        let (d, w) = ws();
        let outside = tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path(), d.path().join("saida")).unwrap();
        assert!(w.write_text("saida/segredo.md", "x").is_err());
        assert!(!outside.path().join("segredo.md").exists());
    }

    #[test]
    fn escrita_atomica_e_leitura() {
        let (d, w) = ws();
        w.write_text("Meu canvas/board.md", "olá — ação").unwrap();
        assert_eq!(w.read_text("Meu canvas/board.md").unwrap(), "olá — ação");
        w.write_text("Meu canvas/board.md", "v2").unwrap();
        assert_eq!(w.read_text("Meu canvas/board.md").unwrap(), "v2");
        // nenhum temporário sobrando
        let left: Vec<_> = fs::read_dir(d.path().join("Meu canvas"))
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(left, vec!["board.md".to_string()]);
    }

    #[test]
    fn append_cria_e_acrescenta() {
        let (_d, w) = ws();
        w.append_text("logs/2026-11-22.md", "a\n").unwrap();
        w.append_text("logs/2026-11-22.md", "b\n").unwrap();
        assert_eq!(w.read_text("logs/2026-11-22.md").unwrap(), "a\nb\n");
    }

    #[test]
    fn base64_ida_e_volta() {
        let (_d, w) = ws();
        let bytes: Vec<u8> = (0..=255).collect();
        let b64 = STANDARD.encode(&bytes);
        w.write_base64("assets/x.bin", &b64).unwrap();
        assert_eq!(w.read_base64("assets/x.bin").unwrap(), b64);
        assert!(w.write_base64("assets/y.bin", "%%%").is_err());
    }

    #[test]
    fn lista_pastas_primeiro_e_oculta_ocultos() {
        let (_d, w) = ws();
        w.write_text("b.md", "").unwrap();
        w.write_text("A.md", "").unwrap();
        w.mkdir("zeta").unwrap();
        w.write_text(".segredo", "").unwrap();
        let names: Vec<_> = w.list("").unwrap().into_iter().map(|e| e.name).collect();
        assert_eq!(names, vec!["zeta", "A.md", "b.md"]);
    }

    #[test]
    fn stat_inexistente_e_none() {
        let (_d, w) = ws();
        assert_eq!(w.stat("nada.md").unwrap(), None);
        w.write_text("a.md", "12345").unwrap();
        let s = w.stat("a.md").unwrap().unwrap();
        assert_eq!((s.is_dir, s.size), (false, 5));
    }

    #[test]
    fn lixeira_move_em_vez_de_apagar() {
        let (d, w) = ws();
        w.write_text("tarefas/board.md", "x").unwrap();
        let t = w.trash("tarefas").unwrap();
        assert!(t.starts_with(".trash/"));
        assert!(!d.path().join("tarefas").exists());
        assert!(d.path().join(&t).join("board.md").exists());
        assert!(w.trash("").is_err(), "não pode jogar a raiz fora");
        assert!(w.trash("nao-existe").is_err());
    }

    #[test]
    fn rename_nao_sobrescreve() {
        let (_d, w) = ws();
        w.write_text("a.md", "1").unwrap();
        w.write_text("b.md", "2").unwrap();
        assert!(w.rename("a.md", "b.md").is_err());
        w.rename("a.md", "c/d.md").unwrap();
        assert_eq!(w.read_text("c/d.md").unwrap(), "1");
    }

    #[test]
    fn purge_so_remove_entrada_da_lixeira() {
        let (_dir, w) = ws();
        w.write_text("ativa/board.md", "fica").unwrap();
        w.write_text("arquivada/sub/board.md", "sai").unwrap();
        let entry = w.trash("arquivada").unwrap();
        for invalid in ["ativa", ".trash", ".trash/../ativa", ".trash/entrada/sub"] {
            assert!(w.purge_trash(invalid).is_err());
        }
        w.purge_trash(&entry).unwrap();
        assert!(w.stat(&entry).unwrap().is_none());
        assert_eq!(w.read_text("ativa/board.md").unwrap(), "fica");
    }

    #[test]
    fn busca_so_md_e_ignora_lixeira() {
        let (_d, w) = ws();
        w.write_text("Meu canvas/board.md", "linha\nCriar meu app PKMS\nfim")
            .unwrap();
        w.write_text("notas.txt", "pkms").unwrap();
        w.write_text("velho/board.md", "pkms antigo").unwrap();
        w.trash("velho").unwrap();
        let hits = w.search("pkms", 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].path, "Meu canvas/board.md");
        assert_eq!(hits[0].line, 2);
        assert!(w.search("", 10).unwrap().is_empty());
        assert_eq!(w.search("pkms", 0).unwrap().len(), 0);
    }
}
