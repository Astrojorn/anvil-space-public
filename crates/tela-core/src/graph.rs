//! Redstone Graph View for the Tela workspace. The original SiYuan plugin is
//! Copyright (c) 2025 Astrojorn, MIT. See `ui/data/LICENSE-REDSTONE-GRAPH.md`.

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::{graph_spatial, Result, Workspace};

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct GraphOptions {
    pub local: bool,
    pub spatial: bool,
    pub distance: f64,
    pub repulsion: f64,
    pub cluster: f64,
}

impl Default for GraphOptions {
    fn default() -> Self {
        Self {
            local: false,
            spatial: false,
            distance: 100.0,
            repulsion: 100.0,
            cluster: 100.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum NodeKind {
    Folder,
    Object,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    pub kind: NodeKind,
    pub label: String,
    pub path: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub card_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub card_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created: Option<String>,
    pub cluster: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub orbit_parent: Option<usize>,
    pub radius: f64,
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EdgeKind {
    Folder,
    Reference,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
pub struct GraphEdge {
    pub source: usize,
    pub target: usize,
    pub kind: EdgeKind,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceGraph {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spatial_positions: Option<Vec<[f32; 3]>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub overview_edges: Option<Vec<usize>>,
}

#[derive(Default)]
struct Board {
    id: Option<String>,
    created: Option<String>,
    title: String,
    intro: String,
    cards: Vec<Card>,
}

struct Card {
    attrs: HashMap<String, String>,
    body: String,
}

impl Card {
    fn attr(&self, key: &str) -> Option<&str> {
        self.attrs
            .get(key)
            .map(String::as_str)
            .filter(|value| !value.is_empty())
    }

    fn kind(&self) -> &str {
        self.attr("type").unwrap_or("note")
    }

    fn label(&self) -> String {
        let fallback = match self.kind() {
            "arrow" => "Seta",
            "banner" => "Banner",
            "board" => "Atalho de pasta",
            "doc" => "Documento",
            "divider" => "Divisor",
            "draw" => "Desenho",
            "frame" => "Quadro",
            "image" => "Imagem",
            "line" => "Linha",
            "link" => "Link",
            "note" => "Nota",
            "rectangle" => "Retângulo",
            "table" => "Tabela",
            "text" => "Texto",
            "title" => "Título",
            "bookmark" => "Bookmark",
            "quote" => "Quote Block",
            "button-mark" => "Button-mark",
            "todo" => "Tarefa",
            kind => kind,
        };
        if self.kind() == "table" && self.body.starts_with('{') {
            return fallback.into();
        }
        let title = self
            .body
            .lines()
            .map(|line| line.trim().trim_start_matches(['#', '>']).trim())
            .find(|line| !line.is_empty())
            .or_else(|| self.attr("url"))
            .unwrap_or(fallback);
        title.chars().take(120).collect()
    }
}

struct Folder {
    path: Vec<String>,
    parent: Option<usize>,
    board: Board,
}

fn unquote(value: &str) -> String {
    if value.starts_with('"') {
        return serde_json::from_str(value).unwrap_or_else(|_| value.trim_matches('"').to_owned());
    }
    value.to_owned()
}

fn read_board(text: &str, fallback: &str) -> Board {
    static CARD_ATTR: OnceLock<Regex> = OnceLock::new();
    let attrs = CARD_ATTR.get_or_init(|| {
        Regex::new(r#"([A-Za-z_][A-Za-z_0-9-]*)=("(?:[^"\\]|\\.)*"|\S*)"#).unwrap()
    });
    let normalized = tela_format::normalize(text);
    let source = tela_format::scan_board(&normalized);
    let mut board = Board {
        title: fallback.to_owned(),
        intro: source.raw_intro.to_owned(),
        ..Board::default()
    };
    for (key, value) in source
        .frontmatter
        .lines()
        .filter_map(|line| line.split_once(':'))
    {
        match key {
            "created" => board.created = Some(unquote(value.trim())),
            "id" | "title" => {
                let value = unquote(value.trim());
                if !value.is_empty() {
                    if key == "id" {
                        board.id = Some(value);
                    } else {
                        board.title = value;
                    }
                }
            }
            _ => {}
        }
    }
    for block in source.cards {
        let attrs: HashMap<_, _> = attrs
            .captures_iter(block.attrs)
            .map(|attr| (attr[1].to_owned(), unquote(&attr[2])))
            .collect();
        if !block.unclosed_empty || attrs.get("type").is_some_and(|kind| !kind.is_empty()) {
            board.cards.push(Card {
                attrs,
                body: block.body.to_owned(),
            });
        }
    }
    board
}

fn relative_file(folder: &str, leaf: &str) -> String {
    if folder.is_empty() {
        leaf.to_owned()
    } else {
        format!("{folder}/{leaf}")
    }
}

fn folder_name(path: &[String]) -> &str {
    path.last().map_or("Meu canvas", String::as_str)
}

fn read_folders(workspace: &Workspace) -> Result<Vec<Folder>> {
    let mut folders = Vec::new();
    let mut todo = vec![(Vec::<String>::new(), None)];
    let mut visited = HashSet::new();
    while let Some((path, parent)) = todo.pop() {
        let key = path.join("/");
        let file = relative_file(&key, "board.md");
        let Some(stat) = workspace.stat(&file)? else {
            continue;
        };
        if stat.is_dir {
            continue;
        }
        let canonical = std::fs::canonicalize(workspace.resolve(&key)?)?;
        if !visited.insert(canonical) {
            continue;
        }
        let board = read_board(&workspace.read_text(&file)?, folder_name(&path));
        let entries = workspace.list(&key)?;
        let index = folders.len();
        for entry in entries.into_iter().rev().filter(|entry| entry.is_dir) {
            if entry.name.contains(['/', '\\', ':']) {
                continue;
            }
            let mut child = path.clone();
            child.push(entry.name);
            todo.push((child, Some(index)));
        }
        folders.push(Folder {
            path,
            parent,
            board,
        });
    }
    Ok(folders)
}

fn fold(value: &str) -> String {
    value
        .trim()
        .chars()
        .flat_map(char::to_lowercase)
        .map(|ch| match ch {
            'à' | 'á' | 'â' | 'ã' | 'ä' => 'a',
            'è' | 'é' | 'ê' | 'ë' => 'e',
            'ì' | 'í' | 'î' | 'ï' => 'i',
            'ò' | 'ó' | 'ô' | 'õ' | 'ö' => 'o',
            'ù' | 'ú' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            _ => ch,
        })
        .collect()
}

type Lookup = HashMap<String, Vec<usize>>;

fn folder_lookup(folders: &[Folder]) -> (Lookup, Lookup) {
    let mut names = Lookup::new();
    let mut paths = Lookup::new();
    let mut titles = Vec::<String>::new();
    for (index, folder) in folders.iter().enumerate() {
        for slug in [fold(&folder.board.title), fold(folder_name(&folder.path))] {
            let matches = names.entry(slug).or_default();
            if matches.last() != Some(&index) {
                matches.push(index);
            }
        }
        let real = fold(&folder.path.join("/"));
        let title = if let Some(parent) = folder.parent {
            fold(&relative_file(&titles[parent], &folder.board.title))
        } else {
            String::new()
        };
        for path in [&real, &title] {
            let matches = paths.entry(path.clone()).or_default();
            if matches.last() != Some(&index) {
                matches.push(index);
            }
        }
        titles.push(title);
    }
    (names, paths)
}

fn references(text: &str) -> Vec<&str> {
    static TOKENS: OnceLock<Regex> = OnceLock::new();
    let tokens = TOKENS.get_or_init(|| Regex::new(r"`[^`]*`|\[\[([^\[\]\r\n]+)\]\]").unwrap());
    let mut result = Vec::new();
    let mut fence = 0;
    for line in text.lines() {
        let width = line
            .trim_start()
            .chars()
            .take_while(|ch| *ch == '`')
            .count();
        if width >= 3 && fence == 0 {
            fence = width;
            continue;
        }
        if fence > 0 {
            if width >= fence {
                fence = 0;
            }
            continue;
        }
        result.extend(
            tokens
                .captures_iter(line)
                .filter_map(|found| found.get(1).map(|m| m.as_str().trim())),
        );
    }
    result
}

fn add_edge(graph: &mut WorkspaceGraph, seen: &mut HashSet<GraphEdge>, edge: GraphEdge) {
    if edge.source != edge.target && seen.insert(edge) {
        graph.edges.push(edge);
    }
}

struct ReferenceIndex<'a> {
    folders: &'a [Folder],
    names: Lookup,
    paths: Lookup,
}

impl ReferenceIndex<'_> {
    fn add_links(
        &self,
        text: &str,
        folder: usize,
        graph: &mut WorkspaceGraph,
        seen: &mut HashSet<GraphEdge>,
    ) {
        for name in references(text) {
            let label = fold(name);
            let candidates = if name.contains('/') {
                self.paths.get(label.trim_start_matches('/'))
            } else {
                self.names.get(&label)
            };
            let Some(candidates) = candidates else {
                continue;
            };
            let mut children = candidates
                .iter()
                .copied()
                .filter(|&candidate| self.folders[candidate].parent == Some(folder));
            let child = children.next();
            let target = if !name.contains('/') && child.is_some() {
                if children.next().is_none() {
                    child
                } else {
                    None
                }
            } else if candidates.len() == 1 {
                candidates.first().copied()
            } else {
                None
            };
            if let Some(target) = target {
                add_edge(
                    graph,
                    seen,
                    GraphEdge {
                        source: folder,
                        target,
                        kind: EdgeKind::Reference,
                    },
                );
            }
        }
    }
}

fn contained_board(card: &Card, key: &str, folders: &HashMap<String, usize>) -> bool {
    card.kind() == "board"
        && card.attr("target").is_none()
        && card
            .attr("ref")
            .is_some_and(|name| folders.contains_key(&relative_file(key, name)))
}

fn graph_nodes(
    folders: &[Folder],
    paths: &HashMap<String, usize>,
    spatial: bool,
) -> WorkspaceGraph {
    let mut graph = WorkspaceGraph::default();
    for (index, folder) in folders.iter().enumerate() {
        let cluster = match folder.parent {
            None => 0,
            Some(0) => index,
            Some(parent) => graph.nodes[parent].cluster,
        };
        let radius = if !spatial {
            let board = &folder.board;
            let text_bytes = board.intro.len()
                + board
                    .cards
                    .iter()
                    .map(|card| card.body.len())
                    .sum::<usize>();
            2.5 + 1.6 * (board.cards.len() as f64 + text_bytes as f64 / 500.0).ln_1p()
        } else {
            10.0
        };
        graph.nodes.push(GraphNode {
            kind: NodeKind::Folder,
            label: folder.board.title.clone(),
            path: folder.path.clone(),
            card_id: None,
            card_type: None,
            created: spatial.then(|| folder.board.created.clone()).flatten(),
            cluster,
            orbit_parent: None,
            radius,
            x: 0.0,
            y: 0.0,
        });
        if let Some(parent) = folder.parent {
            graph.edges.push(GraphEdge {
                source: parent,
                target: index,
                kind: EdgeKind::Folder,
            });
        }
    }
    if !spatial {
        return graph;
    }
    for (index, folder) in folders.iter().enumerate() {
        let key = folder.path.join("/");
        for card in folder
            .board
            .cards
            .iter()
            .filter(|card| !contained_board(card, &key, paths))
        {
            graph.nodes.push(GraphNode {
                kind: NodeKind::Object,
                label: card.label(),
                path: folder.path.clone(),
                card_id: card.attr("id").map(str::to_owned),
                card_type: Some(card.kind().to_owned()),
                created: if spatial {
                    card.attr("createdAt")
                        .map(str::to_owned)
                        .or_else(|| folder.board.created.clone())
                } else {
                    None
                },
                cluster: graph.nodes[index].cluster,
                orbit_parent: Some(index),
                radius: 6.0,
                x: 0.0,
                y: 0.0,
            });
        }
    }
    graph
}

fn link_objects(
    workspace: &Workspace,
    folders: &[Folder],
    paths: &HashMap<String, usize>,
    graph: &mut WorkspaceGraph,
) {
    let (names, named_paths) = folder_lookup(folders);
    let links = ReferenceIndex {
        folders,
        names,
        paths: named_paths,
    };
    let by_id: HashMap<_, _> = folders
        .iter()
        .enumerate()
        .filter_map(|(index, folder)| folder.board.id.as_deref().map(|id| (id, index)))
        .collect();
    let mut seen = HashSet::new();
    for (index, folder) in folders.iter().enumerate() {
        let key = folder.path.join("/");
        let cards: Vec<_> = folder
            .board
            .cards
            .iter()
            .filter(|card| !contained_board(card, &key, paths))
            .collect();
        links.add_links(&folder.board.intro, index, graph, &mut seen);
        for card in cards {
            if !matches!(card.kind(), "bookmark" | "button-mark") {
                links.add_links(&card.body, index, graph, &mut seen);
            }
            match card.kind() {
                "board" => {
                    let target = match card.attr("targetId") {
                        Some(id) => by_id.get(id),
                        None => card
                            .attr("target")
                            .and_then(|path| paths.get(path.trim_start_matches('/'))),
                    };
                    if let Some(&target) = target {
                        add_edge(
                            graph,
                            &mut seen,
                            GraphEdge {
                                source: index,
                                target,
                                kind: EdgeKind::Reference,
                            },
                        );
                    }
                }
                "doc" => {
                    if let Some(file) = card.attr("ref").and_then(|path| path.strip_prefix("docs/"))
                    {
                        if !file.is_empty()
                            && !file.contains(['/', '\\', ':'])
                            && file.ends_with(".md")
                        {
                            if let Ok(text) =
                                workspace.read_text(&relative_file(&key, &format!("docs/{file}")))
                            {
                                links.add_links(&text, index, graph, &mut seen);
                            }
                        }
                    }
                }
                _ => {}
            }
        }
    }
}

fn component_root(parents: &mut [usize], mut index: usize) -> usize {
    while parents[index] != index {
        parents[index] = parents[parents[index]];
        index = parents[index];
    }
    index
}

fn edges_cross(nodes: &[GraphNode], first: GraphEdge, second: GraphEdge) -> bool {
    if [first.source, first.target]
        .iter()
        .any(|i| *i == second.source || *i == second.target)
    {
        return false;
    }
    let [a, b, c, d] =
        [first.source, first.target, second.source, second.target].map(|i| &nodes[i]);
    if a.x.max(b.x) < c.x.min(d.x)
        || c.x.max(d.x) < a.x.min(b.x)
        || a.y.max(b.y) < c.y.min(d.y)
        || c.y.max(d.y) < a.y.min(b.y)
    {
        return false;
    }
    let side = |p: &GraphNode, q: &GraphNode, r: &GraphNode| {
        let determinant = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
        if determinant.abs() < 1e-7 {
            0
        } else if determinant > 0.0 {
            1
        } else {
            -1
        }
    };
    side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0
}

impl WorkspaceGraph {
    fn position_pages(&mut self, options: GraphOptions) {
        let mut degree = vec![0usize; self.nodes.len()];
        for edge in &self.edges {
            degree[edge.source] += 1;
            degree[edge.target] += 1;
        }
        let mut order: Vec<_> = (0..self.nodes.len()).collect();
        for (node, connections) in self.nodes.iter_mut().zip(degree) {
            node.radius = (node.radius + 1.55 * (connections as f64).ln_1p()).min(15.0);
        }
        order.sort_unstable_by(|&a, &b| {
            self.nodes[b]
                .radius
                .total_cmp(&self.nodes[a].radius)
                .then(a.cmp(&b))
        });

        let distance = options.distance.clamp(45.0, 180.0) / 100.0;
        let repulsion = options.repulsion.clamp(20.0, 200.0) / 100.0;
        let grouping = options.cluster.clamp(0.0, 180.0) / 180.0;
        let step = 44.0 * distance * (0.80 + 0.20 * repulsion);
        self.place_page_branches(step, grouping);
        self.separate_pages(&order, 3.0 + 4.0 * repulsion);
        self.overview_edges = Some(self.uncrossed_edges());
    }

    fn place_page_branches(&mut self, step: f64, grouping: f64) {
        let count = self.nodes.len();
        let mut sets: Vec<_> = (0..count).collect();
        let mut neighbors = vec![Vec::new(); count];
        // Folder edges have priority. References can join otherwise separate branches.
        for kind in [EdgeKind::Folder, EdgeKind::Reference] {
            for edge in self.edges.iter().filter(|edge| edge.kind == kind) {
                let source = component_root(&mut sets, edge.source);
                let target = component_root(&mut sets, edge.target);
                if source != target {
                    sets[target] = source;
                    neighbors[edge.source].push(edge.target);
                    neighbors[edge.target].push(edge.source);
                }
            }
        }
        let mut seen = vec![false; count];
        let mut children = vec![Vec::new(); count];
        let mut leaves = vec![1usize; count];
        let mut components = Vec::new();
        for root in 0..count {
            if seen[root] {
                continue;
            }
            seen[root] = true;
            let mut tree = vec![(root, 0usize)];
            let mut at = 0;
            let mut widths = vec![1usize];
            while let Some(&(index, depth)) = tree.get(at) {
                at += 1;
                for &child in &neighbors[index] {
                    if seen[child] {
                        continue;
                    }
                    seen[child] = true;
                    if widths.len() <= depth + 1 {
                        widths.push(0);
                    }
                    widths[depth + 1] += 1;
                    children[index].push(child);
                    tree.push((child, depth + 1));
                }
            }
            let exponent = 0.60 + 0.40 * grouping;
            for &(index, _) in tree.iter().rev() {
                leaves[index] = children[index]
                    .iter()
                    .map(|&child| leaves[child])
                    .sum::<usize>()
                    .max(1);
            }
            let mut bounds = 16.0_f64;
            let mut sectors = vec![(
                root,
                0usize,
                -std::f64::consts::PI,
                std::f64::consts::TAU,
                0.0,
            )];
            while let Some((index, depth, start, span, spread)) = sectors.pop() {
                let angle = start + span * 0.5;
                let density = (widths[depth] as f64).sqrt();
                let radius = if depth == 0 {
                    0.0
                } else {
                    step * (depth as f64 + 0.29 * density + spread)
                };
                let node = &mut self.nodes[index];
                node.x = radius * angle.cos();
                node.y = radius * angle.sin();
                bounds = bounds.max(radius + node.radius);
                let weight = |child: usize| (leaves[child] as f64).powf(exponent);
                let total: f64 = children[index].iter().map(|&child| weight(child)).sum();
                let mut next = start;
                let fanout = children[index].len() as f64;
                for (rank, &child) in children[index].iter().enumerate() {
                    let child_span = span * weight(child) / total;
                    // Use a shallow radial stagger for broad branches, so siblings do
                    // not compete for the same line of points at larger scales.
                    let offset = spread
                        + (1.0 - grouping * 0.35)
                            * fanout.sqrt().min(6.0)
                            * 0.34
                            * (rank as f64 * 0.618_033_988_75).fract();
                    sectors.push((child, depth + 1, next, child_span, offset));
                    next += child_span;
                }
            }
            components.push((tree, bounds + step * 0.55));
        }
        if components.len() > 1 {
            let width = components
                .iter()
                .map(|(_, radius)| (2.0 * radius).powi(2))
                .sum::<f64>()
                .sqrt()
                .max(2.0 * components[0].1);
            let (mut x, mut y, mut row_height) = (-components[0].1, -components[0].1, 0.0_f64);
            let right = x + width;
            for (tree, radius) in components {
                let diameter = radius * 2.0;
                if row_height > 0.0 && x + diameter > right {
                    x = right - width;
                    y += row_height;
                    row_height = 0.0;
                }
                for (index, _) in tree {
                    self.nodes[index].x += x + radius;
                    self.nodes[index].y += y + radius;
                }
                x += diameter;
                row_height = row_height.max(diameter);
            }
        }
    }

    fn uncrossed_edges(&self) -> Vec<usize> {
        // Limit work even for very dense workspaces. The renderer can still show
        // every real incident edge when a node is highlighted.
        const CANDIDATE_LIMIT: usize = 3200;
        let stride = self.edges.len().div_ceil(CANDIDATE_LIMIT).max(1);
        let mut selected = Vec::new();
        for (index, &edge) in self.edges.iter().enumerate().step_by(stride) {
            if selected
                .iter()
                .all(|&previous| !edges_cross(&self.nodes, edge, self.edges[previous]))
            {
                selected.push(index);
            }
        }
        selected
    }

    fn separate_pages(&mut self, order: &[usize], gap: f64) {
        let cell = 30.0 + gap;
        let cell_at = |x: f64, y: f64| ((x / cell).floor() as i32, (y / cell).floor() as i32);
        let mut placed: HashMap<(i32, i32), Vec<(f64, f64, f64)>> = HashMap::new();
        for &index in order {
            let node = &mut self.nodes[index];
            let (x, y) = (node.x, node.y);
            // Several consecutive candidates on a ring fall in the same cell.
            // Reuse the neighboring buckets until the search crosses a cell boundary.
            let mut neighborhood_cell = None;
            let mut neighborhood: [&[(f64, f64, f64)]; 9] = [&[]; 9];
            let mut is_free = |x: f64, y: f64| {
                let cell = cell_at(x, y);
                if neighborhood_cell != Some(cell) {
                    neighborhood_cell = Some(cell);
                    for (slot, bucket) in neighborhood.iter_mut().enumerate() {
                        let col = cell.0 + (slot / 3) as i32 - 1;
                        let row = cell.1 + (slot % 3) as i32 - 1;
                        *bucket = placed.get(&(col, row)).map_or(&[], Vec::as_slice);
                    }
                }
                neighborhood.iter().all(|points| {
                    points.iter().all(|&(px, py, radius)| {
                        (x - px).powi(2) + (y - py).powi(2) >= (radius + node.radius + gap).powi(2)
                    })
                })
            };
            if !is_free(x, y) {
                let angle = y.atan2(x);
                for ring in 1.. {
                    let offset = 7.0 * f64::from(ring);
                    let spokes = 8 * ring;
                    if let Some((next_x, next_y)) = (0..spokes).find_map(|spoke| {
                        let turn =
                            angle + std::f64::consts::TAU * f64::from(spoke) / f64::from(spokes);
                        let (sin, cos) = turn.sin_cos();
                        let point = (x + offset * cos, y + offset * sin);
                        is_free(point.0, point.1).then_some(point)
                    }) {
                        (node.x, node.y) = (next_x, next_y);
                        break;
                    }
                }
            }
            placed
                .entry(cell_at(node.x, node.y))
                .or_default()
                .push((node.x, node.y, node.radius));
        }
    }

    fn size_folders(&mut self, folders: usize) {
        let mut objects = vec![0; folders];
        let mut links = vec![HashSet::new(); folders];
        for node in &self.nodes {
            if let Some(parent) = node.orbit_parent {
                objects[parent] += 1;
            }
        }
        for edge in &self.edges {
            links[edge.source].insert(edge.target);
            links[edge.target].insert(edge.source);
        }
        for (i, node) in self.nodes[..folders].iter_mut().enumerate() {
            let base = if node.path.is_empty() { 13.0 } else { 10.0 };
            node.radius =
                base + 4.0 * (objects[i] as f64).ln_1p() + 5.0 * (links[i].len() as f64).ln_1p();
        }
    }

    fn local(self, current: usize) -> Self {
        let mut folders = HashSet::from([current]);
        for edge in &self.edges {
            if edge.source == current || edge.target == current {
                folders.insert(edge.source);
                folders.insert(edge.target);
            }
        }
        let mut result = Self::default();
        let mut index = HashMap::new();
        for (i, mut node) in self.nodes.into_iter().enumerate() {
            if folders.contains(&node.orbit_parent.unwrap_or(i)) {
                node.orbit_parent = node.orbit_parent.map(|parent| index[&parent]);
                index.insert(i, result.nodes.len());
                result.nodes.push(node);
            }
        }
        for mut edge in self.edges {
            if let (Some(&source), Some(&target)) =
                (index.get(&edge.source), index.get(&edge.target))
            {
                edge.source = source;
                edge.target = target;
                result.edges.push(edge);
            }
        }
        result
    }
}

impl Workspace {
    pub fn graph(&self, current: &[String], options: GraphOptions) -> Result<WorkspaceGraph> {
        let folders = read_folders(self)?;
        let paths: HashMap<_, _> = folders
            .iter()
            .enumerate()
            .map(|(i, folder)| (folder.path.join("/"), i))
            .collect();
        let mut graph = graph_nodes(&folders, &paths, options.spatial);
        link_objects(self, &folders, &paths, &mut graph);
        if options.spatial {
            graph.size_folders(folders.len());
        }
        if options.local {
            if let Some(&index) = paths.get(&current.join("/")) {
                graph = graph.local(index);
            }
        }
        if options.spatial {
            graph.spatial_positions = Some(graph_spatial::position(&graph, options));
        } else {
            graph.position_pages(options);
        }
        Ok(graph)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> (tempfile::TempDir, Workspace) {
        let temp = tempfile::tempdir().unwrap();
        let workspace = Workspace::open(temp.path()).unwrap();
        let files = [
            ("board.md", concat!(
                "\u{feff}---\r\nid: raiz\r\ntitle: \"Meu # mapa\"\r\n---\r\n",
                "::: card id=c_owned type=board ref=projetos\r\nProjetos\r\n:::\r\n",
                ":::: card id=c_note type=note\r\n[[ProJetós]] e `[[Arquivo]]`\r\n::: card id=literal\r\n::::\r\n",
                "::: card id=c_alias type=board target=antigo targetId=b_lab\r\nAtalho do laboratório\r\n:::\r\n",
                "::: card id=c_doc type=doc ref=docs/teste.md\r\nDocumento\r\n:::\r\n",
                "::: card id=c_arrow type=arrow from=c_note to=c_doc\r\n:::\r\n",
            )),
            ("projetos/board.md", "---\nid: b_proj\ntitle: Projetos\n---\n::: card id=c_task type=todo\nRevisar\n:::\n"),
            ("projetos/lab/board.md", "---\nid: b_lab\ntitle: Laboratório\n---\n::: card id=c_image type=image\nEsquema\n:::\n"),
            ("arquivo/board.md", "---\nid: b_archive\ntitle: Arquivo\n---\n"),
            ("docs/teste.md", "---\ntitle: Documento\n---\n[[Projetos/Laboratório]]\n```\n[[Arquivo]]\n```\n"),
            (".trash/oculto/board.md", "---\ntitle: Oculto\n---\n"),
            ("plugins/interno/board.md", "---\ntitle: Plugin\n---\n"),
        ];
        for (path, content) in files {
            let file = workspace.root().join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, content).unwrap();
        }
        (temp, workspace)
    }

    #[test]
    fn graph_reads_workspaces_and_resolves_links() {
        let (_temp, workspace) = fixture();
        let graph = workspace
            .graph(
                &[],
                GraphOptions {
                    spatial: true,
                    ..GraphOptions::default()
                },
            )
            .unwrap();
        let labels: Vec<_> = graph
            .nodes
            .iter()
            .filter(|node| node.kind == NodeKind::Folder)
            .map(|node| node.label.as_str())
            .collect();
        assert_eq!(labels, ["Meu # mapa", "Arquivo", "Projetos", "Laboratório"]);
        assert_eq!(graph.nodes.len(), 10);
        assert!(!graph
            .nodes
            .iter()
            .any(|node| matches!(node.card_id.as_deref(), Some("c_owned" | "literal"))));
        let index = |id| {
            graph
                .nodes
                .iter()
                .position(|node| node.card_id.as_deref() == Some(id))
                .unwrap()
        };
        let has_edge = |source, target, kind| {
            graph.edges.contains(&GraphEdge {
                source,
                target,
                kind,
            })
        };
        assert!(has_edge(0, 2, EdgeKind::Reference));
        assert!(has_edge(0, 3, EdgeKind::Reference));
        assert_eq!(graph.nodes[index("c_note")].orbit_parent, Some(0));
        assert_eq!(graph.nodes[index("c_task")].orbit_parent, Some(2));
        assert!(graph.edges.iter().all(|edge| {
            graph.nodes[edge.source].kind == NodeKind::Folder
                && graph.nodes[edge.target].kind == NodeKind::Folder
        }));
        assert!(graph.nodes[2].radius > graph.nodes[1].radius);
        assert!(graph.nodes[0].radius > graph.nodes[2].radius);
        assert!(!graph
            .edges
            .iter()
            .any(|edge| edge.kind == EdgeKind::Reference && edge.target == 1));
    }

    #[test]
    fn spatial_graph_keeps_all_nodes_with_stable_depth_and_supports_local_view() {
        let (_dir, workspace) = fixture();
        let options = GraphOptions {
            spatial: true,
            ..GraphOptions::default()
        };
        let graph = workspace.graph(&[], options).unwrap();
        let points = graph.spatial_positions.as_ref().unwrap();
        let wire = serde_json::to_value(&graph).unwrap();
        let rendered: Vec<[f32; 3]> =
            serde_json::from_value(wire["spatialPositions"].clone()).unwrap();
        assert_eq!(&rendered, points);
        assert!(wire.get("spatial_positions").is_none());
        assert_eq!(points.len(), graph.nodes.len());
        assert!(points.iter().flatten().all(|value| value.is_finite()));
        assert!(points.iter().any(|point| point[2].abs() > 0.1));
        assert_eq!(
            &workspace
                .graph(&[], options)
                .unwrap()
                .spatial_positions
                .unwrap(),
            points
        );
        let local = workspace
            .graph(
                &[],
                GraphOptions {
                    local: true,
                    ..options
                },
            )
            .unwrap();
        assert_eq!(local.spatial_positions.unwrap().len(), local.nodes.len());
        let planar = workspace.graph(&[], GraphOptions::default()).unwrap();
        assert!(planar.spatial_positions.is_none());
    }

    #[test]
    fn points_graph_keeps_page_links_without_object_nodes() {
        let (_temp, workspace) = fixture();
        let graph = workspace.graph(&[], GraphOptions::default()).unwrap();
        let universe = workspace
            .graph(
                &[],
                GraphOptions {
                    spatial: true,
                    ..GraphOptions::default()
                },
            )
            .unwrap();
        assert!(graph.nodes.iter().all(|node| node.kind == NodeKind::Folder));
        assert_eq!(graph.edges, universe.edges);
        let center = graph
            .nodes
            .iter()
            .filter(|node| node.x == 0.0 && node.y == 0.0)
            .count();
        assert_eq!(center, 1);
        let distance = |a: usize, b: usize| {
            let (a, b) = (&graph.nodes[a], &graph.nodes[b]);
            (a.x - b.x).hypot(a.y - b.y)
        };
        assert!(distance(2, 3) < distance(1, 3));
        assert!(distance(2, 3) < 2.0 * distance(0, 2));
        for (index, node) in graph.nodes.iter().enumerate() {
            for other in &graph.nodes[..index] {
                assert!(
                    (node.x - other.x).hypot(node.y - other.y) >= node.radius + other.radius + 7.0
                );
            }
        }

        let adjusted = workspace
            .graph(
                &[],
                GraphOptions {
                    distance: 140.0,
                    repulsion: 150.0,
                    cluster: 0.0,
                    ..GraphOptions::default()
                },
            )
            .unwrap();
        assert!(
            adjusted
                .nodes
                .iter()
                .map(|node| node.x.hypot(node.y))
                .fold(0.0, f64::max)
                > graph
                    .nodes
                    .iter()
                    .map(|node| node.x.hypot(node.y))
                    .fold(0.0, f64::max)
        );
        assert!(graph
            .overview_edges
            .as_ref()
            .unwrap()
            .iter()
            .all(|&index| index < graph.edges.len()));
        assert!(universe.overview_edges.is_none());

        let local = workspace
            .graph(
                &["projetos".into()],
                GraphOptions {
                    local: true,
                    ..GraphOptions::default()
                },
            )
            .unwrap();
        assert!(!local.nodes.is_empty());
        assert!(local.nodes.iter().all(|node| node.kind == NodeKind::Folder));
        assert!(local
            .edges
            .iter()
            .all(|edge| edge.source < local.nodes.len() && edge.target < local.nodes.len()));
    }

    #[test]
    fn overview_removes_crossings_without_losing_the_real_references() {
        let (_temp, workspace) = fixture();
        let mut graph = workspace.graph(&[], GraphOptions::default()).unwrap();
        for (node, (x, y)) in
            graph
                .nodes
                .iter_mut()
                .zip([(-1.0, -1.0), (1.0, 1.0), (-1.0, 1.0), (1.0, -1.0)])
        {
            (node.x, node.y) = (x, y);
        }
        graph.edges = vec![
            GraphEdge {
                source: 0,
                target: 1,
                kind: EdgeKind::Folder,
            },
            GraphEdge {
                source: 2,
                target: 3,
                kind: EdgeKind::Reference,
            },
            GraphEdge {
                source: 2,
                target: 1,
                kind: EdgeKind::Reference,
            },
        ];
        assert_eq!(graph.uncrossed_edges(), [0, 2]);
        assert_eq!(graph.edges.len(), 3);
        assert!(edges_cross(&graph.nodes, graph.edges[0], graph.edges[1]));
        assert!(!edges_cross(&graph.nodes, graph.edges[0], graph.edges[2]));
    }

    #[test]
    fn graph_local_keeps_related_nodes_and_reindexes_connections() {
        let (_temp, workspace) = fixture();
        let path = vec!["projetos".to_owned(), "lab".to_owned()];
        let options = GraphOptions {
            local: true,
            spatial: true,
            ..GraphOptions::default()
        };
        let graph = workspace.graph(&path, options).unwrap();
        assert!(!graph.nodes.iter().any(|node| node.label == "Arquivo"));
        assert!(graph
            .nodes
            .iter()
            .any(|node| node.card_id.as_deref() == Some("c_image")));
        assert!(graph
            .nodes
            .iter()
            .any(|node| node.card_id.as_deref() == Some("c_alias")));
        assert!(graph
            .edges
            .iter()
            .all(|edge| edge.source < graph.nodes.len() && edge.target < graph.nodes.len()));
        let spaced = workspace
            .graph(
                &path,
                GraphOptions {
                    distance: 160.0,
                    ..options
                },
            )
            .unwrap();
        assert_ne!(graph.spatial_positions, spaced.spatial_positions);
    }
}
