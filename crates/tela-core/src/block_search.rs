use std::collections::{HashMap, HashSet, VecDeque};

use crate::{mcp::fields, Hit};
use tela_format::{normalize, scan_board};

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BlockFilter {
    Tag,
    Mention,
    Rating,
}

struct Block {
    id: String,
    kind: String,
    text: String,
    first: usize,
    last: usize,
    from: String,
    to: String,
    contextual: bool,
    group: Option<String>,
    contact: Option<String>,
    rect: Option<[f64; 4]>,
}

impl Block {
    fn tags(&self) -> impl Iterator<Item = &str> {
        self.text.lines().map(str::trim).filter(|line| {
            line.strip_prefix(['#', '@'])
                .is_some_and(|value| !value.is_empty())
        })
    }

    fn label(&self) -> String {
        if self.kind == "rating" {
            format!("★ {}/5", self.text)
        } else if self.kind == "tag" {
            self.tags()
                .take(8)
                .collect::<Vec<_>>()
                .join(" · ")
                .chars()
                .take(140)
                .collect()
        } else {
            self.text
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
                .chars()
                .take(140)
                .collect()
        }
    }

    fn is_marker(&self) -> bool {
        matches!(self.kind.as_str(), "tag" | "rating")
    }
}

const CONTACT_EPSILON: f64 = 1e-6;

fn contact_rect(attrs: &std::collections::BTreeMap<String, String>) -> Option<[f64; 4]> {
    let coordinate = |key| {
        attrs
            .get(key)?
            .parse::<f64>()
            .ok()
            .filter(|value| value.is_finite())
    };
    let (x, y, w, h) = (
        coordinate("x")?,
        coordinate("y")?,
        coordinate("w")?,
        coordinate("h")?,
    );
    let rect = [x, y, x + w, y + h];
    (w > 0.0 && h > 0.0 && rect.iter().all(|v| v.is_finite())).then_some(rect)
}

fn touching(a: [f64; 4], b: [f64; 4]) -> bool {
    let touch = |first: f64, second: f64| (first - second).abs() < CONTACT_EPSILON;
    let width = a[2].min(b[2]) - a[0].max(b[0]);
    let height = a[3].min(b[3]) - a[1].max(b[1]);
    (width > CONTACT_EPSILON && (touch(a[3], b[1]) || touch(b[3], a[1])))
        || (height > CONTACT_EPSILON && (touch(a[2], b[0]) || touch(b[2], a[0])))
}

fn add_contacts(blocks: &[Block], members: &mut [usize], edges: &mut [Vec<usize>]) {
    if members.len() < 2 {
        return;
    }
    let bounds = members.iter().map(|&i| blocks[i].rect.unwrap()).fold(
        [
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ],
        |acc, rect| {
            [
                acc[0].min(rect[0]),
                acc[1].min(rect[1]),
                acc[2].max(rect[2]),
                acc[3].max(rect[3]),
            ]
        },
    );
    let axis = usize::from(bounds[2] - bounds[0] < bounds[3] - bounds[1]);
    members.sort_unstable_by(|&a, &b| {
        blocks[a].rect.unwrap()[axis].total_cmp(&blocks[b].rect.unwrap()[axis])
    });
    for (offset, &i) in members.iter().enumerate() {
        let a = blocks[i].rect.unwrap();
        for &j in &members[offset + 1..] {
            let b = blocks[j].rect.unwrap();
            if b[axis] - a[axis + 2] >= CONTACT_EPSILON {
                break;
            }
            if touching(a, b) {
                edges[i].push(j);
                edges[j].push(i);
            }
        }
    }
}

pub(crate) struct Index {
    blocks: Vec<Block>,
    edges: Vec<Vec<usize>>,
}

impl Index {
    pub(crate) fn new(source: &str, synced: bool, suggestions: bool) -> Self {
        let text = normalize(source);
        let blocks: Vec<_> = scan_board(&text)
            .cards
            .into_iter()
            .filter_map(|card| {
                let mut attrs = fields(card.attrs);
                let kind = attrs.remove("type")?;
                let contact = attrs.remove("contactId");
                let rect = (!suggestions
                    && contact.is_some()
                    && !matches!(
                        kind.as_str(),
                        "arrow" | "line" | "frame" | "banner" | "divider"
                    ))
                .then(|| contact_rect(&attrs))
                .flatten();
                Some(Block {
                    id: attrs.remove("id")?,
                    text: if kind == "tag" {
                        card.body.trim().to_owned()
                    } else {
                        card.body.trim().chars().take(240).collect()
                    },
                    kind,
                    first: card.first_line,
                    last: card.last_line,
                    from: attrs.remove("from").unwrap_or_default(),
                    to: attrs.remove("to").unwrap_or_default(),
                    contextual: attrs.get("context").is_some_and(|value| value == "true"),
                    group: attrs.remove("groupId"),
                    contact,
                    rect,
                })
            })
            .collect();
        if suggestions {
            return Self {
                blocks,
                edges: Vec::new(),
            };
        }
        let ids: HashMap<_, _> = blocks
            .iter()
            .enumerate()
            .map(|(i, card)| (card.id.as_str(), i))
            .collect();
        let mut edges = vec![Vec::new(); blocks.len()];
        for card in &blocks {
            if card.kind != "arrow" {
                continue;
            }
            let (Some(&a), Some(&b)) = (ids.get(card.from.as_str()), ids.get(card.to.as_str()))
            else {
                continue;
            };
            if a != b && (card.contextual || blocks[a].is_marker() || blocks[b].is_marker()) {
                edges[a].push(b);
                edges[b].push(a);
            }
        }
        let mut groups = HashMap::new();
        let mut contacts: HashMap<&str, Vec<usize>> = HashMap::new();
        for (i, card) in blocks.iter().enumerate() {
            if card.kind == "arrow" {
                continue;
            }
            if let Some(id) = if synced {
                Some("")
            } else {
                card.group.as_deref()
            } {
                if let Some(previous) = groups.insert(id, i) {
                    edges[i].push(previous);
                    edges[previous].push(i);
                }
            }
            if let Some(id) = card.contact.as_deref().filter(|_| card.rect.is_some()) {
                contacts.entry(id).or_default().push(i);
            }
        }
        for members in contacts.values_mut() {
            add_contacts(&blocks, members, &mut edges);
        }
        Self { blocks, edges }
    }

    pub(crate) fn context_for(&self, line: usize) -> Vec<String> {
        let i = self.blocks.partition_point(|b| b.first < line);
        if !self.blocks.get(i).is_some_and(|b| b.first == line) {
            return vec![];
        }
        self.hit(i, "", line, String::new(), false).context
    }
    pub(crate) fn neighbors(&self, id: &str) -> Vec<&str> {
        self.blocks
            .iter()
            .position(|b| b.id == id)
            .map(|i| {
                self.edges[i]
                    .iter()
                    .map(|&n| self.blocks[n].id.as_str())
                    .collect()
            })
            .unwrap_or_default()
    }
    fn hit(&self, index: usize, path: &str, line: usize, text: String, suggestions: bool) -> Hit {
        let mut context = Vec::new();
        if !suggestions && !self.edges[index].is_empty() {
            let mut visited = HashSet::from([index]);
            let mut queue = VecDeque::from([index]);
            while let Some(next) = queue.pop_front() {
                for &neighbor in &self.edges[next] {
                    if !visited.insert(neighbor) {
                        continue;
                    }
                    let value = self.blocks[neighbor].label();
                    if !value.is_empty() && !context.contains(&value) {
                        context.push(value);
                    }
                    if context.len() >= 8 || visited.len() >= 32 {
                        break;
                    }
                    queue.push_back(neighbor);
                }
                if context.len() >= 8 || visited.len() >= 32 {
                    break;
                }
            }
        }
        Hit {
            path: path.into(),
            line,
            text,
            card_id: Some(self.blocks[index].id.clone()),
            context,
        }
    }

    pub(crate) fn filtered<'a>(
        &'a self,
        path: &'a str,
        term: &'a str,
        filter: BlockFilter,
        suggestions: bool,
    ) -> impl Iterator<Item = Hit> + 'a {
        let query = term.trim_start_matches(['#', '@', '★', '⭐']).trim();
        self.blocks.iter().enumerate().flat_map(move |(i, block)| {
            let (rating, prefix) = match filter {
                BlockFilter::Tag => (None, Some('#')),
                BlockFilter::Mention => (None, Some('@')),
                BlockFilter::Rating => (
                    (block.kind == "rating"
                        && block.text.parse::<u8>().is_ok_and(|rating| rating <= 5)
                        && (query.is_empty() || block.text == query))
                        .then(|| self.hit(i, path, block.first, block.label(), suggestions)),
                    None,
                ),
            };
            let tags = block.tags().filter_map(move |tag| {
                let marker = prefix?;
                if block.kind != "tag"
                    || !tag.starts_with(marker)
                    || (!query.is_empty() && !crate::search_index::fold(tag).contains(query))
                {
                    return None;
                }
                Some(self.hit(i, path, block.first, tag.to_owned(), suggestions))
            });
            rating.into_iter().chain(tags)
        })
    }

    pub(crate) fn text_hits(&self, source: &str, query: &str, limit: usize) -> Vec<Hit> {
        let mut next = 0;
        normalize(source)
            .lines()
            .enumerate()
            .filter_map(|(offset, line)| {
                let line_no = offset + 1;
                if !line.to_lowercase().contains(query) {
                    return None;
                }
                while self
                    .blocks
                    .get(next)
                    .is_some_and(|block| block.last < line_no)
                {
                    next += 1;
                }
                let text: String = line.trim().chars().take(200).collect();
                if self
                    .blocks
                    .get(next)
                    .is_some_and(|block| block.first <= line_no)
                {
                    return Some(self.hit(next, "", line_no, text, false));
                }
                Some(Hit {
                    path: String::new(),
                    line: line_no,
                    text,
                    card_id: None,
                    context: Vec::new(),
                })
            })
            .take(limit)
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{SearchOptions, Workspace};

    #[test]
    fn lookup_returns_connected_blocks_and_unique_workspace_suggestions() {
        let dir = tempfile::tempdir().unwrap();
        let workspace = Workspace::open(dir.path()).unwrap();
        let board = "::: card id=book type=text\nDesobediência Civil\n:::\n\
                     ::: card id=author type=tag\n@Henry David Thoreau\n:::\n\
                     ::: card id=stars type=rating\n4\n:::\n\
                     ::: card id=edge-a type=arrow from=author to=book context=true\n:::\n\
                     ::: card id=edge-b type=arrow from=book to=stars context=true\n:::\n\
                     ::: card id=other type=text\nOutro livro\n:::\n";
        workspace.write_text("board.md", board).unwrap();
        workspace
            .write_text(
                "filho/board.md",
                "::: card id=another type=tag\n@Henry David Thoreau\n:::\n",
            )
            .unwrap();
        let options = SearchOptions {
            contextual: true,
            ..SearchOptions::default()
        };
        let hits = workspace.search_filtered("henry", 10, &options).unwrap();
        assert_eq!(hits[0].card_id.as_deref(), Some("author"));
        assert_eq!(hits[0].context, ["Desobediência Civil", "★ 4/5"]);
        let options = SearchOptions {
            block: Some(BlockFilter::Rating),
            ..SearchOptions::default()
        };
        let hits = workspace.search_filtered("4", 10, &options).unwrap();
        assert_eq!(
            hits[0].context,
            ["Desobediência Civil", "@Henry David Thoreau"]
        );
        assert!(workspace
            .search_filtered("0", 10, &options)
            .unwrap()
            .is_empty());
        let options = SearchOptions {
            block: Some(BlockFilter::Mention),
            suggestions: true,
            ..SearchOptions::default()
        };
        let hits = workspace.search_filtered("hen", 10, &options).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].text, "@Henry David Thoreau");
        assert!(hits[0].context.is_empty());
    }
    #[test]
    fn searches_each_marking_in_a_mixed_block() {
        let board = "::: card id=labels type=tag\n#livros\n@Henry David Thoreau\n#filosofia\n:::\n";
        assert!(Index::new(board, false, true)
            .filtered("board.md", "", BlockFilter::Tag, true)
            .map(|hit| hit.text)
            .eq(["#livros", "#filosofia"]));
        let index = Index::new(board, false, false);
        let hit = index
            .filtered("board.md", "thoreau", BlockFilter::Mention, false)
            .next()
            .unwrap();
        assert_eq!(hit.text, "@Henry David Thoreau");
        assert_eq!(hit.card_id.as_deref(), Some("labels"));
    }

    #[test]
    fn relations_include_groups_and_only_live_edge_contacts() {
        let board = "::: card id=a type=text x=0 y=0 w=80 h=40 contactId=contato\nClarice Lispector\n:::\n\
                     ::: card id=b type=text x=0 y=40 w=80 h=40 contactId=contato groupId=grupo\nA hora da estrela\n:::\n\
                     ::: card id=c type=text x=60 y=72 w=90 h=40 contactId=contato\nSobreposição\n:::\n\
                     ::: card id=d type=text x=-40 y=80 w=40 h=30 contactId=contato\nToque no canto\n:::\n\
                     ::: card id=e type=text x=250 y=15 w=80 h=40 groupId=grupo\nEdição comentada\n:::\n";
        let index = Index::new(board, false, false);
        let hit = &index.text_hits(board, "clarice", 1)[0];
        assert_eq!(hit.context, ["A hora da estrela", "Edição comentada"]);
    }
}
