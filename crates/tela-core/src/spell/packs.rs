use super::{load_dictionary, valid_id, AFFIX_LIMIT, WORDLIST_LIMIT};
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::signature::{UnparsedPublicKey, ED25519};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Cursor, Read, Write};
use std::path::{Component, Path};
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
                || pack.versao.trim().is_empty()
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

fn checked_url(raw: &str) -> Result<url::Url, String> {
    let url = url::Url::parse(raw).map_err(message)?;
    let test_http = cfg!(test)
        && url.scheme() == "http"
        && matches!(url.host_str(), Some("127.0.0.1" | "[::1]" | "localhost"));
    if url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || !(url.scheme() == "https" || test_http)
    {
        return Err("Use HTTPS no catálogo e nos pacotes, sem credenciais na URL.".into());
    }
    Ok(url)
}

fn download(raw: &str, limit: u64, mut progress: impl FnMut(u64)) -> Result<Vec<u8>, String> {
    let url = checked_url(raw)?;
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(55)))
        .max_redirects(0)
        .build()
        .into();
    let mut response = agent.get(url.as_str()).call().map_err(message)?;
    let mut input = response.body_mut().as_reader().take(limit + 1);
    let mut bytes = Vec::new();
    let mut chunk = [0; 32 * 1024];
    loop {
        let count = input.read(&mut chunk).map_err(message)?;
        if count == 0 {
            break;
        }
        bytes.extend_from_slice(&chunk[..count]);
        if bytes.len() as u64 > limit {
            return Err("Download excede o limite do pacote.".into());
        }
        progress(bytes.len() as u64);
    }
    Ok(bytes)
}

pub fn installed(root: &Path) -> Result<Vec<Installed>, String> {
    let entries = match fs::read_dir(root) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(message(error)),
    };
    let mut result = Vec::new();
    for entry in entries {
        let entry = entry.map_err(message)?;
        let id = entry.file_name().to_string_lossy().into_owned();
        let path = entry.path();
        if !valid_id(&id)
            || !entry.file_type().map_err(message)?.is_dir()
            || !path.join(format!("{id}.aff")).is_file()
            || !path.join(format!("{id}.dic")).is_file()
        {
            continue;
        }
        let pacote = File::open(path.join("pacote.json"))
            .ok()
            .and_then(|file| serde_json::from_reader::<_, Pack>(file.take(16 * 1024)).ok())
            .filter(|pack| pack.id == id);
        result.push(Installed { id, pacote });
    }
    result.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(result)
}

pub fn install(root: &Path, pack: &Pack, progress: impl FnMut(u64)) -> Result<(), String> {
    let bytes = download(&pack.url, ZIP_LIMIT, progress)?;
    if (pack.tamanho > 0 && bytes.len() as u64 != pack.tamanho)
        || !format!("{:x}", Sha256::digest(&bytes)).eq_ignore_ascii_case(&pack.sha256)
    {
        return Err("Pacote recusado: tamanho ou SHA-256 diferente do catálogo.".into());
    }
    extract(root, pack, &bytes)
}

fn extract(root: &Path, pack: &Pack, bytes: &[u8]) -> Result<(), String> {
    if !valid_id(&pack.id) {
        return Err("Identificador de pacote inválido.".into());
    }
    fs::create_dir_all(root).map_err(message)?;
    let temp = tempfile::tempdir_in(root).map_err(message)?;
    let stage = temp.path().join("novo");
    fs::create_dir(&stage).map_err(message)?;
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(message)?;
    if zip.len() > 12 {
        return Err("O ZIP contém arquivos extras.".into());
    }
    let aff = format!("{}.aff", pack.id);
    let dic = format!("{}.dic", pack.id);
    let files = [
        (aff.as_str(), AFFIX_LIMIT),
        (dic.as_str(), WORDLIST_LIMIT),
        ("LICENSE", LICENSE_LIMIT),
        ("pacote.json", 16 * 1024),
    ];
    let mut seen = HashSet::new();
    for index in 0..zip.len() {
        let mut file = zip.by_index(index).map_err(message)?;
        let raw = file.name().map_err(message)?;
        if raw.contains('\\')
            || raw
                .split('/')
                .any(|part| part == ".." || part.contains(':'))
            || file.is_symlink()
        {
            return Err("Caminho inválido no ZIP.".into());
        }
        let path = file.enclosed_name().ok_or("Caminho inválido no ZIP.")?;
        let components: Vec<_> = path.components().collect();
        let name = match components.as_slice() {
            [Component::Normal(dir)] if file.is_dir() && *dir == std::ffi::OsStr::new(&pack.id) => {
                continue
            }
            [Component::Normal(name)] if file.is_file() => name.to_str(),
            [Component::Normal(dir), Component::Normal(name)]
                if file.is_file() && *dir == std::ffi::OsStr::new(&pack.id) =>
            {
                name.to_str()
            }
            _ => None,
        }
        .ok_or("Layout inválido no ZIP.")?;
        let &(name, cap) = files
            .iter()
            .find(|(expected, _)| *expected == name)
            .ok_or("Arquivo inesperado no ZIP.")?;
        if file.size() > cap || !seen.insert(name) {
            return Err("Arquivo repetido ou grande demais no ZIP.".into());
        }
        let mut output = File::create(stage.join(name)).map_err(message)?;
        if io::copy(&mut file.by_ref().take(cap + 1), &mut output).map_err(message)? > cap {
            return Err("Arquivo grande demais no ZIP.".into());
        }
        output.sync_all().map_err(message)?;
    }
    if !["LICENSE", &aff, &dic]
        .iter()
        .all(|name| seen.contains(name))
    {
        return Err("O pacote precisa incluir o par Hunspell e o arquivo LICENSE.".into());
    }
    load_dictionary(&stage, &pack.id).map_err(message)?;
    File::create(stage.join("pacote.json"))
        .and_then(|mut file| file.write_all(&serde_json::to_vec_pretty(pack)?))
        .map_err(message)?;

    let destination = root.join(&pack.id);
    let backup = temp.path().join("anterior");
    let exists = package_exists(&destination)?;
    if exists {
        fs::rename(&destination, &backup).map_err(message)?;
    }
    if let Err(error) = fs::rename(&stage, &destination) {
        if exists && fs::rename(&backup, &destination).is_err() {
            let recovery = temp.keep();
            return Err(format!(
                "Falha ao publicar o pacote. Cópia anterior em {}: {error}",
                recovery.display()
            ));
        }
        return Err(message(error));
    }
    Ok(())
}

fn package_exists(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() && !meta.file_type().is_symlink() => Ok(true),
        Ok(_) => Err("Caminho do pacote inválido.".into()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(message(error)),
    }
}

pub fn remove(root: &Path, id: &str) -> Result<(), String> {
    if !valid_id(id) {
        return Err("Identificador de pacote inválido.".into());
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
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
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
    fn instala_zip_comprimido_e_rejeita_travessia_de_caminho() {
        let folder = tempfile::tempdir().unwrap();
        let root = folder.path().join("dicionarios");
        let mut pack = Pack {
            id: "pt-BR".into(),
            nome: "Português (Brasil)".into(),
            versao: "1".into(),
            url: "https://example.invalid/pt-BR.zip".into(),
            sha256: String::new(),
            tamanho: 0,
            licenca: "Licença de teste".into(),
        };
        let valid = fixture_zip(["pt-BR/pt-BR.aff", "pt-BR/pt-BR.dic", "pt-BR/LICENSE"]);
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
}
