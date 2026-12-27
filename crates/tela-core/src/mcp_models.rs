//! Shared with ui/js/core/models.js. Models remain ordinary scratchpad boards.
use super::*;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
const DIR: &str = ".tela/scratchpad";
const INDEX: &str = ".tela/scratchpad/catalog.json";
const STYLE: [&str; 7] = [
    "color",
    "borderColor",
    "borderStyle",
    "size",
    "align",
    "sw",
    "hexBorder",
];
type Attrs = BTreeMap<String, String>;
#[derive(Default, Serialize, Deserialize)]
struct Catalog {
    pinned: Vec<String>,
    usage: BTreeMap<String, Usage>,
}
#[derive(Default, Serialize, Deserialize)]
struct Usage {
    count: u64,
    last: u64,
}
fn valid(id: &str) -> bool {
    id.strip_prefix("modelo_").is_some_and(|s| {
        s.len() == 8
            && s.bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
    })
}
fn file(id: &str) -> String {
    format!("{DIR}/{id}/board.md")
}
fn kind(meta: &str) -> String {
    canvas::meta_value(meta, "modelKind").unwrap_or_else(|| "blocks".into())
}
fn card_ids(args: &Value) -> Outcome<BTreeSet<&str>> {
    let ids: BTreeSet<_> = arg(args, "ids")?.split(',').map(str::trim).collect();
    if ids.len() > 256 || ids.contains("") {
        return Err("Selecione de 1 a 256 blocos.".into());
    }
    Ok(ids)
}
fn check_model(args: &Value, md: &str) -> Outcome<()> {
    if arg(args, "modelRevision")? != revision(md) {
        return Err("Modelo alterado. Consulte read_model.".into());
    }
    Ok(())
}
fn get<'a>(a: &'a Attrs, k: &str) -> &'a str {
    a.get(k).map_or("", String::as_str)
}
fn number(a: &Attrs, k: &str) -> f64 {
    get(a, k)
        .parse::<f64>()
        .ok()
        .filter(|n| n.is_finite())
        .unwrap_or_default()
}
fn preset(source: &Attrs, mode: &str, target: &mut Attrs) -> Outcome<()> {
    if mode == "size" {
        if [get(source, "type"), get(target, "type")]
            .iter()
            .any(|v| matches!(*v, "draw" | "line"))
        {
            return Err("Este bloco não tem tamanho ajustável.".into());
        }
        for k in ["w", "h"] {
            let n = number(source, k);
            if !(1.0..=1_000_000.0).contains(&n) {
                return Err("Dimensões inválidas.".into());
            }
            target.insert(k.into(), n.to_string());
        }
        target.remove("docSize");
    } else if mode == "style" {
        for k in STYLE {
            if let Some(v) = source.get(k) {
                target.insert(k.into(), v.clone());
            } else {
                target.remove(k);
            }
        }
    } else {
        return Err("Modelo desconhecido.".into());
    }
    Ok(())
}
impl Server {
    fn model_catalog(&self) -> Outcome<Catalog> {
        if self.workspace.stat(INDEX).map_err(string)?.is_none() {
            return Ok(Catalog::default());
        }
        serde_json::from_str(&self.read(INDEX)?).map_err(string)
    }
    fn save_catalog(&self, c: &Catalog) -> Outcome<()> {
        let raw = serde_json::to_string(c).map_err(string)?;
        if raw.len() as u64 > MAX_TEXT {
            return Err("Catálogo muito grande.".into());
        }
        self.workspace.write_text(INDEX, &raw).map_err(string)
    }
    fn model_text(&self, id: &str) -> Outcome<String> {
        if !valid(id) {
            return Err("ID de modelo inválido.".into());
        }
        let path = file(id);
        let stat = self
            .workspace
            .stat(&path)
            .map_err(string)?
            .ok_or("Modelo indisponível.")?;
        if stat.size > 2 * MAX_TEXT {
            return Err("Modelo acima de 2 MiB.".into());
        }
        self.workspace.read_text(&path).map_err(string)
    }
    pub(super) fn list_models(&self, args: &Value) -> Outcome<Value> {
        let c = self.model_catalog()?;
        let mut entries = if self.workspace.stat(DIR).map_err(string)?.is_some() {
            self.workspace.list(DIR).map_err(string)?
        } else {
            vec![]
        };
        entries.retain(|e| e.is_dir && valid(&e.name));
        entries.sort_by_key(|e| std::cmp::Reverse(e.mtime));
        let category = args["category"].as_str().unwrap_or("all");
        let order = |id: &str| c.pinned.iter().position(|s| s == id);
        match category {
            "all" => (),
            "pinned" => {
                entries.retain(|e| order(&e.name).is_some());
                entries.sort_by_key(|e| order(&e.name));
            }
            "recent" | "frequent" => {
                entries.retain(|e| c.usage.get(&e.name).is_some_and(|v| v.count > 0));
                entries.sort_by_key(|e| {
                    let u = &c.usage[&e.name];
                    std::cmp::Reverse((if category == "recent" { 0 } else { u.count }, u.last))
                });
            }
            _ => return Err("Use all, pinned, recent ou frequent.".into()),
        }
        if category != "all" {
            entries.truncate(6)
        }
        let (_, items, next) = page(&entries, args);
        let mut models = vec![];
        for entry in items {
            let id = &entry.name;
            let Ok(raw) = self.model_text(id) else {
                models.push(json!({"id":id,"unavailable":true}));
                continue;
            };
            let text = normalize(&raw);
            let b = scan_board(&text);
            let u = c.usage.get(id);
            let mut item = json!({"id":id,"title":title(b.frontmatter,id),"kind":kind(b.frontmatter),"uses":u.map_or(0,|x|x.count),"pin":order(id),"modelRevision":revision(&raw)});
            if let Some(v) = u {
                item["lastUsed"] = json!(v.last)
            }
            models.push(item);
        }
        Ok(json!({"models":models,"total":entries.len(),"nextOffset":next}))
    }
    pub(super) fn read_model(&self, args: &Value) -> Outcome<Value> {
        let id = arg(args, "id")?;
        let raw = self.model_text(id)?;
        let s = normalize(&raw);
        let b = scan_board(&s);
        let (_, slice, next) = page(&b.cards, args);
        let items=slice.iter().map(|c|{
        let a=fields(c.attrs);
        if args["full"]==true{json!({"attributes":a,"markdown":c.body})}
        else{json!({"id":a.get("id"),"type":a.get("type"),"rect":(["x","y","w","h"].map(|k|number(&a,k))),"style":a.iter().filter(|(k,_)|STYLE.contains(&k.as_str())).collect::<BTreeMap<_,_>>()})}
    }).collect::<Vec<_>>();
        Ok(
            json!({"id":id,"modelRevision":revision(&raw),"kind":kind(b.frontmatter),"title":title(b.frontmatter,id),"cards":items,"nextOffset":next}),
        )
    }
    pub(super) fn manage_model(&self, args: &Value) -> Outcome<Value> {
        let _lock = self.mutation()?;
        let action = arg(args, "action")?;
        if action == "save" {
            return self.save_model(args);
        }
        let id = arg(args, "id")?;
        let md = self.model_text(id)?;
        check_model(args, &md)?;
        let mut c = self.model_catalog()?;
        match action {
            "rename" => {
                let title = clean_title(args)?;
                let mut text = normalize(&md).into_owned();
                let b = scan_board(&text);
                if !is_board(b.frontmatter) {
                    return Err("Modelo inválido.".into());
                }
                let mut meta = b
                    .frontmatter
                    .lines()
                    .filter(|l| !l.starts_with("title:"))
                    .collect::<Vec<_>>()
                    .join("\n");
                meta.push_str(&format!("\ntitle: {}", json_string(title)));
                text.replace_range(4..4 + b.frontmatter.len(), &meta);
                if text.len() as u64 > 2 * MAX_TEXT {
                    return Err("Modelo acima de 2 MiB.".into());
                }
                self.workspace
                    .write_text(&file(id), &text)
                    .map_err(string)?;
                return Ok(json!({"id":id,"modelRevision":revision(&text)}));
            }
            "pin" | "unpin" | "trash" => {
                c.pinned.retain(|k| {
                    k != id && valid(k) && self.workspace.stat(&file(k)).ok().flatten().is_some()
                });
                if action == "pin" {
                    if c.pinned.len() >= 6 {
                        return Err("Desafixe um modelo para fixar outro.".into());
                    }
                    let at = args["position"]
                        .as_u64()
                        .unwrap_or(6)
                        .min(c.pinned.len() as u64) as usize;
                    c.pinned.insert(at, id.into());
                }
                if action == "trash" {
                    self.workspace
                        .trash(&format!("{DIR}/{id}"))
                        .map_err(string)?;
                    c.usage.remove(id);
                }
            }
            "apply" => {
                let mut response = self.apply_model(args, &md)?;
                let u = c.usage.entry(id.to_string()).or_default();
                u.count = u.count.saturating_add(1);
                u.last = now_ms() as u64;
                if self.save_catalog(&c).is_err() {
                    response["usageRecorded"] = json!(false)
                }
                return Ok(response);
            }
            _ => return Err("Ação desconhecida.".into()),
        }
        self.save_catalog(&c)?;
        Ok(json!({"id":id,"pinned":c.pinned}))
    }
    fn save_model(&self, args: &Value) -> Outcome<Value> {
        let space = canvas::canvas_space(arg(args, "space")?)?;
        let raw = self.read(&board_file(&space))?;
        required_revision(args, &raw)?;
        let text = normalize(&raw);
        let board = scan_board(&text);
        let mode = args["kind"].as_str().unwrap_or("blocks");
        let title = clean_title(args)?;
        let id = identifier("modelo")?;
        let mut ids = card_ids(args)?;
        let cards: Vec<_> = board
            .cards
            .iter()
            .map(|c| (fields(c.attrs), c.body))
            .collect();
        if ids.iter().any(|id| {
            !cards
                .iter()
                .any(|(a, _)| get(a, "id") == *id && get(a, "type") != "arrow")
        }) {
            return Err("Bloco indisponível.".into());
        }
        let mut resources = BTreeMap::new();
        let mut body=format!("---\ntela: 1\nkind: board\nid: {}\ntitle: {}\nscratchpad: true\nmodelKind: {mode}\n---\n\n# {}\n\n",identifier("b")?,json_string(title),title);
        if mode == "blocks" {
            let groups: BTreeSet<_> = cards
                .iter()
                .filter(|(a, _)| ids.contains(get(a, "id")))
                .map(|(a, _)| get(a, "groupId"))
                .filter(|g| !g.is_empty())
                .collect();
            for (a, _) in &cards {
                if groups.contains(get(a, "groupId")) {
                    ids.insert(get(a, "id"));
                }
            }
            let chosen = cards
                .iter()
                .filter(|(a, _)| {
                    ids.contains(get(a, "id"))
                        || (get(a, "type") == "arrow"
                            && ids.contains(get(a, "from"))
                            && ids.contains(get(a, "to")))
                })
                .cloned()
                .collect();
            let (content, _) = self.copy_model_cards(
                chosen,
                &space,
                &format!("{DIR}/{id}"),
                (0., 0.),
                &mut resources,
            )?;
            body.push_str(&content);
        } else {
            if ids.len() != 1 {
                return Err("Selecione somente um bloco.".into());
            }
            let source = &cards
                .iter()
                .find(|(a, _)| ids.contains(get(a, "id")))
                .ok_or("Bloco ausente.")?
                .0;
            let mut sample = fields("type=rectangle x=0 y=0 w=120 h=80");
            sample.insert("id".into(), identifier("c")?);
            preset(source, mode, &mut sample)?;
            body.push_str(&card_source(&serialize_attrs(&sample), ""));
        }
        if body.len() as u64 > 2 * MAX_TEXT {
            return Err("Modelo acima de 2 MiB.".into());
        }
        self.with_resources(resources, || self.write_new(&file(&id), &body))?;
        Ok(json!({"id":id,"kind":mode,"modelRevision":revision(&body)}))
    }
    // Validate the entire selection before materializing legacy relative assets.
    fn with_resources(
        &self,
        resources: BTreeMap<String, String>,
        commit: impl FnOnce() -> Outcome<()>,
    ) -> Outcome<()> {
        let mut created = Vec::<String>::new();
        let result = (|| {
            for (source, target) in resources {
                self.workspace.copy_file(&source, &target).map_err(string)?;
                created.push(target);
            }
            commit()
        })();
        if result.is_err() {
            for path in created {
                let _ = self.workspace.remove_file(&path);
            }
        }
        result
    }

    fn copy_model_cards(
        &self,
        mut cards: Vec<(Attrs, &str)>,
        src: &str,
        dst: &str,
        (x, y): (f64, f64),
        resources: &mut BTreeMap<String, String>,
    ) -> Outcome<(String, Vec<String>)> {
        if cards.is_empty() || cards.len() > 256 {
            return Err("Use de 1 a 256 blocos.".into());
        }
        let mut remap = BTreeMap::new();
        let mut left = f64::MAX;
        let mut top = f64::MAX;
        for (a, _) in &cards {
            if get(a, "id").is_empty()
                || remap
                    .insert(get(a, "id").to_owned(), identifier("c")?)
                    .is_some()
            {
                return Err("ID de bloco inválido.".into());
            }
            if get(a, "type") != "arrow" {
                left = left.min(number(a, "x"));
                top = top.min(number(a, "y"));
            }
        }
        let mut groups = BTreeMap::new();
        let mut out = String::new();
        let mut ids = Vec::new();
        for (a, body) in &mut cards {
            let id = remap[get(a, "id")].clone();
            ids.push(id.clone());
            a.insert("id".into(), id);
            for key in ["groupId", "contactId"] {
                if let Some(v) = a.get_mut(key).filter(|v| !v.is_empty()) {
                    *v = groups
                        .entry((key, v.clone()))
                        .or_insert(identifier(if key == "groupId" {
                            "grupo"
                        } else {
                            "contact"
                        })?)
                        .clone();
                }
            }
            if get(a, "type") == "arrow" {
                for k in ["from", "to"] {
                    let dest = remap.get(get(a, k)).ok_or("Seta sem destino.")?.clone();
                    a.insert(k.into(), dest);
                }
            } else {
                for (k, offset) in [("x", x - left), ("y", y - top)] {
                    let pos = number(a, k) + offset;
                    if pos.abs() > 1_000_000.0 {
                        return Err("Posição fora dos limites.".into());
                    }
                    a.insert(k.into(), pos.to_string());
                }
            }
            if get(a, "type") == "board" && !get(a, "ref").is_empty() {
                let target = space_path(&child(src, get(a, "ref")))?;
                a.remove("ref");
                a.insert("target".into(), target);
            }
            if dst.starts_with(".sync_")
                && matches!(get(a, "type"), "synced" | "database" | "database-query")
            {
                return Err("Destino sincronizado incompatível.".into());
            }
            for k in [
                "src",
                "ref",
                "preview",
                "siteIcon",
                "iconImage",
                "quoteImage",
            ] {
                let value = get(a, k);
                if let Some((dir, name)) = value
                    .split_once('/')
                    .filter(|(d, _)| matches!(*d, "assets" | "docs"))
                {
                    if !safe_part(name) {
                        return Err("Recurso local inválido.".into());
                    }
                    let from = child(src, value);
                    let ext = name.rsplit_once('.').map_or("", |(_, s)| s);
                    if !ext.bytes().all(|b| b.is_ascii_alphanumeric()) || ext.is_empty() {
                        return Err("Extensão inválida.".into());
                    }
                    if let Some(existing) = resources.get(&from) {
                        let rel = existing
                            .strip_prefix(dst)
                            .unwrap_or(existing)
                            .trim_start_matches('/');
                        a.insert(k.into(), rel.into());
                        continue;
                    }
                    let stat = self
                        .workspace
                        .stat(&from)
                        .map_err(string)?
                        .ok_or("Recurso local ausente.")?;
                    if stat.is_dir || stat.size > crate::READ_MAX_FILE {
                        return Err("Recurso local inválido.".into());
                    }
                    let prefix = if k == "preview" { "bookmark" } else { "asset" };
                    let new = format!("{dir}/{}.{ext}", identifier(prefix)?);
                    let target = child(dst, &new);
                    if self.workspace.stat(&target).map_err(string)?.is_some() {
                        return Err("Recurso já existente.".into());
                    }
                    resources.insert(from, target);
                    a.insert(k.into(), new);
                }
            }
            out.push_str(&card_source(&serialize_attrs(a), body));
            out.push('\n');
        }
        Ok((out, ids))
    }
    fn apply_model(&self, args: &Value, md: &str) -> Outcome<Value> {
        let space = canvas::canvas_space(arg(args, "space")?)?;
        let path = board_file(&space);
        let before = self.read(&path)?;
        required_revision(args, &before)?;
        let text = normalize(&before);
        let board = scan_board(&text);
        let model = normalize(md);
        let b = scan_board(&model);
        if !is_board(board.frontmatter) || !is_board(b.frontmatter) {
            return Err("Canvas inválido.".into());
        }
        let mode = kind(b.frontmatter);
        let mut resources = BTreeMap::new();
        let (after, ids) = if mode == "blocks" {
            let bottom = board
                .cards
                .iter()
                .map(|c| {
                    let a = fields(c.attrs);
                    number(&a, "y") + number(&a, "h")
                })
                .fold(48., f64::max);
            let cards = b.cards.iter().map(|c| (fields(c.attrs), c.body)).collect();
            let (content, ids) = self.copy_model_cards(
                cards,
                &format!("{DIR}/{}", arg(args, "id")?),
                &space,
                (
                    args["x"].as_f64().unwrap_or(72.),
                    args["y"].as_f64().unwrap_or(bottom + 24.),
                ),
                &mut resources,
            )?;
            (format!("{}\n\n{content}", text.trim_end_matches('\n')), ids)
        } else {
            let sample = fields(b.cards.first().ok_or("Modelo vazio.")?.attrs);
            let mut targets = card_ids(args)?;
            let mut ids = vec![];
            let mut lines = text.split_inclusive('\n');
            let mut cursor = 1;
            let mut out = String::new();
            for card in board.cards {
                let mut a = fields(card.attrs);
                if !targets.remove(get(&a, "id")) {
                    continue;
                }
                if get(&a, "type") == "arrow" || matches!(get(&a, "locked"), "1" | "true") {
                    return Err("Bloco travado ou incompatível.".into());
                }
                preset(&sample, &mode, &mut a)?;
                ids.push(get(&a, "id").to_string());
                out.extend(lines.by_ref().take(card.first_line - cursor));
                out.push_str(&card_source(&serialize_attrs(&a), card.body));
                for _ in card.first_line..=card.last_line {
                    lines.next();
                }
                cursor = card.last_line + 1;
            }
            if !targets.is_empty() {
                return Err("Bloco indisponível.".into());
            }
            out.extend(lines);
            (out, ids)
        };
        if after.len() as u64 > MAX_BOARD {
            return Err("Canvas acima de 8 MiB.".into());
        }
        self.with_resources(resources, || {
            self.workspace.write_text(&path, &after).map_err(string)
        })?;
        Ok(json!({"ids":ids,"revision":revision(&after)}))
    }
}
