//! Estrutura de board.md. A conversão dos valores e os defaults pertencem ao chamador.

use std::borrow::Cow;
use std::fmt::Write;

#[cfg_attr(feature = "wasm", derive(serde::Serialize))]
#[cfg_attr(feature = "wasm", serde(rename_all = "camelCase"))]
pub struct CardSource<'a> {
    pub attrs: &'a str,
    pub body: &'a str,
    pub first_line: usize,
    pub last_line: usize,
    pub unclosed_empty: bool,
}

#[cfg_attr(feature = "wasm", derive(serde::Serialize))]
pub struct BoardSource<'a> {
    pub frontmatter: &'a str,
    #[cfg_attr(feature = "wasm", serde(skip))]
    pub raw_intro: &'a str,
    pub intro: Cow<'a, str>,
    pub cards: Vec<CardSource<'a>>,
}

fn space(ch: char) -> bool {
    ch == '\u{feff}' || (ch.is_whitespace() && ch != '\u{85}')
}

pub fn normalize(text: &str) -> Cow<'_, str> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    if text.contains('\r') {
        Cow::Owned(text.replace("\r\n", "\n").replace('\r', "\n"))
    } else {
        Cow::Borrowed(text)
    }
}

fn frontmatter(text: &str) -> (&str, &str) {
    if let Some((meta, rest)) = text
        .strip_prefix("---\n")
        .and_then(|within| within.split_once("\n---"))
    {
        return (meta, rest.strip_prefix('\n').unwrap_or(rest));
    }
    ("", text)
}

fn colon_count(line: &str) -> usize {
    line.bytes().take_while(|&byte| byte == b':').count()
}

fn header(line: &str) -> Option<(&str, &str)> {
    let count = colon_count(line);
    if count < 3 {
        return None;
    }
    let remainder = &line[count..];
    let trimmed = remainder.trim_start_matches(space);
    if trimmed == remainder {
        return None;
    }
    let attrs = trimmed.strip_prefix("card")?.trim_start_matches(space);
    // JavaScript's single-line regular expression excludes these separators
    // inside the attributes. Whitespace immediately after "card" can consume them.
    (!attrs.contains(['\u{2028}', '\u{2029}'])).then_some((&line[..count], attrs))
}

/// Reads normalized text. Slices borrow from that text and line ranges are
/// 1-based and inclusive, including the closing fence when present.
pub fn scan_board(text: &str) -> BoardSource<'_> {
    let (frontmatter, body) = frontmatter(text);
    let mut offset = text.len() - body.len();
    let mut line_number = text.as_bytes()[..offset]
        .iter()
        .filter(|&&byte| byte == b'\n')
        .count();
    let mut lines = body.split('\n');
    let intro_start = offset;
    let mut intro_end = text.len();
    let mut cards = Vec::new();

    while let Some(line) = lines.next() {
        let start = offset;
        offset += line.len() + 1;
        line_number += 1;
        let Some((fence, attrs)) = header(line) else {
            continue;
        };
        if cards.is_empty() {
            intro_end = intro_end.min(start);
        }
        let first_line = line_number;
        let contents = offset.min(text.len());
        let mut end = contents;
        let mut saw_body = false;
        let mut closed = false;
        for line in lines.by_ref() {
            let line_end = offset + line.len();
            line_number += 1;
            offset = line_end + 1;
            if line == fence {
                closed = true;
                break;
            }
            saw_body = true;
            end = line_end;
        }
        // Even a final empty line counts as a body line in the legacy reader.
        // The binding filters a bare unclosed opener by looking up its type.
        if closed || saw_body || !attrs.is_empty() {
            cards.push(CardSource {
                attrs,
                body: &text[contents..end],
                first_line,
                last_line: line_number,
                unclosed_empty: !closed && !saw_body,
            });
        }
    }
    let raw_intro = &text[intro_start..intro_end];
    BoardSource {
        frontmatter,
        raw_intro,
        intro: intro_text(raw_intro),
        cards,
    }
}

fn intro_text(text: &str) -> Cow<'_, str> {
    let mut offset = 0;
    for line in text.split('\n') {
        let next = (offset + line.len() + 1).min(text.len());
        if line
            .strip_prefix('#')
            .and_then(|part| part.chars().next())
            .is_some_and(space)
        {
            let before = &text[..offset];
            let after = &text[next..];
            if before.trim_matches(space).is_empty() {
                return Cow::Borrowed(after.trim_matches(space));
            }
            if after.trim_matches(space).is_empty() {
                return Cow::Borrowed(before.trim_matches(space));
            }
            return Cow::Owned(format!("{before}{after}").trim_matches(space).to_owned());
        }
        offset = next;
    }
    Cow::Borrowed(text.trim_matches(space))
}

pub fn assemble_board<'a>(
    fm: &str,
    title: &str,
    intro: &str,
    cards: impl IntoIterator<Item = (&'a str, &'a str)>,
) -> String {
    let mut out = String::from(fm);
    let _ = writeln!(out, "\n# {}\n", title.replace('\n', " "));
    let intro = intro.trim_matches(space);
    if !intro.is_empty() {
        let _ = writeln!(out, "{intro}\n");
    }
    for (attrs, body) in cards {
        let body = if body.contains('\r') {
            Cow::Owned(body.replace("\r\n", "\n").replace('\r', "\n"))
        } else {
            Cow::Borrowed(body)
        };
        let body = body.trim_end_matches('\n');
        let length = body.split('\n').map(colon_count).max().unwrap_or(0).max(2) + 1;
        let fence = ":".repeat(length);
        let _ = writeln!(out, "{fence} card {attrs}");
        if !body.is_empty() {
            let _ = writeln!(out, "{body}");
        }
        let _ = writeln!(out, "{fence}\n");
    }
    out.truncate(out.trim_end_matches('\n').len() + 1);
    out
}

#[cfg(feature = "wasm")]
mod wasm {
    use super::*;
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen(js_name = scanBoard)]
    pub fn scan(text: &str) -> Result<String, JsError> {
        serde_json::to_string(&scan_board(&normalize(text))).map_err(Into::into)
    }

    #[wasm_bindgen(js_name = assembleBoard)]
    pub fn assemble(
        header: &str,
        title: &str,
        intro: &str,
        entries: &str,
    ) -> Result<String, JsError> {
        let cards: Vec<(String, String)> = serde_json::from_str(entries)?;
        Ok(assemble_board(
            header,
            title,
            intro,
            cards
                .iter()
                .map(|(attrs, body)| (attrs.as_str(), body.as_str())),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_legacy_markup_with_inclusive_line_numbers() {
        let text = normalize("\u{feff}---\r\ntitle: Manual\r\n---\r\nAntes\r\n# Manual\r\nDepois\r\n:::: card type=note\r\n:::\r\n::::\r\n::: card type=text\r\nSem fechamento");
        let scanned = scan_board(&text);
        assert_eq!(scanned.frontmatter, "title: Manual");
        assert_eq!(scanned.intro, "Antes\nDepois");
        let [first, last] = &scanned.cards[..] else {
            panic!("expected two cards")
        };
        assert_eq!(
            (first.attrs, first.body, first.first_line, first.last_line),
            ("type=note", ":::", 7, 9)
        );
        assert_eq!(
            (last.body, last.first_line, last.last_line),
            ("Sem fechamento", 10, 11)
        );
    }

    #[test]
    fn assembling_uses_a_fence_that_can_round_trip_the_body() {
        let written = assemble_board(
            "---\ntela: 1\n---\n",
            "Título\nem duas linhas",
            " intro \u{feff}",
            [("type=note extra=\"a b\"", "antes\r\n::::\r\ndepois\r\n\r\n")],
        );
        assert!(written.contains("# Título em duas linhas\n\nintro\n\n::::: card"));
        let read = scan_board(&written);
        assert_eq!(read.cards[0].body, "antes\n::::\ndepois");
        assert!(written.ends_with(":::::\n"));
    }
}
