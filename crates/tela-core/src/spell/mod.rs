//! Motor offline de ortografia com dicionários Hunspell locais.
pub mod packs;
mod personal;

use crate::{Error, Result, Workspace};
use encoding_rs::{Encoding, UTF_8};
use spellbook::{Dictionary, MAX_WORD_LEN};
use std::collections::{BTreeSet, HashSet};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::Path;

const AFFIX_LIMIT: u64 = 4 * 1024 * 1024;
const WORDLIST_LIMIT: u64 = 32 * 1024 * 1024;

pub struct SpellSet {
    workspace: Workspace,
    dictionaries: Vec<(String, Dictionary)>,
    personal: BTreeSet<String>,
}

impl SpellSet {
    /// A ordem dos identificadores define a prioridade das sugestões.
    /// Um pacote ausente não impede o app de funcionar offline.
    pub fn load(workspace: Workspace, directory: &Path, ids: &[&str]) -> Result<Self> {
        let mut dictionaries = Vec::new();
        let mut seen = HashSet::new();
        for &id in ids {
            if !valid_id(id) {
                return Err(Error::InvalidPath(id.into()));
            }
            if !seen.insert(id) {
                continue;
            }
            let pack = directory.join(id);
            match fs::metadata(&pack) {
                Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
                Err(error) => return Err(error.into()),
                Ok(meta) if !meta.is_dir() => return Err(Error::InvalidPath(id.into())),
                Ok(_) => {}
            }

            let dictionary = load_dictionary(&pack, id)?;
            dictionaries.push((id.to_owned(), dictionary));
        }
        let (_, personal) = personal::read(&workspace)?;
        Ok(Self {
            workspace,
            dictionaries,
            personal,
        })
    }

    pub fn active(&self) -> impl Iterator<Item = &str> {
        self.dictionaries.iter().map(|(id, _)| id.as_str())
    }

    pub fn check_words(&self, words: &[String]) -> Vec<String> {
        if self.dictionaries.is_empty() {
            return Vec::new();
        }
        words
            .iter()
            .filter(|word| !self.accepts(word))
            .cloned()
            .collect()
    }

    pub fn suggest(&self, word: &str, limit: usize) -> Vec<String> {
        if limit == 0 || self.accepts(word) {
            return Vec::new();
        }
        let mut results = Vec::new();
        let mut seen = HashSet::new();
        let mut suggestions = Vec::new();
        for (_, dictionary) in &self.dictionaries {
            dictionary.suggest(word, &mut suggestions);
            for candidate in suggestions.drain(..) {
                if seen.insert(candidate.clone()) {
                    results.push(candidate);
                    if results.len() == limit {
                        return results;
                    }
                }
            }
        }
        results
    }

    pub fn add_personal(&mut self, word: &str) -> Result<bool> {
        let (added, words) = personal::add(&self.workspace, word)?;
        self.personal = words;
        Ok(added)
    }

    fn accepts(&self, word: &str) -> bool {
        ignored(word)
            || self
                .dictionaries
                .iter()
                .any(|(_, dictionary)| dictionary.check(word))
            || self.personal.contains(&word.to_lowercase())
    }
}

pub fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 32
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
}

fn load_dictionary(pack: &Path, id: &str) -> Result<Dictionary> {
    let aff = read_limited(&pack.join(format!("{id}.aff")), AFFIX_LIMIT)?;
    let dic = read_limited(&pack.join(format!("{id}.dic")), WORDLIST_LIMIT)?;
    let label = aff
        .strip_prefix(b"\xef\xbb\xbf")
        .unwrap_or(&aff)
        .split(|&byte| byte == b'\n')
        .find_map(|line| {
            let mut parts = line
                .split(|byte| byte.is_ascii_whitespace())
                .filter(|part| !part.is_empty());
            (parts.next()? == b"SET").then(|| parts.next()).flatten()
        });
    let encoding = match label {
        Some(label) => Encoding::for_label(label)
            .ok_or_else(|| invalid_pack(id, "codificação desconhecida"))?,
        None => UTF_8,
    };
    let aff = decode(id, encoding, &aff)?;
    let dic = decode(id, encoding, &dic)?;
    let dictionary = Dictionary::new(
        aff.trim_start_matches('\u{feff}'),
        dic.trim_start_matches('\u{feff}'),
    )
    .map_err(|error| invalid_pack(id, error))?;
    Ok(dictionary)
}

fn read_limited(path: &Path, limit: u64) -> Result<Vec<u8>> {
    let file = File::open(path)?;
    if !file.metadata()?.is_file() {
        return Err(Error::InvalidPath(path.display().to_string()));
    }
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return Err(Error::TooLarge(path.display().to_string()));
    }
    Ok(bytes)
}

fn invalid_pack(id: &str, error: impl std::fmt::Display) -> Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        format!("Dicionário {id}: {error}"),
    )
    .into()
}

fn decode<'a>(
    id: &str,
    encoding: &'static Encoding,
    bytes: &'a [u8],
) -> Result<std::borrow::Cow<'a, str>> {
    encoding
        .decode_without_bom_handling_and_without_replacement(bytes)
        .ok_or_else(|| invalid_pack(id, "o conteúdo não confere com a codificação declarada"))
}

fn ignored(word: &str) -> bool {
    if word.len() > MAX_WORD_LEN || word.chars().nth(1).is_none() {
        return true;
    }
    let hex = word.strip_prefix('#').unwrap_or(word);
    let is_hex = (matches!(hex.len(), 6 | 8)
        || (word.starts_with('#') && matches!(hex.len(), 3 | 4)))
        && hex.bytes().all(|byte| byte.is_ascii_hexdigit());
    word.contains("://")
        || word
            .get(..4)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("www."))
        || word.contains('@')
        || word.chars().any(char::is_numeric)
        || is_hex
        || (word.chars().any(char::is_uppercase) && !word.chars().any(char::is_lowercase))
}

fn personal_word(word: &str) -> Option<&str> {
    let word = word.trim();
    let mut chars = word.chars();
    let first = chars.next()?;
    (word.len() <= MAX_WORD_LEN
        && first.is_alphabetic()
        && word.ends_with(char::is_alphabetic)
        && chars
            .all(|character| character.is_alphabetic() || matches!(character, '-' | '\'' | '’')))
    .then_some(word)
}
