//! Workspace snapshots and safe restores. Destination authorization lives in the desktop shell.
use std::collections::{BTreeMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Read, Seek};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};
use tempfile::NamedTempFile;
use zip::write::SimpleFileOptions;

use crate::workspace_mutation::{GENERATION_PATH, LOCK_PATH};
use crate::{backup_crypto, Workspace};

const MAX_FILES: usize = 100_000;
const MAX_RESTORE: u64 = 64 * 1024 * 1024 * 1024;
const MAX_R2: u64 = 4 * 1024 * 1024 * 1024;

fn failure(msg: impl Into<String>) -> io::Error {
    io::Error::other(msg.into())
}
fn archive_error(error: zip::result::ZipError) -> io::Error {
    failure(error.to_string())
}
fn valid_name(name: &str) -> bool {
    name.len() <= 1024
        && name.split('/').all(|part| {
            !part.is_empty()
                && !part.ends_with(['.', ' '])
                && !part
                    .chars()
                    .any(|ch| ch.is_control() || "\\:<>\"|?*".contains(ch))
        })
}

fn included(name: &str) -> bool {
    !name
        .split('/')
        .any(|part| matches!(part, ".git" | "node_modules"))
        && !name.split('/').any(|part| part.starts_with(".tmp"))
        && !matches!(
            name,
            ".tela/cache"
                | ".tela/transactions"
                | LOCK_PATH
                | GENERATION_PATH
                | ".tela/mcp-activity"
        )
}

fn index(root: &Path) -> io::Result<BTreeMap<String, (u64, SystemTime)>> {
    let mut files = BTreeMap::new();
    let mut pending = vec![root.to_owned()];
    let mut visited = HashSet::new();
    while let Some(dir) = pending.pop() {
        if !visited.insert(dir.canonicalize()?) {
            return Err(failure(
                "Pasta duplicada por redirecionamento no workspace.",
            ));
        }
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let path = entry.path();
            let relative = path
                .strip_prefix(root)
                .map_err(|_| failure("Caminho fora do workspace."))?;
            let name = relative
                .to_str()
                .ok_or_else(|| failure("Nome de arquivo inválido."))?
                .replace('\\', "/");
            if !included(&name) {
                continue;
            }
            let info = fs::symlink_metadata(&path)?;
            if !valid_name(&name)
                || info.file_type().is_symlink()
                || !path.canonicalize()?.starts_with(root)
            {
                return Err(failure(format!("Arquivo incompatível com backup: {name}")));
            }
            if info.is_dir() {
                pending.push(path);
            } else if info.is_file() {
                if files.len() >= MAX_FILES {
                    return Err(failure("Quantidade de arquivos acima do limite do backup."));
                }
                files.insert(name, (info.len(), info.modified()?));
            }
        }
    }
    Ok(files)
}

fn ensure_workspace(contains: impl Fn(&str) -> bool) -> io::Result<()> {
    if contains("workspace.md") && contains("board.md") {
        Ok(())
    } else {
        Err(failure(
            "O pacote precisa conter workspace.md e board.md na raiz.",
        ))
    }
}

fn unique_label(prefix: &str) -> io::Result<String> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| failure("Relógio inválido."))?;
    let mut random = [0u8; 8];
    SystemRandom::new()
        .fill(&mut random)
        .map_err(|_| failure("Falha ao gerar identificador."))?;
    Ok(format!(
        "{prefix}-{}-{:016x}",
        now.as_secs(),
        u64::from_be_bytes(random)
    ))
}

fn snapshot_generation(workspace: &Workspace) -> io::Result<Option<[u8; 16]>> {
    // Read the journal and its generation together, without holding the lock
    // while indexing, copying or uploading the workspace.
    let _lock = workspace.lock_mutations().map_err(io::Error::other)?;
    match fs::read_dir(workspace.root().join(".tela/transactions")) {
        Ok(mut entries) => {
            if entries.next().transpose()?.is_some() {
                return Err(failure("Há uma operação do workspace em andamento."));
            }
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    workspace.mutation_generation().map_err(io::Error::other)
}

fn snapshot(workspace: &Workspace) -> io::Result<NamedTempFile> {
    let generation = snapshot_generation(workspace)?;
    let root = workspace.root();
    let files = index(root)?;
    ensure_workspace(|name| files.contains_key(name))?;
    let size = files
        .values()
        .try_fold(0u64, |sum, (size, _)| sum.checked_add(*size))
        .filter(|size| *size <= MAX_RESTORE)
        .ok_or_else(|| failure("Workspace acima do limite de 64 GiB."))?;
    let mut temp = NamedTempFile::new()?;
    {
        let mut zip = zip::ZipWriter::new(temp.as_file_mut());
        let options = SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored)
            .large_file(true);
        let mut written = 0;
        for (name, (length, _)) in &files {
            let path = root.join(name);
            if !path.canonicalize()?.starts_with(root) {
                return Err(failure("Arquivo mudou durante o backup."));
            }
            zip.start_file(name, options).map_err(archive_error)?;
            let input = File::open(path)?;
            let copied = io::copy(&mut input.take(length.saturating_add(1)), &mut zip)?;
            if copied != *length {
                return Err(failure("Arquivo mudou durante o backup. Tente novamente."));
            }
            written += copied;
        }
        zip.finish().map_err(archive_error)?;
        if written != size || index(root)? != files || snapshot_generation(workspace)? != generation
        {
            return Err(failure(
                "O workspace mudou durante o backup. Tente novamente.",
            ));
        }
    }
    temp.as_file().sync_all()?;
    Ok(temp)
}

#[derive(Clone, Deserialize, Serialize)]
pub struct BackupResult {
    pub destination: String,
    pub path: Option<String>,
    pub error: Option<String>,
}

impl BackupResult {
    fn new(destination: String, result: io::Result<String>) -> Self {
        match result {
            Ok(path) => Self {
                destination,
                path: Some(path),
                error: None,
            },
            Err(error) => Self {
                destination,
                path: None,
                error: Some(error.to_string()),
            },
        }
    }
}

pub fn backup(
    workspace: &Workspace,
    destinations: &[PathBuf],
    r2: Option<(&str, &str)>,
) -> io::Result<Vec<BackupResult>> {
    backup_with_commit(workspace, destinations, r2, || Ok(None))
}

pub(crate) fn backup_with_commit(
    workspace: &Workspace,
    destinations: &[PathBuf],
    r2: Option<(&str, &str)>,
    authorize: impl Fn() -> io::Result<Option<File>>,
) -> io::Result<Vec<BackupResult>> {
    if destinations.is_empty() && r2.is_none() {
        return Err(failure("Selecione um destino de backup."));
    }
    let filename = unique_label("anvil-backup")? + ".zip";
    let package = snapshot(workspace)?;
    let mut results = Vec::new();
    for destination in destinations {
        let result = (|| -> io::Result<String> {
            let folder = destination.canonicalize()?;
            if folder.starts_with(workspace.root()) {
                return Err(failure("Escolha uma pasta fora do workspace."));
            }
            let target = folder.join(&filename);
            let mut temp = NamedTempFile::new_in(folder)?;
            io::copy(&mut File::open(package.path())?, &mut temp)?;
            temp.as_file().sync_all()?;
            let _permission = authorize()?;
            temp.persist_noclobber(&target)
                .map_err(|error| error.error)?;
            Ok(display_path(&target))
        })();
        results.push(BackupResult::new(display_path(destination), result));
    }
    if let Some((url, password)) = r2 {
        results.push(BackupResult::new(
            "Cloudflare R2".into(),
            upload(package.path(), url, password),
        ));
    }
    Ok(results)
}

pub fn display_path(path: &Path) -> String {
    let path = path.to_string_lossy();
    if let Some(relative) = path.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{relative}");
    }
    path.strip_prefix(r"\\?\").unwrap_or(&path).into()
}

fn cloud_url(raw: &str) -> io::Result<url::Url> {
    let value = url::Url::parse(raw.trim()).map_err(|_| failure("URL assinada do R2 inválida."))?;
    let host = value.host_str().unwrap_or("");
    let account = host.split('.').next().unwrap_or("");
    let allowed = account.len() == 32 && account.bytes().all(|byte| byte.is_ascii_hexdigit());
    if value.scheme() != "https"
        || host != format!("{account}.r2.cloudflarestorage.com")
        || !allowed
        || value.port().is_some()
        || !value.username().is_empty()
        || value.password().is_some()
        || value.fragment().is_some()
        || value.path() == "/"
        || !value.query_pairs().any(|(k, _)| k == "X-Amz-Signature")
    {
        return Err(failure(
            "Use uma URL assinada HTTPS do endpoint S3 do Cloudflare R2.",
        ));
    }
    Ok(value)
}

fn cloud_agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(1800)))
        .max_redirects(0)
        .build()
        .into()
}

fn upload(path: &Path, url: &str, password: &str) -> io::Result<String> {
    let url = cloud_url(url)?;
    let size = fs::metadata(path)?.len();
    if size > MAX_R2 {
        return Err(failure("Backup acima do limite do envio único para R2."));
    }
    let mut encrypted = NamedTempFile::new()?;
    backup_crypto::encrypt(File::open(path)?, &mut encrypted, size, password)?;
    let file = File::open(encrypted.path())?;
    let length = file.metadata()?.len().to_string();
    cloud_agent()
        .put(url.as_str())
        .header("Content-Length", &length)
        .send(file)
        .map_err(|_| failure("O R2 recusou o upload. Confira a URL PUT, validade e permissões."))?;
    Ok(url.path().into())
}

pub fn download_and_restore(url: &str, password: &str, parent: &Path) -> io::Result<PathBuf> {
    let url = cloud_url(url)?;
    let mut response = cloud_agent().get(url.as_str()).call().map_err(|_| {
        failure("O R2 recusou o download. Confira a URL GET, validade e permissões.")
    })?;
    let limit = MAX_R2 + 128 * 1024;
    let mut zip = NamedTempFile::new()?;
    backup_crypto::decrypt(
        response.body_mut().as_reader().take(limit + 1),
        &mut zip,
        MAX_R2,
        password,
    )?;
    restore(File::open(zip.path())?, parent)
}

pub fn restore(input: impl Read + Seek, parent: &Path) -> io::Result<PathBuf> {
    restore_with_commit(input, parent, || Ok(None))
}

pub(crate) fn restore_with_commit(
    input: impl Read + Seek,
    parent: &Path,
    authorize: impl FnOnce() -> io::Result<Option<File>>,
) -> io::Result<PathBuf> {
    let mut zip = zip::ZipArchive::new(input).map_err(archive_error)?;
    if zip.len() > MAX_FILES {
        return Err(failure("O pacote tem arquivos demais."));
    }
    ensure_workspace(|required| {
        zip.index_for_name(required).is_some()
            || (cfg!(windows)
                && zip
                    .file_names()
                    .filter_map(Result::ok)
                    .any(|name| name.eq_ignore_ascii_case(required)))
    })?;
    let stage = tempfile::Builder::new()
        .prefix(".anvil-restaurando-")
        .tempdir_in(parent)?;
    let mut names = HashSet::new();
    let mut total = 0u64;
    for i in 0..zip.len() {
        let mut file = zip.by_index(i).map_err(archive_error)?;
        let name = file.name().map_err(archive_error)?.into_owned();
        if !valid_name(&name)
            || !included(&name)
            || file.is_dir()
            || file.is_symlink()
            || !names.insert(name.to_ascii_lowercase())
        {
            return Err(failure(
                "O pacote contém caminhos inválidos, repetidos ou não autorizados.",
            ));
        }
        total = total
            .checked_add(file.size())
            .filter(|size| *size <= MAX_RESTORE)
            .ok_or_else(|| failure("O pacote descompactado excede 64 GiB."))?;
        let output = stage.path().join(name);
        if let Some(dir) = output.parent() {
            fs::create_dir_all(dir)?;
        }
        let mut output = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(output)?;
        let expected = file.size();
        if io::copy(
            &mut file.by_ref().take(expected.saturating_add(1)),
            &mut output,
        )? != expected
        {
            return Err(failure("O pacote está incompleto."));
        }
        output.sync_all()?;
    }
    ensure_workspace(|name| stage.path().join(name).is_file())?;
    let target = parent.join(unique_label("anvil-restaurado")?);
    let _permission = authorize()?;
    fs::rename(stage.path(), &target)?;
    Ok(target)
}

#[cfg(test)]
mod tests {
    #[test]
    fn backup_detects_a_finished_transaction_even_when_the_index_is_unchanged() {
        let root = tempfile::tempdir().unwrap();
        let workspace = Workspace::open(root.path()).unwrap();
        workspace.write_text("workspace.md", "workspace").unwrap();
        workspace.write_text("board.md", "board").unwrap();
        let before = snapshot_generation(&workspace).unwrap();
        let index_before = index(workspace.root()).unwrap();
        {
            let _mutation = workspace.begin_mutation().unwrap();
            workspace
                .write_text(".tela/transactions/tx_test.json", "{}")
                .unwrap();
        }
        assert!(snapshot_generation(&workspace).is_err());
        {
            let _mutation = workspace.begin_mutation().unwrap();
            workspace
                .remove_file(".tela/transactions/tx_test.json")
                .unwrap();
        }
        assert_eq!(index(workspace.root()).unwrap(), index_before);
        assert_ne!(snapshot_generation(&workspace).unwrap(), before);
    }

    use super::*;

    #[test]
    fn incomplete_backup_is_rejected_before_opening_the_destination() {
        use std::io::{Cursor, Write};

        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file("workspace.md", SimpleFileOptions::default())
            .unwrap();
        zip.write_all(b"workspace").unwrap();
        let mut input = zip.finish().unwrap();
        input.set_position(0);

        let parent = tempfile::tempdir().unwrap();
        let missing_destination = parent.path().join("destino-ainda-inexistente");
        let error = restore(input, &missing_destination).unwrap_err();
        assert_eq!(
            error.to_string(),
            "O pacote precisa conter workspace.md e board.md na raiz."
        );
        assert!(!missing_destination.exists());
    }

    #[test]
    fn backup_multiple_destinations_and_restore() {
        let root = tempfile::tempdir().unwrap();
        let workspace = Workspace::open(root.path()).unwrap();
        workspace.write_text("workspace.md", "workspace").unwrap();
        workspace.write_text("board.md", "root board").unwrap();
        workspace.write_text("topics/topic_x.md", "topic").unwrap();
        workspace
            .write_text(".tela/media/aa/original", "media")
            .unwrap();
        workspace.write_text(".tela/cache/test", "cache").unwrap();
        let folders: Vec<_> = (0..3).map(|_| tempfile::tempdir().unwrap()).collect();
        let destinations: Vec<_> = folders
            .iter()
            .take(2)
            .map(|folder| folder.path().to_owned())
            .chain(std::iter::once(root.path().to_owned()))
            .collect();
        let done = backup(&workspace, &destinations, None).unwrap();
        assert!(done[2].error.is_some());
        let first = done[0].path.as_deref().unwrap();
        let second = done[1].path.as_deref().unwrap();
        assert_eq!(fs::read(first).unwrap(), fs::read(second).unwrap());
        let restored = restore(File::open(first).unwrap(), folders[2].path()).unwrap();
        assert_eq!(
            fs::read_to_string(restored.join("topics/topic_x.md")).unwrap(),
            "topic"
        );
        assert!(restored.join(".tela/media/aa/original").exists());
        assert!(!restored.join(".tela/cache").exists());
        assert!(cloud_url("https://example.org/?X-Amz-Signature=a").is_err());
    }

    #[test]
    fn r2_encryption_round_trip_and_authentication() {
        let payload = vec![0x83; 1_200_100];
        let password = "test workspace password";
        let mut encrypted = Vec::new();
        backup_crypto::encrypt(
            payload.as_slice(),
            &mut encrypted,
            payload.len() as u64,
            password,
        )
        .unwrap();
        let mut plain = Vec::new();
        backup_crypto::decrypt(encrypted.as_slice(), &mut plain, 2_000_000, password).unwrap();
        assert_eq!(plain, payload);
        let final_byte = encrypted.last_mut().unwrap();
        *final_byte ^= 0x20;
        assert!(
            backup_crypto::decrypt(encrypted.as_slice(), io::sink(), 2_000_000, password).is_err()
        );
    }
}
