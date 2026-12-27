//! Incremental in-memory search. Only the filesystem manifest is walked per query.
use crate::{
    block_search::Index, is_synced_directory, mcp::fields, search_location, BlockFilter, Hit,
    SearchKind, SearchOptions, Workspace, SEARCH_MAX_FILE,
};
use regex::Regex;
use std::{
    collections::HashMap,
    fs,
    sync::{Arc, LazyLock},
    time::SystemTime,
};
use tela_format::{normalize, scan_board};
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

#[derive(Debug, Default)]
pub(crate) struct Cache {
    entries: HashMap<String, (SystemTime, u64, Arc<Document>)>,
    bytes: usize,
}
#[derive(Debug)]
struct Document {
    raw: String,
    folded: String,
}
pub(crate) struct Found {
    pub hit: Hit,
    pub kind: String,
}
#[derive(Default)]
pub(crate) struct Results {
    pub hits: Vec<Found>,
    pub skipped: usize,
    pub more: bool,
}
pub(crate) fn fold(s: &str) -> String {
    if s.is_ascii() {
        return s.to_ascii_lowercase();
    }
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        if ch.is_ascii() {
            out.push(ch.to_ascii_lowercase())
        } else {
            unicode_normalization::char::decompose_canonical(ch, |c| {
                if !is_combining_mark(c) {
                    out.extend(c.to_lowercase())
                }
            });
        }
    }
    out
}
pub(crate) fn clean(s: &str) -> String {
    static TAGS: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)</?(?:span|b|i|strong|em|mark|u|s|br|font|sup|sub|div|p)\b[^>]*>").unwrap()
    });
    if !s.contains('<') {
        return s.trim().to_owned();
    }
    TAGS.replace_all(s, "").trim().to_owned()
}
fn snippet(s: &str, q: &str) -> Option<String> {
    let pos = fold(s).find(q)?;
    let skip = if pos <= 65 {
        0
    } else {
        let mut count = 0;
        s.chars()
            .take_while(|c| {
                count += std::iter::once(*c)
                    .nfd()
                    .filter(|c| !is_combining_mark(*c))
                    .flat_map(char::to_lowercase)
                    .map(char::len_utf8)
                    .sum::<usize>();
                count <= pos
            })
            .count()
            .saturating_sub(50)
    };
    let mut chars = s.chars().skip(skip);
    let mut out = String::new();
    if skip > 0 {
        out.push('…')
    }
    out.extend(chars.by_ref().take(200.max(q.chars().count() + 60)));
    if chars.next().is_some() {
        out.push('…')
    }
    Some(out)
}
fn structured_text(v: &serde_json::Value, out: &mut String) {
    match v {
        serde_json::Value::String(s) => {
            out.push_str(s);
            out.push(' ')
        }
        serde_json::Value::Number(n) => {
            out.push_str(&n.to_string());
            out.push(' ')
        }
        serde_json::Value::Array(a) => {
            for v in a {
                structured_text(v, out)
            }
        }
        serde_json::Value::Object(o) => {
            for (k, v) in o {
                if !matches!(
                    k.as_str(),
                    "id" | "topicId" | "version" | "color" | "type" | "width"
                ) {
                    structured_text(v, out)
                }
            }
        }
        _ => (),
    }
}
impl Workspace {
    fn indexed(&self, path: &str, meta: &fs::Metadata) -> crate::Result<Arc<Document>> {
        let modified = meta.modified()?;
        let size = meta.len();
        if let Ok(cache) = self.search_cache.lock() {
            if let Some((t, len, doc)) = cache.entries.get(path) {
                if *t == modified && *len == size {
                    return Ok(doc.clone());
                }
            }
        }
        let source = self.read_text(path)?;
        if source.len() as u64 > SEARCH_MAX_FILE {
            return Err(crate::Error::TooLarge(path.to_string()));
        }
        let raw = if source.contains('\r') {
            normalize(&source).into_owned()
        } else {
            source
        };
        let folded = if raw.contains('<') {
            fold(&clean(&raw))
        } else {
            fold(&raw)
        };
        let doc = Arc::new(Document { folded, raw });
        let weight = doc.raw.len() + doc.folded.len() + path.len() + 160;
        if let Ok(mut cache) = self.search_cache.lock() {
            if let Some((_, _, prev)) = cache.entries.remove(path) {
                cache.bytes -= prev.raw.len() + prev.folded.len() + path.len() + 160;
            }
            if cache.bytes + weight > 64 * 1024 * 1024 {
                // Retain the hot prefix instead of evicting it on every full scan.
                return Ok(doc);
            }
            cache.bytes += weight;
            cache
                .entries
                .insert(path.to_string(), (modified, size, doc.clone()));
        }
        Ok(doc)
    }
    pub(crate) fn indexed_search(
        &self,
        query: &str,
        options: &SearchOptions,
        filter: Option<&str>,
        mut offset: usize,
        limit: usize,
        mcp: bool,
    ) -> crate::Result<Results> {
        let mut result = Results::default();
        let term = fold(query.trim());
        if limit == 0 || (term.is_empty() && options.block.is_none() && filter.is_none()) {
            return Ok(result);
        }
        let base = options.page.as_deref().unwrap_or("");
        let direct = options.page.is_some() && !options.descendants;
        let mut dirs = vec![(self.resolve(base)?, base.to_owned())];
        let mut seen = std::collections::HashSet::new();
        while let Some((dir, prefix)) = dirs.pop() {
            let Ok(rd) = fs::read_dir(dir) else {
                result.skipped += 1;
                continue;
            };
            let mut entries: Vec<_> = rd
                .filter_map(|e| e.map_err(|_| result.skipped += 1).ok())
                .collect();
            entries.sort_by_cached_key(|e| e.file_name());
            for entry in entries {
                let Ok(name) = entry.file_name().into_string() else {
                    continue;
                };
                if name.starts_with('.') && !(prefix.is_empty() && is_synced_directory(&name)) {
                    continue;
                }
                let Ok(meta) = entry.metadata() else {
                    result.skipped += 1;
                    continue;
                };
                if meta.is_symlink() {
                    continue;
                }
                #[cfg(windows)]
                {
                    use std::os::windows::fs::MetadataExt;
                    if meta.file_attributes() & 0x400 != 0 {
                        continue;
                    }
                }
                let path = if prefix.is_empty() {
                    name.clone()
                } else {
                    format!("{prefix}/{name}")
                };
                if meta.is_dir() {
                    if !direct || (prefix == base && name == "docs") {
                        dirs.push((entry.path(), path))
                    }
                    continue;
                }
                if !meta.is_file() || !name.to_ascii_lowercase().ends_with(".md") {
                    continue;
                }
                let (kind, owner) = search_location(&path);
                let board = kind == SearchKind::Page;
                if (mcp && !matches!(kind, SearchKind::Page | SearchKind::Document))
                    || options.kind.is_some_and(|k| k != kind)
                    || (direct && owner != base)
                    || (!board && (filter.is_some() || options.block.is_some()))
                {
                    continue;
                }
                if meta.len() > SEARCH_MAX_FILE || (mcp && !board && meta.len() > 1024 * 1024) {
                    result.skipped += 1;
                    continue;
                }
                let Ok(doc) = self.indexed(&path, &meta) else {
                    result.skipped += 1;
                    continue;
                };
                if !doc.folded.contains(&term)
                    && options.block.is_none()
                    && !(board && doc.raw.contains("\\u"))
                {
                    continue;
                }
                let mut push = |hit: Hit, kind: &str| {
                    if offset > 0 {
                        offset -= 1;
                        return false;
                    }
                    if result.hits.len() >= limit {
                        result.more = true;
                        return true;
                    }
                    result.hits.push(Found {
                        hit,
                        kind: kind.to_owned(),
                    });
                    false
                };
                let raw = doc.raw.as_str();
                let synced = is_synced_directory(&prefix);
                if let Some(block) = options.block {
                    let index = Index::new(raw, synced, options.suggestions);
                    for h in index.filtered(&path, &term, block, options.suggestions) {
                        if !options.suggestions && !seen.insert(format!("{}:{:?}", path, h.card_id))
                        {
                            continue;
                        }
                        if options.suggestions && !seen.insert(fold(&h.text)) {
                            continue;
                        }
                        if push(
                            h,
                            if matches!(block, BlockFilter::Rating) {
                                "rating"
                            } else {
                                "tag"
                            },
                        ) {
                            return Ok(result);
                        }
                    }
                    continue;
                }
                let mut top = raw;
                let parsed = board.then(|| scan_board(raw));
                if let Some(ref b) = parsed {
                    top = b.frontmatter
                }
                if filter.is_none() {
                    let mut header = !board && raw.starts_with("---\n");
                    for (i, line) in top.lines().enumerate() {
                        let mut text = line.trim();
                        if header && i > 0 && text == "---" {
                            header = false;
                            continue;
                        }
                        if board || header {
                            let Some(title) = text.strip_prefix("title:") else {
                                continue;
                            };
                            text = title.trim().trim_matches('"');
                        }
                        if let Some(text) = snippet(&clean(text), &term) {
                            if push(
                                Hit {
                                    path: path.clone(),
                                    line: i + 1 + usize::from(board),
                                    text,
                                    card_id: None,
                                    context: vec![],
                                },
                                if board { "space" } else { "document" },
                            ) {
                                return Ok(result);
                            }
                            if board || mcp {
                                break;
                            }
                        }
                    }
                }
                let Some(b) = parsed else { continue };
                let relations = options.contextual
                    && (synced
                        || ["groupId=", "contactId=", "type=arrow", "type=\"arrow\""]
                            .iter()
                            .any(|m| raw.contains(m)));
                let mut graph = None;
                for card in b.cards {
                    if !term.is_empty()
                        && !card.body.contains('<')
                        && !card.body.contains('\\')
                        && !fold(card.body).contains(&term)
                        && !fold(card.attrs).contains(&term)
                    {
                        continue;
                    }
                    let attrs = fields(card.attrs);
                    let Some(id) = attrs.get("id") else { continue };
                    let typ = attrs.get("type").map_or("", String::as_str);
                    if filter == Some(":owners") {
                        if attrs.get("topicId").is_some_and(|v| v == &term)
                            || (typ == "database" && card.body.contains(&term))
                        {
                            if push(
                                Hit {
                                    path: path.clone(),
                                    line: card.first_line,
                                    text: String::new(),
                                    card_id: Some(id.clone()),
                                    context: vec![],
                                },
                                typ,
                            ) {
                                return Ok(result);
                            }
                        }
                        continue;
                    }
                    if filter.is_some_and(|f| f != typ) {
                        continue;
                    }
                    let mut text = if matches!(typ, "table" | "database" | "database-query") {
                        let mut s = String::new();
                        if let Ok(v) = crate::mcp::canvas::db_payload(card.body) {
                            structured_text(&v, &mut s)
                        }
                        s
                    } else {
                        card.body.trim().to_owned()
                    };
                    for key in [
                        "audioTitle",
                        "imageTitle",
                        "assetName",
                        "bookmarkTitle",
                        "url",
                        "target",
                    ] {
                        if let Some(v) = attrs.get(key) {
                            text.push(' ');
                            text.push_str(v)
                        }
                    }
                    let Some(preview) = snippet(&clean(&text), &term) else {
                        continue;
                    };
                    let preview = preview.split_whitespace().collect::<Vec<_>>().join(" ");
                    let mut hit = Hit {
                        path: path.clone(),
                        line: card.first_line,
                        text: preview,
                        card_id: Some(id.clone()),
                        context: vec![],
                    };
                    if relations {
                        let index = graph.get_or_insert_with(|| Index::new(raw, synced, false));
                        hit.context = index.context_for(card.first_line);
                    }
                    if push(hit, typ) {
                        return Ok(result);
                    }
                }
            }
        }
        Ok(result)
    }
}
