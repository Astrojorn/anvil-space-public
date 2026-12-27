use crate::{Error, Result, Workspace};
use sha2::{Digest, Sha256};
use std::{collections::BTreeSet, io::Write};
use unicode_normalization::UnicodeNormalization;
const FILE: &str = "dicionario-pessoal.md";
const BACKUP: &str = ".tela/dicionario-pessoal.bak";
const HEADER: &str = "---\ntela: 1\nkind: dicionario-pessoal\n---\n\n# Dicionário pessoal\n\n";
const LIMIT: u64 = 1024 * 1024;
const MARK: &str = "<!-- anvil-sha256 ";
fn damaged() -> Error {
    super::invalid_pack("pessoal", "Arquivo danificado. O original foi preservado.")
}
fn decode(text: &str) -> Result<(String, BTreeSet<String>)> {
    let clean = text.replace("\r\n", "\n");
    let body = clean.strip_prefix(HEADER).ok_or_else(damaged)?;
    let data = if let Some(marked) = body.strip_prefix(MARK) {
        let (hash, data) = marked.split_once(" -->\n").ok_or_else(damaged)?;
        if hash != format!("{:x}", Sha256::digest(data.as_bytes())) {
            return Err(damaged());
        }
        data
    } else {
        body
    };
    if data.trim().is_empty() || data.contains('\0') {
        return Err(damaged());
    }
    let mut words = BTreeSet::new();
    for line in data.lines().filter(|l| !l.trim().is_empty()) {
        let word = line
            .strip_prefix("- ")
            .and_then(super::personal_word)
            .ok_or_else(damaged)?;
        words.insert(word.nfc().collect::<String>().to_lowercase());
    }
    Ok((data.to_owned(), words))
}
fn load(workspace: &Workspace, path: &str) -> Result<(String, BTreeSet<String>)> {
    let data = super::read_limited(&workspace.resolve(path)?, LIMIT)?;
    decode(std::str::from_utf8(&data).map_err(|_| damaged())?)
}
pub(super) fn recovery(workspace: &Workspace) -> Result<BTreeSet<String>> {
    load(workspace, BACKUP).map(|(_, words)| words)
}
pub(super) fn read(workspace: &Workspace) -> Result<(String, BTreeSet<String>)> {
    match workspace.stat(FILE)? {
        None => Ok(Default::default()),
        Some(_) => load(workspace, FILE),
    }
}
fn encode(data: &str) -> String {
    format!(
        "{HEADER}{MARK}{:x} -->\n{data}",
        Sha256::digest(data.as_bytes())
    )
}
pub(super) fn add(workspace: &Workspace, word: &str) -> Result<(bool, BTreeSet<String>)> {
    let word = super::personal_word(word).ok_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Digite uma única palavra.",
        )
    })?;
    let _guard = workspace.lock_mutations()?;
    let (mut data, mut words) = read(workspace)?;
    if !words.insert(word.to_lowercase()) {
        return Ok((false, words));
    }
    let old = (!data.is_empty()).then(|| encode(&data));
    if !data.is_empty() && !data.ends_with('\n') {
        data.push('\n')
    }
    data.push_str("- ");
    data.push_str(word);
    data.push('\n');
    let source = encode(&data);
    if source.len() as u64 > LIMIT {
        return Err(Error::TooLarge(FILE.into()));
    }
    if let Some(previous) = old {
        workspace.write_text(BACKUP, &previous)?;
    }
    workspace.write_file(FILE, |file| {
        let (a, b) = source.as_bytes().split_at(source.len() / 2);
        file.write_all(a)?;
        #[cfg(test)]
        super::fault("personal-half")?;
        file.write_all(b)
    })?;
    #[cfg(unix)]
    std::fs::File::open(workspace.root())?.sync_all()?;
    #[cfg(test)]
    super::fault("personal-after")?;
    Ok((true, words))
}
