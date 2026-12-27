//! Motor offline de ortografia com dicionários Hunspell locais.
pub mod packs;
mod personal;
pub mod worker;
use worker::Engine;

use crate::{Error, Result, Workspace};
use encoding_rs::{Encoding, UTF_8};
use spellbook::{Dictionary, MAX_WORD_LEN};
use std::collections::{BTreeSet, HashSet};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::Path;
use unicode_normalization::UnicodeNormalization;

const AFFIX_LIMIT: u64 = 4 * 1024 * 1024;
const WORDLIST_LIMIT: u64 = 32 * 1024 * 1024;

pub struct SpellSet {
    workspace: Workspace,
    dictionaries: Vec<(String, Engine)>,
    personal: BTreeSet<String>,
}

impl SpellSet {
    /// A ordem dos identificadores define a prioridade das sugestões.
    /// Um pacote ausente não impede o app de funcionar offline.
    pub fn load(workspace: Workspace, directory: &Path, ids: &[&str]) -> Result<Self> {
        Self::load_inner(workspace, directory, ids, false).map(|v| v.0)
    }
    pub fn load_resilient(
        workspace: Workspace,
        directory: &Path,
        ids: &[&str],
    ) -> Result<(Self, Vec<String>)> {
        Self::load_inner(workspace, directory, ids, true)
    }
    fn load_inner(
        workspace: Workspace,
        directory: &Path,
        ids: &[&str],
        resilient: bool,
    ) -> Result<(Self, Vec<String>)> {
        let mut warnings = vec![];
        let mut dictionaries = vec![];
        let mut seen = HashSet::new();
        for &id in ids {
            if !valid_id(id) {
                return Err(Error::InvalidPath(id.into()));
            }
            if !seen.insert(id) {
                continue;
            }
            let result = packs::resolve(directory, id)
                .map_err(|e| invalid_pack(id, e))
                .and_then(|opt| {
                    opt.map(|(pack, recovered)| {
                        if recovered {
                            warnings.push(format!(
                                "{id}: usando a versão anterior. Reinstale o pacote."
                            ))
                        }
                        Engine::load(&pack, id)
                    })
                    .transpose()
                });
            match result {
                Ok(Some(dict)) => dictionaries.push((id.to_owned(), dict)),
                Ok(None) => {}
                Err(e) if resilient => warnings.push(e.to_string()),
                Err(e) => return Err(e),
            }
        }
        let personal = match personal::read(&workspace) {
            Ok((_, words)) => words,
            Err(e) if resilient => {
                warnings.push(e.to_string());
                if let Ok(words) = personal::recovery(&workspace) {
                    warnings.push("Dicionário pessoal em modo de leitura pela cópia anterior em .tela/dicionario-pessoal.bak.".into());
                    words
                } else {
                    BTreeSet::new()
                }
            }
            Err(e) => return Err(e),
        };
        Ok((
            Self {
                workspace,
                dictionaries,
                personal,
            },
            warnings,
        ))
    }

    pub fn active(&self) -> impl Iterator<Item = &str> {
        self.dictionaries.iter().map(|(id, _)| id.as_str())
    }

    pub fn check_words(&self, words: &[String]) -> Vec<String> {
        if self.dictionaries.is_empty() {
            return Vec::new();
        }
        let mut errors = Vec::new();
        for chunk in words.chunks(512) {
            let mut remaining: Vec<_> = chunk
                .iter()
                .filter(|word| !ignored(word))
                .filter_map(|word| {
                    let normalized = word.nfc().collect::<String>();
                    (!self.personal.contains(&normalized.to_lowercase()))
                        .then_some((word, normalized))
                })
                .collect();
            let mut available = false;
            for (_, dictionary) in &self.dictionaries {
                if remaining.is_empty() {
                    break;
                }
                let request = remaining
                    .iter()
                    .map(|(_, word)| word.clone())
                    .collect::<Vec<_>>();
                if let Some(bits) = dictionary.check_many(&request) {
                    available = true;
                    let mut accepted = bits.into_iter();
                    remaining.retain(|_| !accepted.next().unwrap_or(false));
                }
            }
            if available {
                errors.extend(remaining.into_iter().map(|(word, _)| word.clone()));
            }
        }
        errors
    }

    pub fn suggest(&self, word: &str, limit: usize) -> Vec<String> {
        if limit == 0 || word.len() > 128 || self.accepts(word) {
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
        let (added, words) = personal::add(&self.workspace, &word.nfc().collect::<String>())?;
        self.personal = words;
        Ok(added)
    }

    fn accepts(&self, word: &str) -> bool {
        if ignored(word) {
            return true;
        }
        let normalized;
        let word = if word.is_ascii() {
            word
        } else {
            normalized = word.nfc().collect::<String>();
            &normalized
        };
        self.dictionaries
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

fn parse_dictionary(pack: &packs::DictionaryBytes, id: &str) -> Result<Dictionary> {
    let aff = pack.aff.as_slice();
    let dic = pack.dic.as_slice();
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
    let aff = decode(id, encoding, aff)?;
    let dic = decode(id, encoding, dic)?;
    let words = dic.trim_start_matches('\u{feff}');
    let count = words
        .lines()
        .next()
        .and_then(|l| l.trim().parse::<usize>().ok())
        .unwrap_or(0);
    if !(1..=600_000).contains(&count)
        || words.lines().count() > 600_001
        || [aff.as_ref(), words]
            .iter()
            .any(|s| s.contains('\0') || s.lines().any(|l| l.len() > 8192))
        || aff.lines().any(|l| {
            l.split_ascii_whitespace()
                .take(4)
                .any(|v| v.len() >= 7 && v.bytes().all(|b| b.is_ascii_digit()))
        })
    {
        return Err(invalid_pack(id, "Dados fora dos limites do corretor."));
    }
    let dictionary = Dictionary::new(
        aff.trim_start_matches('\u{feff}'),
        dic.trim_start_matches('\u{feff}'),
    )
    .map_err(|error| invalid_pack(id, error))?;
    Ok(dictionary)
}

fn indirect(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
    }
    #[cfg(not(windows))]
    meta.file_type().is_symlink()
}

fn read_limited(path: &Path, limit: u64) -> Result<Vec<u8>> {
    let meta = fs::symlink_metadata(path)?;
    if indirect(&meta) || !meta.is_file() || meta.len() > limit {
        return Err(Error::InvalidPath(path.display().to_string()));
    }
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

#[cfg(test)]
fn fault(point: &str) -> io::Result<()> {
    if std::env::var("ANVIL_TEST_CRASH").as_deref() == Ok(point) {
        std::process::exit(83)
    }
    if std::env::var("ANVIL_TEST_FULL").as_deref() == Ok(point) {
        return Err(io::ErrorKind::StorageFull.into());
    }
    Ok(())
}
