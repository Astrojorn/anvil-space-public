use super::{valid_id, worker::Engine, AFFIX_LIMIT, WORDLIST_LIMIT};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use ring::signature::{UnparsedPublicKey, ED25519};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Cursor, Read, Write};
use std::path::Path;
use std::time::Duration;

const CATALOG_URL: Option<&str> = option_env!("ANVI_SPELL_CATALOG_URL");
const CATALOG_PUBLIC_KEY: Option<&str> = option_env!("ANVI_SPELL_CATALOG_ED25519_PUBLIC_KEY");
const CATALOG_LIMIT: u64 = 512 * 1024;
const ENVELOPE_LIMIT: u64 = CATALOG_LIMIT * 4 / 3 + 4096;
const ZIP_LIMIT: u64 = 40 * 1024 * 1024;
const LICENSE_LIMIT: u64 = 1024 * 1024;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Pack {
    pub id: String,
    pub nome: String,
    pub versao: String,
    pub url: String,
    pub sha256: String,
    pub tamanho: u64,
    #[serde(default)]
    pub origem: String,
    pub licenca: String,
}

#[derive(Deserialize, Serialize)]
pub struct Catalog {
    pub versao: u32,
    pub pacotes: Vec<Pack>,
}

#[derive(Serialize)]
pub struct Installed {
    pub id: String,
    pub pacote: Option<Pack>,
    pub bundled: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SignedCatalog {
    payload: String,
    signature: String,
}

pub fn catalog() -> Result<Catalog, String> {
    let (Some(url), Some(public_key)) = (CATALOG_URL, CATALOG_PUBLIC_KEY) else {
        return Err("Os downloads estão indisponíveis até configurar o catálogo assinado.".into());
    };
    if url!="https://github.com/Astrojorn/anvil-space-dictionaries/releases/latest/download/catalog.json"{return Err("URL do catálogo inválida.".into())}
    let public_key: [u8; 32] = STANDARD
        .decode(public_key)
        .ok()
        .and_then(|key| key.try_into().ok())
        .ok_or("Chave pública Ed25519 do catálogo inválida.")?;
    let envelope = download(url, ENVELOPE_LIMIT, |_| {})?;
    verified_catalog(&envelope, &public_key)
}

fn verified_catalog(envelope: &[u8], public_key: &[u8; 32]) -> Result<Catalog, String> {
    let envelope: SignedCatalog = serde_json::from_slice(envelope)
        .map_err(|_| "O catálogo precisa de um envelope assinado.")?;
    let payload = STANDARD.decode(envelope.payload).map_err(message)?;
    if payload.len() as u64 > CATALOG_LIMIT {
        return Err("Catálogo excede o limite.".into());
    }
    let signature = STANDARD.decode(envelope.signature).map_err(message)?;
    UnparsedPublicKey::new(&ED25519, public_key)
        .verify(&payload, &signature)
        .map_err(|_| "Assinatura do catálogo inválida.")?;
    let catalog: Catalog = serde_json::from_slice(&payload).map_err(message)?;
    let mut ids = HashSet::new();
    if catalog.versao != 1
        || catalog.pacotes.len() > 128
        || catalog.pacotes.iter().any(|pack| {
            !valid_id(&pack.id)
                || !ids.insert(pack.id.as_str())
                || pack.nome.trim().is_empty()
                || pack.nome.len() > 128
                || pack.licenca.len() > 256
                || !matches!(
                    pack.id.as_str(),
                    "pt-BR" | "en-US" | "es-ES" | "fr-FR" | "ru-RU"
                )
                || pack.versao.parse::<u64>().unwrap_or(0) == 0
                || pack.tamanho == 0
                || pack.origem.len() != 40
                || !pack.origem.bytes().all(|b| b.is_ascii_hexdigit())
                || pack.url
                    != format!(
                        "https://github.com{RELEASES}download/d{}/{}-{}.zip",
                        pack.versao, pack.id, pack.versao
                    )
                || pack.licenca.trim().is_empty()
                || pack.tamanho > ZIP_LIMIT
                || pack.sha256.len() != 64
                || !pack.sha256.bytes().all(|byte| byte.is_ascii_hexdigit())
                || checked_url(&pack.url).is_err()
        })
    {
        return Err("Catálogo de dicionários inválido ou incompatível.".into());
    }
    Ok(catalog)
}

const RELEASES: &str = "/Astrojorn/anvil-space-dictionaries/releases/";
const CDN: &str = "release-assets.githubusercontent.com";

fn checked_url(raw: &str) -> Result<url::Url, String> {
    let url = url::Url::parse(raw).map_err(message)?;
    #[cfg(test)]
    if raw.starts_with("http://127.0.0.1:") && url.host_str() == Some("127.0.0.1") {
        return Ok(url);
    }
    let origin = match url.host_str() {
        Some("github.com") => {
            raw.starts_with("https://github.com/")
                && url.path().starts_with(RELEASES)
                && url.query().is_none()
        }
        Some(CDN) => {
            raw.starts_with("https://release-assets.githubusercontent.com/")
                && url.path().starts_with("/github-production-release-asset/")
        }
        _ => false,
    };
    if !origin
        || url.fragment().is_some()
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || raw.contains(['\\', '\n', '\r', '\t'])
    {
        return Err("Destino de download recusado.".into());
    }
    Ok(url)
}
fn next_url(from: &url::Url, raw: &str) -> Result<url::Url, String> {
    let next = checked_url(raw)?;
    if from.host_str() == Some("github.com")
        && (next.host_str() == Some(CDN)
            || (next.host_str() == Some("github.com")
                && from.path() == format!("{RELEASES}latest/download/catalog.json")
                && next.path().starts_with(&format!("{RELEASES}download/"))
                && next.path().ends_with("/catalog.json")))
    {
        return Ok(next);
    }
    Err("Redirecionamento recusado.".into())
}
use ureq::unversioned::{
    resolver::{DefaultResolver, ResolvedSocketAddrs, Resolver},
    transport::{DefaultConnector, NextTimeout},
};
#[derive(Debug)]
struct PublicDns;
impl Resolver for PublicDns {
    fn resolve(
        &self,
        uri: &ureq::http::Uri,
        config: &ureq::config::Config,
        timeout: NextTimeout,
    ) -> Result<ResolvedSocketAddrs, ureq::Error> {
        let addresses = DefaultResolver::default().resolve(uri, config, timeout)?;
        for a in addresses.iter() {
            #[cfg(test)]
            if uri.host() == Some("127.0.0.1") && a.ip().is_loopback() {
                continue;
            }
            // GitHub supports IPv4. Reject special-use ranges, including shared and benchmarking networks.
            let std::net::IpAddr::V4(ip) = a.ip() else {
                return Err(ureq::Error::HostNotFound);
            };
            if ip.is_private()
                || ip.is_loopback()
                || ip.is_link_local()
                || ip.is_documentation()
                || matches!(
                    ip.octets(),
                    [0 | 224..=255, ..]
                        | [100, 64..=127, ..]
                        | [192, 0, 0, _]
                        | [192, 88, 99, _]
                        | [198, 18..=19, ..]
                )
            {
                return Err(ureq::Error::HostNotFound);
            }
        }
        Ok(addresses)
    }
}
fn download(raw: &str, limit: u64, mut progress: impl FnMut(u64)) -> Result<Vec<u8>, String> {
    let mut url = checked_url(raw)?;
    if url.host_str() == Some(CDN) {
        return Err("Origem inválida.".into());
    }
    let start = std::time::Instant::now();
    for hop in 0..=2 {
        let remaining = Duration::from_secs(55)
            .checked_sub(start.elapsed())
            .ok_or("Tempo esgotado.")?;
        let config = ureq::Agent::config_builder()
            .ip_family(ureq::config::IpFamily::Ipv4Only)
            .proxy(None)
            .timeout_global(Some(remaining))
            .max_redirects(0)
            .build();
        let agent = ureq::Agent::with_parts(config, DefaultConnector::default(), PublicDns);
        let mut response = agent
            .get(url.as_str())
            .header("Accept-Encoding", "identity")
            .call()
            .map_err(|_| "Falha ao baixar dicionário.")?;
        if matches!(response.status().as_u16(), 301 | 302 | 303 | 307 | 308) && hop < 2 {
            url = next_url(
                &url,
                response
                    .headers()
                    .get("location")
                    .and_then(|v| v.to_str().ok())
                    .ok_or("Redirecionamento inválido.")?,
            )?;
            continue;
        }
        if response.status().as_u16() != 200 || response.headers().contains_key("content-encoding")
        {
            return Err("Resposta de download inválida.".into());
        }
        let mut input = response.body_mut().as_reader().take(limit + 1);
        let mut bytes = Vec::new();
        let mut chunk = [0; 32768];
        loop {
            let n = input.read(&mut chunk).map_err(message)?;
            if n == 0 {
                return Ok(bytes);
            }
            if bytes.len() + n > limit as usize {
                return Err("Download excede o limite.".into());
            }
            bytes.extend_from_slice(&chunk[..n]);
            progress(bytes.len() as u64);
        }
    }
    Err("Redirecionamentos demais.".into())
}
#[derive(Serialize, Deserialize, Clone)]
struct Generation {
    dir: String,
    pack: Pack,
    hashes: Vec<String>,
}
#[derive(Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields)]
struct State {
    floor: u64,
    digest: String,
    current: Option<Generation>,
    previous: Option<Generation>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Record {
    data: State,
    checksum: String,
}
fn checksum(s: &State) -> Result<String, String> {
    Ok(format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(s).map_err(message)?)
    ))
}
fn read_record(path: &Path, id: &str, legacy: bool) -> Result<State, String> {
    let bytes = super::read_limited(path, 65536).map_err(message)?;
    let s = match serde_json::from_slice::<Record>(&bytes) {
        Ok(r) if checksum(&r.data)? == r.checksum => r.data,
        Err(_) if legacy => serde_json::from_slice::<State>(&bytes).map_err(message)?,
        _ => return Err("Registro de instalação corrompido.".into()),
    };
    if s.floor == 0
        || s.digest.len() != 64
        || !s.digest.bytes().all(|b| b.is_ascii_hexdigit())
        || s.current.as_ref().is_some_and(|g| {
            g.pack.versao.parse().ok() != Some(s.floor) || g.pack.sha256 != s.digest
        })
        || (s.current.is_none() && s.previous.is_some())
    {
        return Err("Versão do registro inválida.".into());
    }
    for g in s.current.iter().chain(&s.previous) {
        let prefix = format!(".gen-{id}-");
        if !g.dir.strip_prefix(&prefix).is_some_and(|suffix| {
            !suffix.is_empty() && suffix.bytes().all(|b| b.is_ascii_alphanumeric())
        }) || g.pack.id != id
            || g.hashes.len() != 3
        {
            return Err("Registro de instalação inválido.".into());
        }
    }
    Ok(s)
}
fn state(root: &Path, id: &str) -> Result<Option<State>, String> {
    let path = root.join(format!(".{id}.json"));
    let backup = root.join(format!(".{id}.backup"));
    let secondary = backup.try_exists().map_err(message)?;
    if !secondary && !path.try_exists().map_err(message)? {
        return Ok(None);
    }
    read_record(&path, id, true)
        .or_else(|e| {
            if !secondary {
                return Err(e);
            }
            read_record(&backup, id, false).map_err(|_| {
                "Os dois registros estão indisponíveis. Preserve a pasta para recuperação."
                    .to_string()
            })
        })
        .map(Some)
}
fn sync_dir(path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    File::open(path)
        .and_then(|dir| dir.sync_all())
        .map_err(message)?;
    #[cfg(not(unix))]
    let _ = path;
    Ok(())
}
fn write_record(root: &Path, path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut tmp = tempfile::NamedTempFile::new_in(root).map_err(message)?;
    tmp.write_all(bytes).map_err(message)?;
    tmp.as_file().sync_all().map_err(message)?;
    tmp.persist(path).map_err(message)?;
    sync_dir(root)
}
fn publish(root: &Path, id: &str, s: State) -> Result<(), String> {
    let primary = root.join(format!(".{id}.json"));
    let mirror = root.join(format!(".{id}.backup"));
    let record = Record {
        checksum: checksum(&s)?,
        data: s,
    };
    let bytes = serde_json::to_vec(&record).map_err(message)?;
    if bytes.len() > 65536 {
        return Err("Registro excede o limite.".into());
    }
    // Repair a torn primary before invalidating its only surviving copy.
    if mirror.try_exists().map_err(message)? && read_record(&primary, id, true).is_err() {
        read_record(&mirror, id, false)?;
        write_record(
            root,
            &primary,
            &super::read_limited(&mirror, 65536).map_err(message)?,
        )?;
    }
    // Never let a stale mirror resurrect an uninstall or lower the version floor.
    if primary.try_exists().map_err(message)? {
        write_record(root, &mirror, b"pending")?;
    }
    #[cfg(test)]
    super::fault("registry-before").map_err(message)?;
    write_record(root, &primary, &bytes)?;
    #[cfg(test)]
    super::fault("registry-after").map_err(message)?;
    write_record(root, &mirror, &bytes).map_err(|e| {
        format!("Alteração confirmada, mas a cópia redundante falhou. Reinstale para reparar. {e}")
    })
}
// Verify and parse one immutable snapshot, even when the package is replaced on disk.
pub(super) struct DictionaryBytes {
    pub(super) aff: Vec<u8>,
    pub(super) dic: Vec<u8>,
}
impl DictionaryBytes {
    fn read(dir: &Path, id: &str) -> Result<Self, String> {
        if !package_exists(dir)? {
            return Err("Pacote ausente.".into());
        }
        Ok(Self {
            aff: super::read_limited(&dir.join(format!("{id}.aff")), AFFIX_LIMIT)
                .map_err(message)?,
            dic: super::read_limited(&dir.join(format!("{id}.dic")), WORDLIST_LIMIT)
                .map_err(message)?,
        })
    }
    fn hashes(&self, license: &[u8]) -> Vec<String> {
        [self.aff.as_slice(), self.dic.as_slice(), license]
            .into_iter()
            .map(|bytes| format!("{:x}", Sha256::digest(bytes)))
            .collect()
    }
}
fn verified_bytes(root: &Path, g: &Generation) -> Option<DictionaryBytes> {
    let dir = root.join(&g.dir);
    let bytes = DictionaryBytes::read(&dir, &g.pack.id).ok()?;
    let license = super::read_limited(&dir.join("LICENSE"), LICENSE_LIMIT).ok()?;
    (bytes.hashes(&license) == g.hashes).then_some(bytes)
}
type Embedded = (Pack, &'static [u8]);
static BUNDLE: std::sync::OnceLock<Vec<Embedded>> = std::sync::OnceLock::new();

/// Compiled-in data only. Network catalogs must still pass verified_catalog.
pub fn register_bundle(manifest: &[u8], files: &[(&str, &'static [u8])]) -> Result<(), String> {
    let catalog: Catalog = serde_json::from_slice(manifest).map_err(message)?;
    let mut entries = vec![];
    let mut ids = HashSet::new();
    if catalog.versao != 1 || files.len() != catalog.pacotes.len() {
        return Err("Catálogo interno incompleto.".into());
    }
    for pack in catalog.pacotes {
        let (_, bytes) = files
            .iter()
            .find(|(id, _)| *id == pack.id)
            .ok_or("Idioma ausente.")?;
        if !valid_id(&pack.id) || !ids.insert(pack.id.clone()) || pack.tamanho != bytes.len() as u64
        {
            return Err("Pacote interno inválido.".into());
        }
        entries.push((pack, *bytes));
    }
    BUNDLE
        .set(entries)
        .map_err(|_| "Catálogo interno já registrado.".into())
}

pub fn catalog_configured() -> bool {
    [CATALOG_URL, CATALOG_PUBLIC_KEY]
        .iter()
        .all(|v| v.is_some_and(|s| !s.is_empty()))
}

fn bundled(id: &str) -> Option<&'static Embedded> {
    BUNDLE.get()?.iter().find(|(p, _)| p.id == id)
}

fn read_builtin((pack, bytes): &Embedded) -> Result<DictionaryBytes, String> {
    verify_bytes(pack, bytes)?;
    layout(bytes, &pack.id)?;
    let mut zip = zip::ZipArchive::new(Cursor::new(*bytes)).map_err(message)?;
    let mut read = |ext: &str, limit: u64| -> Result<Vec<u8>, String> {
        let mut data = Vec::new();
        zip.by_name(&format!("{}.{ext}", pack.id))
            .map_err(message)?
            .take(limit + 1)
            .read_to_end(&mut data)
            .map_err(message)?;
        if data.is_empty() || data.len() as u64 > limit {
            return Err("Tamanho inválido.".into());
        }
        Ok(data)
    };
    Ok(DictionaryBytes {
        aff: read("aff", AFFIX_LIMIT)?,
        dic: read("dic", WORDLIST_LIMIT)?,
    })
}

fn baseline(id: &str) -> Result<Option<(DictionaryBytes, bool)>, String> {
    bundled(id)
        .map(|entry| read_builtin(entry).map(|b| (b, false)))
        .transpose()
}

pub(super) fn resolve(root: &Path, id: &str) -> Result<Option<(DictionaryBytes, bool)>, String> {
    if !package_exists(root)? {
        return baseline(id);
    }
    // A managed generation (including a removal marker) always takes precedence.
    let Some(s) = state(root, id)? else {
        let dir = root.join(id);
        if !package_exists(&dir)? {
            return baseline(id);
        }
        return Ok(Some((DictionaryBytes::read(&dir, id)?, false)));
    };
    let Some(g) = s.current else { return Ok(None) };
    if let Some(bytes) = verified_bytes(root, &g) {
        return Ok(Some((bytes, false)));
    }
    if let Some(bytes) = s
        .previous
        .as_ref()
        .and_then(|prev| verified_bytes(root, prev))
    {
        return Ok(Some((bytes, true)));
    }
    Err("Pacote corrompido. Reinstale o idioma.".into())
}
struct InstallLock(File);

impl Drop for InstallLock {
    fn drop(&mut self) {
        // A concurrent fork can hold another descriptor until exec. Closing only
        // our copy would leave the install lock held during that interval.
        let _ = self.0.unlock();
    }
}

fn gate(root: &Path) -> Result<InstallLock, String> {
    fs::create_dir_all(root).map_err(message)?;
    package_exists(root)?;
    let lock = root.join(".install.lock");
    match fs::symlink_metadata(&lock) {
        Ok(meta) if super::indirect(&meta) || !meta.is_file() => {
            return Err("Trava inválida.".into())
        }
        Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(message(e)),
        _ => {}
    }
    let f = File::options()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(lock)
        .map_err(message)?;
    f.try_lock()
        .map_err(|_| "Outra instalação está em andamento.")?;
    Ok(InstallLock(f))
}
pub fn installed(root: &Path) -> Result<Vec<Installed>, String> {
    let mut result = installed_local(root)?;
    for (pack, _) in BUNDLE.get().into_iter().flatten() {
        let id = &pack.id;
        if !result.iter().any(|p| &p.id == id)
            && (!package_exists(root)?
                || (state(root, id)?.is_none() && !package_exists(&root.join(id))?))
        {
            result.push(Installed {
                id: id.clone(),
                pacote: Some(pack.clone()),
                bundled: true,
            });
        }
    }
    Ok(result)
}

fn installed_local(root: &Path) -> Result<Vec<Installed>, String> {
    if !package_exists(root)? {
        return Ok(vec![]);
    }
    let mut ids = std::collections::BTreeSet::new();
    for entry in fs::read_dir(root).map_err(message)? {
        let name = entry
            .map_err(message)?
            .file_name()
            .to_string_lossy()
            .into_owned();
        let id = name
            .strip_prefix('.')
            .and_then(|s| {
                s.strip_suffix(".json")
                    .or_else(|| s.strip_suffix(".backup"))
            })
            .unwrap_or(&name);
        if valid_id(id) {
            ids.insert(id.to_owned());
        }
    }
    let mut result = Vec::new();
    for id in ids {
        let pacote = match state(root, &id) {
            Ok(Some(s)) => match s.current {
                Some(g) => Some(g.pack),
                None => continue,
            },
            Ok(None) => {
                let path = root.join(&id);
                if !path.join(format!("{id}.aff")).is_file()
                    || !path.join(format!("{id}.dic")).is_file()
                {
                    continue;
                }
                None
            }
            Err(_) => None,
        };
        result.push(Installed {
            id,
            pacote,
            bundled: false,
        });
    }
    Ok(result)
}
pub fn install(root: &Path, pack: &Pack, progress: impl FnMut(u64)) -> Result<(), String> {
    let bytes = download(&pack.url, pack.tamanho.min(ZIP_LIMIT), progress)?;
    accept(root, pack, &bytes)
}
fn accept(root: &Path, pack: &Pack, bytes: &[u8]) -> Result<(), String> {
    verify_bytes(pack, bytes)?;
    extract(root, pack, bytes)
}
fn verify_bytes(pack: &Pack, bytes: &[u8]) -> Result<(), String> {
    if pack.tamanho > ZIP_LIMIT
        || bytes.len() as u64 != pack.tamanho
        || format!("{:x}", Sha256::digest(bytes)) != pack.sha256
    {
        return Err("Pacote recusado: tamanho ou SHA-256 diferente do catálogo.".into());
    }
    Ok(())
}
#[path = "archive.rs"]
mod archive;
use archive::layout;
fn extract(root: &Path, pack: &Pack, bytes: &[u8]) -> Result<(), String> {
    let id = &pack.id;
    if !valid_id(id) {
        return Err("Idioma inválido.".into());
    }
    layout(bytes, id)?;
    let _lock = gate(root)?;
    let s = state(root, id)?.unwrap_or_default();
    let version = pack.versao.parse::<u64>().map_err(message)?;
    if let Some((base, _)) = bundled(id) {
        let min = base.versao.parse::<u64>().map_err(message)?;
        if version < min || (version == min && base.sha256 != pack.sha256) {
            return Err("Versão anterior ou conflitante com o pacote interno.".into());
        }
    }
    if version == 0 || version < s.floor || (version == s.floor && pack.sha256 != s.digest) {
        return Err("Versão antiga ou conflitante.".into());
    }
    let start = std::time::Instant::now();
    let stage = tempfile::Builder::new()
        .prefix(&format!(".gen-{id}-"))
        .tempdir_in(root)
        .map_err(message)?;
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(message)?;
    for name in [format!("{id}.aff"), format!("{id}.dic"), "LICENSE".into()] {
        let mut file = zip.by_name(&name).map_err(message)?;
        let mut output = File::create_new(stage.path().join(name)).map_err(message)?;
        let size = file.size();
        if io::copy(&mut file.by_ref().take(size + 1), &mut output).map_err(message)? != size {
            return Err("Arquivo inválido.".into());
        }
        output.sync_all().map_err(message)?;
    }
    let license =
        super::read_limited(&stage.path().join("LICENSE"), LICENSE_LIMIT).map_err(message)?;
    if license.contains(&0)
        || license.starts_with(b"#!")
        || license.starts_with(b"MZ")
        || license.starts_with(b"PK\x03\x04")
    {
        return Err("Licença inválida.".into());
    }
    let staged = DictionaryBytes::read(stage.path(), id)?;
    Engine::load(&staged, id).map_err(message)?;
    if start.elapsed() > Duration::from_secs(20) {
        return Err("Tempo de validação excedido.".into());
    }
    let g = Generation {
        dir: stage
            .path()
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned(),
        pack: pack.clone(),
        hashes: staged.hashes(&license),
    };
    drop(staged);
    sync_dir(stage.path())?;
    sync_dir(root)?;
    let previous = s
        .current
        .iter()
        .chain(&s.previous)
        .find(|p| verified_bytes(root, p).is_some())
        .cloned();
    let next = State {
        floor: version,
        digest: pack.sha256.clone(),
        current: Some(g),
        previous,
    };
    let _ = stage.keep();
    let retained = next.previous.as_ref().map(|g| g.dir.clone());
    publish(root, id, next)?;
    for old in s.current.iter().chain(&s.previous) {
        if retained.as_ref() != Some(&old.dir) {
            let _ = fs::remove_dir_all(root.join(&old.dir));
        }
    }
    Ok(())
}
fn package_exists(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() && !super::indirect(&meta) => Ok(true),
        Ok(_) => Err("Caminho do pacote inválido.".into()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(message(error)),
    }
}

pub fn remove(root: &Path, id: &str) -> Result<(), String> {
    if !valid_id(id) {
        return Err("Identificador de pacote inválido.".into());
    }
    let _lock = gate(root)?;
    if let Some(mut s) = state(root, id)? {
        let dirs = [s.current.take(), s.previous.take()];
        publish(root, id, s)?;
        for g in dirs.into_iter().flatten() {
            let _ = fs::remove_dir_all(root.join(g.dir));
        }
        return Ok(());
    }
    let path = root.join(id);
    if package_exists(&path)? {
        let temp = tempfile::tempdir_in(root).map_err(message)?;
        fs::rename(path, temp.path().join("removido")).map_err(message)?;
    }
    Ok(())
}

fn message(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::{write::SimpleFileOptions, CompressionMethod};

    fn fixture_zip(names: [&str; 3]) -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        for (name, contents) in
            names
                .into_iter()
                .zip(["SET UTF-8\n", "1\ncasa\n", "Licença de teste\n"])
        {
            writer.start_file(name, options).unwrap();
            writer.write_all(contents.as_bytes()).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn exige_assinatura_valida_sobre_o_catalogo_exato() {
        use ring::{
            rand::SystemRandom,
            signature::{Ed25519KeyPair, KeyPair},
        };

        fn key() -> Ed25519KeyPair {
            let pkcs8 = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).unwrap();
            Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).unwrap()
        }

        let signer = key();
        let public_key = signer.public_key().as_ref().try_into().unwrap();
        let payload = br#"{"versao":1,"pacotes":[]}"#;
        let signature = signer.sign(payload);
        let envelope = |data: &[u8], signature: &[u8]| {
            serde_json::to_vec(&serde_json::json!({
                "payload": STANDARD.encode(data),
                "signature": STANDARD.encode(signature),
            }))
            .unwrap()
        };
        let signed = envelope(payload, signature.as_ref());
        assert_eq!(verified_catalog(&signed, public_key).unwrap().versao, 1);
        assert!(verified_catalog(payload, public_key).is_err());
        assert!(verified_catalog(
            &envelope(br#"{"versao":1,"pacotes":[]} "#, signature.as_ref()),
            public_key
        )
        .is_err());
        assert!(verified_catalog(&envelope(payload, &[]), public_key).is_err());
        let stranger = key();
        assert!(
            verified_catalog(&signed, stranger.public_key().as_ref().try_into().unwrap()).is_err()
        );
    }

    #[test]
    fn instala_zip_canonico_e_rejeita_travessia_de_caminho() {
        let folder = tempfile::tempdir().unwrap();
        let root = folder.path().join("dicionarios");
        let mut pack = Pack {
            id: "pt-BR".into(),
            nome: "Português (Brasil)".into(),
            versao: "1".into(),
            url: "https://example.invalid/pt-BR.zip".into(),
            sha256: "a".repeat(64),
            tamanho: 0,
            origem: "a".repeat(40),
            licenca: "Licença de teste".into(),
        };
        let valid = fixture_zip(["pt-BR.aff", "pt-BR.dic", "LICENSE"]);
        extract(&root, &pack, &valid).unwrap();
        assert_eq!(
            installed(&root).unwrap()[0].pacote.as_ref().unwrap().versao,
            "1"
        );
        pack.versao = "2".into();
        let invalid = fixture_zip(["../pt-BR.aff", "pt-BR.dic", "LICENSE"]);
        assert!(extract(&root, &pack, &invalid).is_err());
        assert_eq!(
            installed(&root).unwrap()[0].pacote.as_ref().unwrap().versao,
            "1"
        );
        extract(&root, &pack, &valid).unwrap();
        assert_eq!(
            installed(&root).unwrap()[0].pacote.as_ref().unwrap().versao,
            "2"
        );
        remove(&root, "pt-BR").unwrap();
        assert!(installed(&root).unwrap().is_empty());
    }

    #[test]
    fn rejeita_hash_invalido_antes_de_criar_pasta() {
        use std::net::TcpListener;
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = server.local_addr().unwrap();
        let bytes = fixture_zip(["pt-BR.aff", "pt-BR.dic", "LICENSE"]);
        let size = bytes.len();
        let worker = std::thread::spawn(move || {
            let (mut socket, _) = server.accept().unwrap();
            let mut request = std::io::BufReader::new(&socket);
            use std::io::BufRead;
            loop {
                let mut line = String::new();
                if request.read_line(&mut line).unwrap() == 0 || line == "\r\n" {
                    break;
                }
            }
            write!(
                socket,
                "HTTP/1.1 200 OK\r\nContent-Length: {size}\r\nConnection: close\r\n\r\n"
            )
            .unwrap();
            socket.write_all(&bytes).unwrap();
        });
        let pack = Pack {
            id: "pt-BR".into(),
            nome: "Português (Brasil)".into(),
            versao: "1".into(),
            url: format!("http://{address}/pt-BR.zip"),
            sha256: "0".repeat(64),
            tamanho: size as u64,
            origem: "a".repeat(40),
            licenca: "Licença de teste".into(),
        };
        let folder = tempfile::tempdir().unwrap();
        let root = folder.path().join("dicionarios");
        assert!(install(&root, &pack, |_| {})
            .unwrap_err()
            .contains("SHA-256"));
        assert!(!root.exists());
        worker.join().unwrap();
    }
    #[test]
    fn rejects_redirects() {
        let first=checked_url("https://github.com/Astrojorn/anvil-space-dictionaries/releases/latest/download/catalog.json").unwrap();
        for bad in [
            "http://github.com",
            "https://localhost",
            "https://github.com.evil.invalid/",
            "https://127.0.0.1/",
            "https://user@github.com/Astrojorn/anvil-space-dictionaries/releases/download/foo",
            "https://github.com/other/releases/download/a",
            "file:///tmp",
        ] {
            assert!(next_url(&first, bad).is_err());
        }
        let tag=next_url(&first,"https://github.com/Astrojorn/anvil-space-dictionaries/releases/download/d1/catalog.json").unwrap();
        let asset=next_url(&tag,"https://release-assets.githubusercontent.com/github-production-release-asset/42/uuid?x=1").unwrap();
        assert!(next_url(&asset, first.as_str()).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn install_lock_releases_even_with_an_inherited_descriptor() {
        let tmp = tempfile::tempdir().unwrap();
        let guard = gate(tmp.path()).unwrap();
        let inherited = guard.0.try_clone().unwrap();
        assert!(gate(tmp.path()).is_err());
        drop(guard);
        let next = gate(tmp.path()).unwrap();
        drop(inherited);
        assert!(gate(tmp.path()).is_err());
        drop(next);
        assert!(gate(tmp.path()).is_ok());
    }

    #[test]
    fn interruption_and_rollback() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let b = fixture_zip(["pt-BR.aff", "pt-BR.dic", "LICENSE"]);
        let mut p = Pack {
            id: "pt-BR".into(),
            nome: "PT".into(),
            origem: "a".repeat(40),
            versao: "1".into(),
            url: String::new(),
            tamanho: b.len() as u64,
            sha256: format!("{:x}", Sha256::digest(&b)),
            licenca: "test".into(),
        };
        accept(root, &p, &b).unwrap();
        for n in 0..b.len() {
            assert!(layout(&b[..n], "pt-BR").is_err())
        }
        let mut duplicate = b.clone();
        for i in 0..duplicate.len() - 9 {
            if &duplicate[i..i + 9] == b"pt-BR.aff" {
                duplicate[i..i + 9].copy_from_slice(b"pt-BR.dic");
            }
        }
        assert!(layout(&duplicate, "pt-BR").is_err());
        for filename in ["bad.exe", "nested/x", "C:/escape", "/absolute", "../escape"] {
            assert!(layout(&fixture_zip([filename, "pt-BR.dic", "LICENSE"]), "pt-BR").is_err())
        }
        let pos = b.windows(4).position(|w| w == b"PK\x01\x02").unwrap();
        for (offset, mask) in [(41, 0x20), (39, 4), (40, 1), (24, 255), (28, 1)] {
            let mut bad = b.clone();
            bad[pos + offset] ^= mask;
            assert!(layout(&bad, "pt-BR").is_err())
        }
        let guard = gate(root).unwrap();
        assert!(accept(root, &p, &b).is_err());
        drop(guard);
        p.versao = "2".into();
        accept(root, &p, &b).unwrap();
        let (snapshot, _) = resolve(root, &p.id).unwrap().unwrap();
        let current = root.join(state(root, &p.id).unwrap().unwrap().current.unwrap().dir);
        fs::write(current.join("pt-BR.dic"), "truncated").unwrap();
        assert!(Engine::load(&snapshot, &p.id).unwrap().check("casa"));
        assert!(resolve(root, &p.id).unwrap().unwrap().1);
        p.versao = "1".into();
        assert!(accept(root, &p, &b).is_err());
        remove(root, &p.id).unwrap();
        assert!(accept(root, &p, &b).is_err());
        p.versao = "2".into();
        accept(root, &p, &b).unwrap();
    }
    #[test]
    #[ignore = "Requires the external test catalog and all five original dictionaries"]
    fn full_catalog_offline() {
        let root = tempfile::tempdir().unwrap();
        let dist = std::path::PathBuf::from(std::env::var_os("SPELL_TEST_DIST").unwrap());
        let public = STANDARD
            .decode(fs::read(dist.join("test-public.txt")).unwrap())
            .unwrap();
        let cat = verified_catalog(
            &fs::read(dist.join("test-catalog.json")).unwrap(),
            public.as_slice().try_into().unwrap(),
        )
        .unwrap();
        assert_eq!(cat.pacotes.len(), 5);
        for mut p in cat.pacotes {
            let b = fs::read(dist.join(format!("{}-{}.zip", p.id, p.versao))).unwrap();
            let old = std::env::var_os("SPELL_PREVIOUS_DIST").map(|dir| {
                let dir = std::path::PathBuf::from(dir);
                let key = STANDARD
                    .decode(fs::read(dir.join("test-public.txt")).unwrap())
                    .unwrap();
                let previous = verified_catalog(
                    &fs::read(dir.join("test-catalog.json")).unwrap(),
                    key.as_slice().try_into().unwrap(),
                )
                .unwrap();
                let before = previous.pacotes.into_iter().find(|x| x.id == p.id).unwrap();
                let bytes =
                    fs::read(dir.join(format!("{}-{}.zip", before.id, before.versao))).unwrap();
                accept(root.path(), &before, &bytes).unwrap();
                (before, bytes)
            });
            let now = std::time::Instant::now();
            accept(root.path(), &p, &b).unwrap();
            if let Some((before, bytes)) = old {
                assert!(accept(root.path(), &before, &bytes).is_err());
                println!(
                    "{} update {} -> {} and rollback rejected",
                    p.id, before.versao, p.versao
                );
            }
            let workspace = crate::Workspace::open(root.path().join("ws")).unwrap();
            let spell = crate::spell::SpellSet::load(workspace, root.path(), &[&p.id]).unwrap();
            let good = match p.id.as_str() {
                "en-US" => "children",
                "pt-BR" => "corações",
                "fr-FR" => "élèves",
                "es-ES" => "árboles",
                "ru-RU" => "книги",
                _ => panic!(),
            };
            assert_eq!(
                spell.check_words(&[good.into(), "zzzxxyy".into()]),
                ["zzzxxyy"]
            );
            println!("{} install+reopen {:?}", p.id, now.elapsed());
            p.tamanho += 1;
            assert!(accept(root.path(), &p, &b).is_err());
            remove(root.path(), &p.id).unwrap();
        }
    }

    #[test]
    fn interrupted_transfer() {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/a", server.local_addr().unwrap());
        let handle = std::thread::spawn(move || {
            let (mut s, _) = server.accept().unwrap();
            let mut buf = [0; 4096];
            let _ = s.read(&mut buf);
            let _ = s.write_all(
                b"HTTP/1.1 200 OK\r\nContent-Length: 300\r\nConnection: close\r\n\r\nshort",
            );
        });
        assert!(download(&url, 300, |_| {}).is_err());
        handle.join().unwrap();
    }
    #[test]
    fn durable_commit_boundaries() {
        use crate::Workspace;
        let b = fixture_zip(["pt-BR.aff", "pt-BR.dic", "LICENSE"]);
        let mut p = Pack {
            id: "pt-BR".into(),
            nome: "PT".into(),
            origem: "a".repeat(40),
            versao: "1".into(),
            url: String::new(),
            tamanho: b.len() as u64,
            sha256: format!("{:x}", Sha256::digest(&b)),
            licenca: "test".into(),
        };
        if let Some(root) = std::env::var_os("SPELL_CHILD_TEMP") {
            let root = Path::new(&root);
            assert!(root.join(".disposable").is_file());
            let ws = Workspace::open(root.join("ws")).unwrap();
            let point = std::env::var("ANVIL_TEST_CRASH")
                .or_else(|_| std::env::var("ANVIL_TEST_FULL"))
                .unwrap();
            if point.starts_with("personal") {
                assert!(crate::spell::personal::add(&ws, "segunda").is_err());
            } else {
                p.versao = "2".into();
                assert!(accept(root, &p, &b).is_err());
            }
            return;
        }
        for (kind, point) in [
            ("FULL", "personal-half"),
            ("FULL", "registry-before"),
            ("CRASH", "personal-half"),
            ("CRASH", "personal-after"),
            ("CRASH", "registry-before"),
            ("CRASH", "registry-after"),
        ] {
            let tmp = tempfile::tempdir().unwrap();
            let root = tmp.path();
            fs::write(root.join(".disposable"), "").unwrap();
            let ws = Workspace::open(root.join("ws")).unwrap();
            crate::spell::personal::add(&ws, "primeira").unwrap();
            accept(root, &p, &b).unwrap();
            let status = std::process::Command::new(std::env::current_exe().unwrap())
                .args(["--exact", "spell::packs::tests::durable_commit_boundaries"])
                .env("SPELL_CHILD_TEMP", root)
                .env(format!("ANVIL_TEST_{kind}"), point)
                .status()
                .unwrap();
            assert_eq!(status.code(), Some(if kind == "CRASH" { 83 } else { 0 }));
            let current = state(root, &p.id).unwrap().unwrap();
            assert_eq!(current.floor, if point == "registry-after" { 2 } else { 1 });
            assert!(verified_bytes(root, current.current.as_ref().unwrap()).is_some());
            let (_, words) = crate::spell::personal::read(&ws).unwrap();
            assert!(words.contains("primeira"));
            assert_eq!(words.contains("segunda"), point == "personal-after");
            println!("{kind} {point} verified");
        }
    }
    #[test]
    fn torn_records() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let b = fixture_zip(["pt-BR.aff", "pt-BR.dic", "LICENSE"]);
        let mut p = Pack {
            id: "pt-BR".into(),
            nome: "PT".into(),
            origem: "a".repeat(40),
            versao: "2".into(),
            url: String::new(),
            tamanho: b.len() as u64,
            sha256: format!("{:x}", Sha256::digest(&b)),
            licenca: "test".into(),
        };
        accept(root, &p, &b).unwrap();
        fs::write(root.join(".pt-BR.json"), "{").unwrap();
        assert!(resolve(root, &p.id).unwrap().is_some());
        p.versao = "1".into();
        assert!(accept(root, &p, &b).is_err());
        remove(root, &p.id).unwrap();
        fs::remove_file(root.join(".pt-BR.json")).unwrap();
        assert!(resolve(root, &p.id).unwrap().is_none());
        assert!(accept(root, &p, &b).is_err());
        fs::write(root.join(".pt-BR.backup"), "bad").unwrap();
        assert!(resolve(root, &p.id).is_err());
    }
}
