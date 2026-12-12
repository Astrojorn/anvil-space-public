use crate::{Error, Result, Workspace};
use std::collections::BTreeSet;

const FILE: &str = "dicionario-pessoal.md";
const HEADER: &str = "---\ntela: 1\nkind: dicionario-pessoal\n---\n\n# Dicionário pessoal\n\n";
const LIMIT: u64 = 1024 * 1024;

pub(super) fn read(workspace: &Workspace) -> Result<(String, BTreeSet<String>)> {
    let source = match workspace.stat(FILE)? {
        None => String::new(),
        Some(stat) if stat.size > LIMIT => return Err(Error::TooLarge(FILE.into())),
        Some(_) => workspace.read_text(FILE)?,
    };
    let words = source
        .lines()
        .filter_map(|line| line.strip_prefix("- "))
        .filter_map(super::personal_word)
        .map(|word| word.to_lowercase())
        .collect();
    Ok((source, words))
}

pub(super) fn add(workspace: &Workspace, word: &str) -> Result<(bool, BTreeSet<String>)> {
    let word = super::personal_word(word).ok_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Digite uma única palavra.",
        )
    })?;
    let (mut source, mut words) = read(workspace)?;
    if !words.insert(word.to_lowercase()) {
        return Ok((false, words));
    }
    if source.is_empty() {
        source.push_str(HEADER);
    } else if !source.ends_with('\n') {
        source.push('\n');
    }
    source.push_str("- ");
    source.push_str(word);
    source.push('\n');
    if source.len() as u64 > LIMIT {
        return Err(Error::TooLarge(FILE.into()));
    }
    workspace.write_text(FILE, &source)?;
    Ok((true, words))
}
