use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use std::collections::BTreeSet;

struct Kind {
    name: &'static str,
    width: i64,
    height: i64,
    props: &'static str,
}

const KINDS: &[Kind] = &[
    Kind {
        name: "rating",
        width: 234,
        height: 56,
        props: "",
    },
    Kind {
        name: "tag",
        width: 266,
        height: 56,
        props: "",
    },
    Kind {
        name: "audio",
        width: 360,
        height: 176,
        props: "src assetName audioTitle",
    },
    Kind {
        name: "note",
        width: 288,
        height: 168,
        props: "size align",
    },
    Kind {
        name: "text",
        width: 240,
        height: 72,
        props: "size align",
    },
    Kind {
        name: "title",
        width: 288,
        height: 72,
        props: "level align",
    },
    Kind {
        name: "todo",
        width: 240,
        height: 72,
        props: "checked",
    },
    Kind {
        name: "quote",
        width: 312,
        height: 168,
        props: "quoteEmoji quoteImage size align",
    },
    Kind {
        name: "code",
        width: 456,
        height: 240,
        props: "language",
    },
    Kind {
        name: "doc",
        width: 480,
        height: 360,
        props: "topicId docSize",
    },
    Kind {
        name: "table",
        width: 432,
        height: 216,
        props: "",
    },
    Kind {
        name: "database",
        width: 576,
        height: 336,
        props: "databaseAutoExpand databaseSize",
    },
    Kind {
        name: "database-query",
        width: 576,
        height: 336,
        props: "databaseAutoExpand databaseSize",
    },
    Kind {
        name: "arrow",
        width: 1,
        height: 1,
        props: "from to route head smooth points",
    },
    Kind {
        name: "line",
        width: 120,
        height: 1,
        props: "route head smooth points",
    },
    Kind {
        name: "draw",
        width: 120,
        height: 120,
        props: "sw",
    },
    Kind {
        name: "frame",
        width: 504,
        height: 360,
        props: "size align",
    },
    Kind {
        name: "rectangle",
        width: 240,
        height: 144,
        props: "fill",
    },
    Kind {
        name: "divider",
        width: 336,
        height: 24,
        props: "infinite",
    },
    Kind {
        name: "board",
        width: 312,
        height: 72,
        props: "target borderStyle",
    },
    Kind {
        name: "image",
        width: 240,
        height: 240,
        props: "src crop cropBaseSize assetName",
    },
    Kind {
        name: "image-frame",
        width: 312,
        height: 288,
        props: "src crop cropBaseSize assetName imageTitle",
    },
    Kind {
        name: "banner",
        width: 720,
        height: 192,
        props: "src crop cropBaseSize assetName imageHeight bannerPosition bannerIcon",
    },
    Kind {
        name: "link",
        width: 312,
        height: 72,
        props: "url",
    },
    Kind {
        name: "bookmark",
        width: 432,
        height: 168,
        props: "url",
    },
    Kind {
        name: "button-mark",
        width: 248,
        height: 44,
        props: "url bookmarkWidth bookmarkHeight",
    },
    Kind {
        name: "hex-color",
        width: 168,
        height: 96,
        props: "hexBorder",
    },
    Kind {
        name: "alarm",
        width: 312,
        height: 120,
        props: "alarmDay alarmClock alarmMode alarmEmoji alarmImage",
    },
    Kind {
        name: "synced",
        width: 480,
        height: 336,
        props: "syncId",
    },
    Kind {
        name: "clock",
        width: 168,
        height: 72,
        props: "",
    },
];
const OPS: &str = "space_icon {icon:{emoji} or {image:PNG media ref} or null} sets the Space itself; create {type, key?, markdown?, props?, data?, icon?, x?, y?, w?, h?, placement?, below?, copyHeight?}; update {id, markdown?, props?, data?, icon?, x?, y?, w?, h?, placement?}; topic {title, markdown?, key?, x?, y?, w?, h?}; records {id, upsert?, remove?}; format {source, sourceSpace?, targets, mode:'size'|'colors'|'both'}; arrange {ids, layout:'row'|'column'|'grid', x?, y?, gap?, columns?}; group/ungroup {ids}; lock {ids, locked}; move {ids, dx, dy}; remove {ids} (unlink only); sync {ids, title, key?}. A create key can be referenced as @key later in the batch. placement is 'snap' or 'insert'. below is a card ID or @key; copyHeight is optional.";
pub(super) fn shortcut_icon(attrs: &BTreeMap<String, String>) -> Value {
    if let Some(emoji) = attrs.get("iconEmoji").filter(|value| !value.is_empty()) {
        json!({"emoji":emoji})
    } else if let Some(image) = attrs.get("iconImage").filter(|value| !value.is_empty()) {
        json!({"image":image})
    } else {
        Value::Null
    }
}

const COMMON: &str = "color borderColor locked";
const DB_TYPES: &[&str] = &[
    "text", "number", "date", "checkbox", "select", "multi", "url", "relation", "rollup",
];

pub(super) fn schema(args: &Value) -> Outcome<Value> {
    if let Some(name) = args["type"].as_str() {
        let kind = kind(name)?;
        Ok(
            json!({"type":name,"props":kind.props.split_whitespace().chain(COMMON.split_whitespace()).collect::<Vec<_>>(),
            "size":[kind.width,kind.height],"icon":if name == "board" { "{emoji} or {image:media reference}; null clears" } else { "" },"data":match name {
                "database" => "object with name, properties [{id,name,type,options?}], records [{id,name,values,topicId?}], view? and views?",
                "database-query" => "object with name, source (database ID or @key), property (field ID), view? and views?; supply source or property",
                "rating" => "markdown: integer string 0 to 5",
                "tag" => "markdown: one #tag or @mention per line",
                "audio" => "props.src from put_canvas_audio; optional audioTitle and assetName; markdown description",
                "table" => "object with columns [{color?,align?}] and rows [{color?,cells:[strings]}]",
                _ => "",
            }}),
        )
    } else {
        Ok(
            json!({"types":KINDS.iter().map(|kind|kind.name).collect::<Vec<_>>(),"operations":OPS,
            "references":"For banners use props.bannerIcon true/false/null (inherit). Changing src clears omitted crop, bannerPosition and assetName. For Space aliases use board.props.target. In Markdown use [[Space/path]] to generate backlinks. Arrow props from/to reference card IDs or @keys. Images accept workspace media refs; upload via put_canvas_image."}),
        )
    }
}

fn kind(name: &str) -> Outcome<&'static Kind> {
    KINDS
        .iter()
        .find(|kind| kind.name == name)
        .ok_or_else(|| format!("Tipo de bloco desconhecido: {name}."))
}
fn text(value: &Value, name: &str, max: usize) -> Outcome<String> {
    let value = value
        .as_str()
        .ok_or_else(|| format!("Informe {name} como texto."))?;
    if value.len() > max || value.contains('\0') {
        return Err(format!("{name} inválido ou longo demais."));
    }
    Ok(value.into())
}
fn finite(value: &Value, min: f64, max: f64) -> Outcome<f64> {
    finite_number(value, min, max).ok_or_else(|| "Número fora dos limites do canvas.".into())
}

fn name(value: &Value, field: &str) -> Outcome<String> {
    let value = text(value, field, 160)?;
    let value = value.trim();
    if value.is_empty() || value.chars().any(char::is_control) {
        return Err(format!("Nome inválido em {field}."));
    }
    Ok(value.into())
}

struct Card {
    attrs: BTreeMap<String, String>,
    body: String,
    lines: Option<(usize, usize)>,
    changed: bool,
    removed: bool,
}
impl Card {
    fn get(&self, key: &str) -> &str {
        self.attrs.get(key).map(String::as_str).unwrap_or("")
    }
    fn set(&mut self, key: &str, value: String) {
        if self.get(key) != value {
            if value.is_empty() {
                self.attrs.remove(key);
            } else {
                self.attrs.insert(key.into(), value);
            }
            self.changed = true;
        }
    }
    fn locked(&self) -> bool {
        matches!(self.get("locked"), "true" | "1")
    }
    fn editable(&self) -> Outcome<()> {
        if self.locked() {
            Err(format!("O bloco {} está travado.", self.get("id")))
        } else {
            Ok(())
        }
    }
    fn number(&self, key: &str) -> f64 {
        self.get(key)
            .parse::<f64>()
            .ok()
            .filter(|n| n.is_finite())
            .unwrap_or(0.0)
    }
    fn stackable(&self) -> bool {
        !self.removed
            && !matches!(self.get("type"), "frame" | "arrow" | "line")
            && self.number("w") > 0.0
            && self.number("h") > 0.0
    }
}

struct Edit<'a> {
    server: &'a Server,
    space: &'a str,
    cards: Vec<Card>,
    keys: BTreeMap<String, String>,
    files: BTreeMap<String, String>,
}
impl<'a> Edit<'a> {
    fn lookup(&self, value: &str) -> Outcome<usize> {
        let id = value
            .strip_prefix('@')
            .map_or(Some(value), |key| self.keys.get(key).map(String::as_str))
            .ok_or_else(|| format!("Chave ainda não definida: {value}."))?;
        self.cards
            .iter()
            .position(|card| !card.removed && card.get("id") == id)
            .ok_or_else(|| format!("Bloco não encontrado: {id}."))
    }

    fn ids(&self, arg: &Value) -> Outcome<Vec<usize>> {
        let array = arg
            .as_array()
            .filter(|values| !values.is_empty() && values.len() <= 60)
            .ok_or("Informe de 1 a 60 IDs de blocos.")?;
        let mut ids = Vec::new();
        for value in array {
            let index = self.lookup(&text(value, "id", 120)?)?;
            if !ids.contains(&index) {
                ids.push(index);
            }
        }
        Ok(ids)
    }

    fn register(&mut self, key: &Value, id: &str) -> Outcome<()> {
        if !key.is_null() {
            let key = text(key, "key", 48)?;
            if key.is_empty()
                || !key
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
                || self.keys.contains_key(&key)
            {
                return Err(
                    "Use chaves únicas com letras ASCII, números, hífen ou sublinhado.".into(),
                );
            }
            self.keys.insert(key, id.into());
        }
        Ok(())
    }

    fn read_file(&self, path: &str) -> Outcome<String> {
        if let Some(value) = self.files.get(path) {
            Ok(value.clone())
        } else {
            self.server.read(path)
        }
    }

    fn media(&self, value: &str) -> Outcome<()> {
        let rel = super::super::media::media_path(value)
            .ok_or("Informe uma referência media: do workspace.")?;
        if !value.rsplit_once('.').is_some_and(|(_, ext)| {
            matches!(
                ext,
                "png" | "jpg" | "jpeg" | "gif" | "webp" | "jxl" | "avif" | "bmp" | "ico"
            )
        }) || !self
            .server
            .workspace
            .stat(&rel)
            .map_err(string)?
            .is_some_and(|s| !s.is_dir)
        {
            return Err("A imagem não existe no acervo do workspace.".into());
        }
        Ok(())
    }

    fn props(&self, card: &mut Card, input: &Value) -> Outcome<()> {
        if input.is_null() {
            return Ok(());
        }
        let input = input.as_object().ok_or("props deve ser um objeto.")?;
        let def = kind(card.get("type"))?;
        for (key, value) in input {
            if !def
                .props
                .split_whitespace()
                .chain(COMMON.split_whitespace())
                .any(|allowed| allowed == key)
            {
                return Err(format!(
                    "O bloco {} não aceita a propriedade {key}.",
                    def.name
                ));
            }
            if value.is_null() {
                card.set(key, String::new());
                continue;
            }
            let mut rendered = match value {
                Value::String(s) => text(value, key, 8192).map(|_| s.clone())?,
                Value::Bool(_) | Value::Number(_) => value.to_string(),
                Value::Array(_) if key == "points" => value.to_string(),
                _ => return Err(format!("Valor incompatível com {key}.")),
            };
            match key.as_str() {
                "color" | "borderColor" => {
                    let args = json!({(key):rendered});
                    let checked = positioned(BTreeMap::new(), &args)?;
                    rendered = checked.get(key).cloned().unwrap_or_default();
                }
                "src" if def.name == "audio" => {}
                "src" | "alarmImage" | "quoteImage" => self.media(&rendered)?,
                "from" | "to" => rendered = self.cards[self.lookup(&rendered)?].get("id").into(),
                "language" => {
                    rendered = rendered.trim().to_lowercase();
                    if rendered.len() > 32
                        || !rendered
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"+#-_".contains(&b))
                    {
                        return Err("Identificador de linguagem inválido.".into());
                    }
                }
                "url" => {
                    rendered = web_url(&rendered)?.to_string();
                }
                "target" => {
                    rendered = space_path(&rendered)?;
                    if rendered.is_empty() {
                        return Err("Escolha um Space filho como destino.".into());
                    }
                    let source = self.read_file(&board_file(&rendered))?;
                    let normalized = normalize(&source);
                    let target = scan_board(&normalized);
                    if !is_board(target.frontmatter) {
                        return Err("Destino inválido.".into());
                    }
                    if card.body.is_empty() {
                        card.body = title(target.frontmatter, &rendered);
                    }
                    card.set("ref", String::new());
                    card.set(
                        "targetId",
                        meta_value(target.frontmatter, "id").unwrap_or_default(),
                    );
                }
                "syncId" => {
                    if !sync_name(&rendered) {
                        return Err("ID de grupo sincronizado inválido.".into());
                    }
                    self.read_file(&format!(".{rendered}/board.md"))?;
                }
                "topicId" => {
                    if !topic_name(&rendered) {
                        return Err("ID de tópico inválido.".into());
                    }
                    let source = self.read_file(&format!("topics/{rendered}.md"))?;
                    if card.body.is_empty() {
                        card.body = title(scan_board(&normalize(&source)).frontmatter, &rendered);
                    }
                    card.set("ref", String::new());
                }
                "points" => {
                    let points: Value = serde_json::from_str(&rendered).map_err(string)?;
                    validate_points(&points)?;
                }
                "locked" | "checked" | "infinite" | "smooth" | "hexBorder"
                | "databaseAutoExpand" => {
                    if !matches!(rendered.as_str(), "true" | "false" | "1" | "0") {
                        return Err(format!("Use true ou false em {key}."));
                    }
                }
                _ => {}
            }
            card.set(key, rendered);
        }
        Ok(())
    }

    fn verify(&mut self, card: &mut Card, changed_url: bool, fresh: bool) -> Outcome<()> {
        if self.space.starts_with(".sync_")
            && fresh
            && matches!(
                card.get("type"),
                "synced" | "database" | "database-query" | "alarm" | "table" | "clock"
            )
        {
            return Err("Esse tipo não pode ser inserido em um grupo sincronizado.".into());
        }
        match card.get("type") {
            "arrow" => {
                let from = self.lookup(card.get("from"))?;
                let to = self.lookup(card.get("to"))?;
                if from == to
                    || [from, to]
                        .iter()
                        .any(|&i| matches!(self.cards[i].get("type"), "arrow" | "line"))
                {
                    return Err("Conecte dois blocos distintos do mesmo Space.".into());
                }
            }
            "line" => {
                let points: Value = serde_json::from_str(card.get("points")).map_err(string)?;
                if validate_points(&points)? < 2 {
                    return Err("Uma linha precisa de pelo menos dois pontos.".into());
                }
            }
            "image" | "image-frame" | "banner" if fresh => self.media(card.get("src"))?,
            "doc" if card.get("topicId").is_empty() && card.get("ref").is_empty() => {
                return Err("Use uma referência a um tópico existente ou a operação topic.".into());
            }
            "board" if card.get("target").is_empty() && card.get("ref").is_empty() => {
                return Err(
                    "Use props.target para um atalho ou create_space para criar um Space.".into(),
                );
            }
            "synced" if !sync_name(card.get("syncId")) => {
                return Err("Informe o ID de um grupo sincronizado.".into())
            }
            "link" => {
                web_url(card.get("url"))?;
            }
            "bookmark" if changed_url || fresh => {
                let url = web_url(card.get("url"))?;
                card.body = if card.get("bookmarkTitle").is_empty() {
                    url.host_str().unwrap_or_default().into()
                } else {
                    card.get("bookmarkTitle").into()
                };
                card.set("preview", String::new());
                card.set("siteIcon", String::new());
                card.set("bookmarkPending", "1".into());
                card.set("previewRevision", identifier("pv")?);
            }
            "button-mark" if changed_url || fresh => {
                let url = web_url(card.get("url"))?;
                let label = if card.body.is_empty() || !fresh {
                    url.host_str().unwrap_or_default().into()
                } else {
                    card.body.clone()
                };
                let snapshot =
                    json!({"url":url.as_str(),"title":label,"description":"","image":null});
                let reference =
                    media_payload(&mut self.files, snapshot.to_string().as_bytes(), "json");
                card.body = label;
                card.set("preview", reference);
                card.set("siteIcon", String::new());
                card.set("previewRevision", identifier("pv")?);
            }
            "hex-color" => {
                hex_color(card.body.trim())?;
            }
            "draw" => {
                if card.body.split_whitespace().take(4001).count() > 4000
                    || card.body.split_whitespace().any(|p| {
                        let Some((x, y)) = p.split_once(',') else {
                            return true;
                        };
                        [x, y].iter().any(|s| {
                            !s.parse::<f64>()
                                .ok()
                                .is_some_and(|v| v.is_finite() && v.abs() <= 1_000_000.0)
                        })
                    })
                {
                    return Err("Informe até 4000 pontos de desenho no formato x,y.".into());
                }
            }
            _ => {}
        }
        Ok(())
    }

    fn place(&mut self, index: usize, mode: &Value) -> Outcome<()> {
        match mode.as_str().unwrap_or("") {
            "" => Ok(()),
            "snap" => {
                layout::snap(&mut self.cards, index);
                Ok(())
            }
            "insert" => layout::insert(&mut self.cards, index),
            _ => Err("placement deve ser snap ou insert.".into()),
        }
    }

    fn create(&mut self, op: &Value) -> Outcome<usize> {
        let def = kind(arg(op, "type")?)?;
        let id = identifier("c")?;
        let mut card = Card {
            attrs: BTreeMap::from([
                ("id".into(), id.clone()),
                ("type".into(), def.name.into()),
                ("createdAt".into(), super::now_ms().to_string()),
                ("x".into(), "0".into()),
                ("y".into(), "0".into()),
                ("w".into(), def.width.to_string()),
                ("h".into(), def.height.to_string()),
            ]),
            body: String::new(),
            lines: None,
            changed: true,
            removed: false,
        };
        self.modify(&mut card, op, true)?;
        if let Some(reference) = op.get("below") {
            let reference = self.lookup(&text(reference, "below", 120)?)?;
            layout::below(&mut card, &self.cards[reference], &self.cards, op)?;
        } else {
            if op.get("copyHeight").is_some() {
                return Err("Use copyHeight junto com below.".into());
            }
            layout::size_title(&mut card, op);
        }
        self.register(&op["key"], &id)?;
        self.cards.push(card);
        let index = self.cards.len() - 1;
        self.place(index, &op["placement"])?;
        Ok(index)
    }

    fn set_icon(&self, card: &mut Card, value: &Value) -> Outcome<()> {
        if card.get("type") != "board" {
            return Err("Use icon apenas em blocos de Space.".into());
        }
        let (emoji, image) = self.icon_values(value)?;
        card.set("iconEmoji", emoji);
        card.set("iconImage", image);
        Ok(())
    }

    fn icon_values(&self, value: &Value) -> Outcome<(String, String)> {
        let (emoji, image) = if value.is_null() {
            (String::new(), String::new())
        } else {
            let icon = value
                .as_object()
                .filter(|icon| icon.len() == 1)
                .ok_or("Informe icon como {emoji}, {image} ou null.")?;
            if let Some(value) = icon.get("emoji") {
                (name(value, "emoji")?, String::new())
            } else if let Some(value) = icon.get("image") {
                let image = text(value, "image", 80)?;
                self.media(&image)?;
                (String::new(), image)
            } else {
                return Err("Informe icon como {emoji}, {image} ou null.".into());
            }
        };
        Ok((emoji, image))
    }

    fn modify(&mut self, card: &mut Card, op: &Value, fresh: bool) -> Outcome<()> {
        let old_url = card.get("url").to_owned();
        let props = &op["props"];
        if card.get("type") == "banner" {
            if let Some(value) = props.get("bannerIcon") {
                if !value.is_null()
                    && !value.is_boolean()
                    && !matches!(value.as_str(), Some("true" | "false"))
                {
                    return Err("bannerIcon deve ser true, false ou null.".into());
                }
            }
            if props.get("src").is_some_and(|src| src != card.get("src")) {
                for key in ["crop", "cropBaseSize", "bannerPosition", "assetName"] {
                    if props.get(key).is_none() {
                        card.set(key, String::new());
                    }
                }
            }
        }
        self.props(card, props)?;
        if let Some(icon) = op.get("icon") {
            self.set_icon(card, icon)?;
        }
        for field in ["x", "y", "w", "h"] {
            if let Some(value) = op.get(field) {
                let min = if field == "w" || field == "h" {
                    1.0
                } else {
                    -1_000_000.0
                };
                card.set(field, finite(value, min, 1_000_000.0)?.to_string());
            }
        }
        if !op["data"].is_null() {
            let data = self.compiled_data(card.get("type"), op["data"].clone(), fresh)?;
            card.body = data;
            card.changed = true;
        } else if let Some(value) = op.get("markdown") {
            if matches!(card.get("type"), "database" | "database-query" | "table") {
                return Err("Use data para tabelas e bases de dados.".into());
            }
            card.body = text(value, "markdown", MAX_TEXT as usize)?;
            if matches!(card.get("type"), "bookmark" | "button-mark") {
                card.set("bookmarkTitle", text(value, "markdown", 240)?.trim().into());
            }
            card.changed = true;
        } else if fresh && matches!(card.get("type"), "database" | "table" | "database-query") {
            card.body = self.compiled_data(card.get("type"), json!({}), true)?;
        }
        if fresh && card.get("type") == "rating" && op.get("markdown").is_none() {
            card.body = "0".into();
        }
        if fresh || op.get("markdown").is_some() {
            validate_marker(card.get("type"), &card.body)?;
        }
        if card.get("type") == "audio" && (fresh || props.get("src").is_some()) {
            let src = card.get("src");
            crate::media::audio_mime(src).ok_or("Formato de áudio inválido.")?;
            let bytes = self.server.workspace.read_audio(src).map_err(string)?;
            check_audio(&bytes, src.rsplit('.').next().unwrap_or(""))?;
            card.set("bytes", bytes.len().to_string());
        }
        self.verify(card, old_url != card.get("url"), fresh)
    }

    fn update(&mut self, op: &Value) -> Outcome<usize> {
        if op.get("below").is_some() || op.get("copyHeight").is_some() {
            return Err("Use below e copyHeight na operação create.".into());
        }
        let index = self.lookup(arg(op, "id")?)?;
        self.cards[index].editable()?;
        let mut card = Card {
            attrs: self.cards[index].attrs.clone(),
            body: self.cards[index].body.clone(),
            lines: self.cards[index].lines,
            changed: self.cards[index].changed,
            removed: false,
        };
        self.modify(&mut card, op, false)?;
        self.cards[index] = card;
        self.place(index, &op["placement"])?;
        Ok(index)
    }

    fn topic_file(&mut self, title: &str, markdown: &str) -> Outcome<String> {
        let id = identifier("topic")?;
        let value = format!(
            "---\ntela: 1\nkind: doc\nid: {id}\ntitle: {}\n---\n\n{markdown}\n",
            json_string(title)
        );
        self.files.insert(format!("topics/{id}.md"), value);
        Ok(id)
    }

    fn topic(&mut self, op: &Value) -> Outcome<usize> {
        let title = name(&op["title"], "title")?;
        let markdown = op
            .get("markdown")
            .map(|v| text(v, "markdown", MAX_TEXT as usize))
            .transpose()?
            .unwrap_or_default();
        let id = self.topic_file(&title, &markdown)?;
        let mut input = op.clone();
        input["type"] = json!("doc");
        input["markdown"] = json!(title);
        input["props"] = json!({"topicId":id});
        self.create(&input)
    }

    fn compiled_data(&mut self, typ: &str, mut data: Value, new_topics: bool) -> Outcome<String> {
        validate_data_keys(&data)?;
        let obj = data
            .as_object_mut()
            .ok_or("data deve ser um objeto JSON.")?;
        if obj.get("version").is_some_and(|v| v != 1) {
            return Err("Use version: 1.".into());
        }
        obj.entry("version").or_insert(json!(1));
        match typ {
            "table" => {
                let columns = obj
                    .entry("columns")
                    .or_insert_with(|| json!([{}, {}, {}]))
                    .as_array()
                    .filter(|a| !a.is_empty() && a.len() <= 60 && a.iter().all(Value::is_object))
                    .ok_or("Colunas inválidas.")?
                    .len();
                let rows = obj
                    .entry("rows")
                    .or_insert_with(|| json!([{"cells":vec!["";columns]}]))
                    .as_array()
                    .filter(|a| !a.is_empty() && a.len() <= 1000)
                    .ok_or("Linhas inválidas.")?;
                if rows.iter().any(|row| {
                    !row["cells"].as_array().is_some_and(|cells| {
                        cells.len() == columns && cells.iter().all(Value::is_string)
                    })
                }) {
                    return Err("Cada linha precisa de uma célula textual por coluna.".into());
                }
                Ok(data.to_string())
            }
            "database" | "database-query" => {
                let label = name(
                    obj.entry("name").or_insert(json!(if typ == "database" {
                        "Base de dados"
                    } else {
                        "Consulta de dados"
                    })),
                    "name",
                )?;
                if typ == "database" {
                    let properties = obj
                        .entry("properties")
                        .or_insert(json!([]))
                        .as_array()
                        .filter(|a| a.len() <= 80)
                        .ok_or("Propriedades inválidas.")?;
                    let mut field_ids = BTreeSet::new();
                    for prop in properties {
                        let id = name(&prop["id"], "id da propriedade")?;
                        if matches!(
                            id.as_str(),
                            "name" | "__proto__" | "constructor" | "prototype"
                        ) || !field_ids.insert(id)
                            || !DB_TYPES.contains(&arg(prop, "type")?)
                        {
                            return Err(
                                "ID de propriedade duplicado/reservado ou tipo desconhecido."
                                    .into(),
                            );
                        }
                        name(&prop["name"], "nome da propriedade")?;
                    }
                    let records = obj
                        .entry("records")
                        .or_insert(json!([]))
                        .as_array_mut()
                        .filter(|a| a.len() <= 10_000)
                        .ok_or("Registros inválidos.")?;
                    let mut record_ids = BTreeSet::new();
                    for record in records {
                        let row = record.as_object_mut().ok_or("Registro inválido.")?;
                        if !row.contains_key("id") {
                            row.insert("id".into(), json!(identifier("r")?));
                        }
                        if !record_ids.insert(name(&row["id"], "id do registro")?) {
                            return Err("ID de registro duplicado.".into());
                        }
                        let title = text(row.entry("name").or_insert(json!("")), "nome", 160)?;
                        if !row.entry("values").or_insert(json!({})).is_object() {
                            return Err("values deve ser um objeto.".into());
                        }
                        if let Some(topic) = row.get("topicId") {
                            let topic = topic
                                .as_str()
                                .filter(|s| topic_name(s))
                                .ok_or("Tópico de registro inválido.")?;
                            self.read_file(&format!("topics/{topic}.md"))?;
                        } else if new_topics {
                            let content = row.get("content").and_then(Value::as_str).unwrap_or("");
                            let topic = self.topic_file(
                                if title.trim().is_empty() {
                                    "Registro"
                                } else {
                                    title.trim()
                                },
                                content,
                            )?;
                            row.insert("topicId".into(), json!(topic));
                        }
                    }
                } else {
                    let source = obj
                        .entry("source")
                        .or_insert(json!(""))
                        .as_str()
                        .ok_or("source inválido.")?
                        .to_owned();
                    let property = obj
                        .entry("property")
                        .or_insert(json!(""))
                        .as_str()
                        .ok_or("property inválido.")?;
                    if source.is_empty() && property.is_empty() {
                        return Err("Informe a base ou propriedade da consulta.".into());
                    }
                    if source.starts_with('@') {
                        let index = self.lookup(&source)?;
                        if self.cards[index].get("type") != "database" {
                            return Err("source deve apontar a uma base.".into());
                        }
                        obj.insert("source".into(), json!(self.cards[index].get("id")));
                    }
                }
                Ok(format!(
                    "# {label}\n\n\x60\x60\x60json\n{data}\n\x60\x60\x60"
                ))
            }
            _ => Err("Use data apenas em tabela, base ou consulta.".into()),
        }
    }

    fn records(&mut self, op: &Value) -> Outcome<usize> {
        let index = self.lookup(arg(op, "id")?)?;
        let card = &self.cards[index];
        card.editable()?;
        if card.get("type") != "database" {
            return Err("A operação records requer uma base de dados.".into());
        }
        let mut data = db_payload(&card.body)?;
        let list = data["records"]
            .as_array_mut()
            .ok_or("Base sem registros.")?;
        if let Some(remove) = op.get("remove") {
            let remove = remove
                .as_array()
                .filter(|a| a.len() <= 60 && a.iter().all(Value::is_string))
                .ok_or("remove deve listar IDs.")?;
            list.retain(|r| !remove.contains(&r["id"]));
        }
        if let Some(upsert) = op.get("upsert") {
            let upsert = upsert
                .as_array()
                .filter(|a| a.len() <= 60)
                .ok_or("upsert aceita até 60 registros.")?;
            for item in upsert {
                let patch = item.as_object().ok_or("Registro inválido.")?;
                if let Some(existing) = item["id"]
                    .as_str()
                    .and_then(|id| list.iter_mut().find(|r| r["id"] == id))
                {
                    for (key, value) in patch {
                        if key == "content" && existing["topicId"].is_string() {
                            return Err("Edite o conteúdo do registro com update_document no tópico referenciado.".into());
                        }
                        if key == "values" {
                            let values = existing[key]
                                .as_object_mut()
                                .ok_or("Registro com values inválido.")?;
                            let fields = value.as_object().ok_or("values deve ser um objeto.")?;
                            for (field, value) in fields {
                                if value.is_null() {
                                    values.remove(field);
                                } else {
                                    values.insert(field.clone(), value.clone());
                                }
                            }
                        } else {
                            existing[key] = value.clone();
                        }
                    }
                } else {
                    let mut row = item.clone();
                    if row.get("topicId").is_none() {
                        let label = row["name"]
                            .as_str()
                            .filter(|s| !s.trim().is_empty())
                            .unwrap_or("Registro");
                        let content = row["content"].as_str().unwrap_or("");
                        row["topicId"] = json!(self.topic_file(label, content)?);
                    }
                    list.push(row);
                }
            }
        }
        let body = self.compiled_data("database", data, false)?;
        self.cards[index].body = body;
        self.cards[index].changed = true;
        Ok(index)
    }

    fn format(&mut self, op: &Value) -> Outcome<Vec<usize>> {
        let source_id = arg(op, "source")?;
        let foreign = op["sourceSpace"]
            .as_str()
            .filter(|space| *space != self.space)
            .map(|space| read_one(self.server, space, source_id))
            .transpose()?;
        let source = if foreign.is_some() {
            None
        } else {
            Some(self.lookup(source_id)?)
        };
        let targets = self.ids(&op["targets"])?;
        let mode = op["mode"].as_str().unwrap_or("both");
        if !matches!(mode, "colors" | "size" | "both") {
            return Err("Use colors, size ou both.".into());
        }
        let can_size = |kind: &str| !matches!(kind, "line" | "arrow" | "draw");
        let border = |kind: &str| {
            matches!(
                kind,
                "board"
                    | "note"
                    | "text"
                    | "title"
                    | "quote"
                    | "bookmark"
                    | "button-mark"
                    | "rectangle"
                    | "image-frame"
                    | "todo"
                    | "alarm"
            )
        };
        let foreign_card = foreign.map(|(_, card)| card);
        let card = foreign_card
            .as_ref()
            .or_else(|| source.map(|i| &self.cards[i]))
            .ok_or("Origem indisponível.")?;
        let size = can_size(card.get("type")).then(|| (card.number("w"), card.number("h")));
        let color = card.get("color").to_owned();
        let shade = border(card.get("type")).then(|| card.get("borderColor").to_owned());
        for &index in &targets {
            if source == Some(index) {
                continue;
            }
            let card = &mut self.cards[index];
            card.editable()?;
            if mode != "size" {
                card.set("color", color.clone());
                if let Some(shade) = shade.as_ref().filter(|_| border(card.get("type"))) {
                    card.set("borderColor", shade.clone());
                }
            }
            if mode != "colors" {
                if let Some((w, h)) = size.filter(|_| can_size(card.get("type"))) {
                    let (min_w, min_h) = minimum(card.get("type"));
                    card.set("w", w.max(min_w).to_string());
                    card.set(
                        "h",
                        if card.get("type") == "button-mark" {
                            "44".into()
                        } else {
                            h.max(min_h).to_string()
                        },
                    );
                    if card.get("type") == "doc" {
                        card.set("docSize", String::new());
                    }
                }
            }
        }
        Ok(targets)
    }

    fn expand_groups(&self, mut ids: Vec<usize>) -> Vec<usize> {
        let groups: BTreeSet<_> = ids
            .iter()
            .filter_map(|&i| {
                let group = self.cards[i].get("groupId");
                (!group.is_empty()).then_some(group)
            })
            .collect();
        for (i, card) in self.cards.iter().enumerate() {
            if !card.removed && groups.contains(card.get("groupId")) && !ids.contains(&i) {
                ids.push(i);
            }
        }
        ids
    }

    fn group(&mut self, op: &Value, remove: bool) -> Outcome<Vec<usize>> {
        let ids = self.expand_groups(self.ids(&op["ids"])?);
        if !remove && ids.len() < 2 {
            return Err("Selecione pelo menos dois blocos.".into());
        }
        let group = if remove {
            String::new()
        } else {
            identifier("grupo")?
        };
        for &index in &ids {
            self.cards[index].editable()?;
            self.cards[index].set("groupId", group.clone());
        }
        Ok(ids)
    }

    fn arrange(&mut self, op: &Value) -> Outcome<Vec<usize>> {
        let ids = self.ids(&op["ids"])?;
        let mode = arg(op, "layout")?;
        let columns = match mode {
            "row" => ids.len(),
            "column" => 1,
            "grid" => op["columns"]
                .as_u64()
                .filter(|n| (1..=12).contains(n))
                .unwrap_or(3) as usize,
            _ => return Err("Use row, column ou grid.".into()),
        };
        let gap = op
            .get("gap")
            .map(|v| finite(v, 0.0, 1000.0))
            .transpose()?
            .unwrap_or(24.0);
        let left = op
            .get("x")
            .map(|v| finite(v, -1_000_000.0, 1_000_000.0))
            .transpose()?
            .unwrap_or(self.cards[ids[0]].number("x"));
        let mut y = op
            .get("y")
            .map(|v| finite(v, -1_000_000.0, 1_000_000.0))
            .transpose()?
            .unwrap_or(self.cards[ids[0]].number("y"));
        for row in ids.chunks(columns) {
            let mut x = left;
            let mut height: f64 = 0.0;
            for &index in row {
                let card = &mut self.cards[index];
                card.editable()?;
                if !card.stackable() || !card.get("groupId").is_empty() {
                    return Err("Organize blocos soltos; mantenha grupos e conexões juntos.".into());
                }
                if x.abs() > 1_000_000.0 || y.abs() > 1_000_000.0 {
                    return Err("A distribuição ultrapassaria os limites do canvas.".into());
                }
                card.set("x", x.to_string());
                card.set("y", y.to_string());
                x += card.number("w") + gap;
                height = height.max(card.number("h"));
            }
            y += height + gap;
        }
        Ok(ids)
    }

    fn sync(&mut self, op: &Value, frontmatter: &str) -> Outcome<usize> {
        if self.space.starts_with(".sync_") {
            return Err("Use um Space para criar um grupo sincronizado.".into());
        }
        let mut ids = self.expand_groups(self.ids(&op["ids"])?);
        let blocks: BTreeSet<_> = ids.iter().map(|&i| self.cards[i].get("id")).collect();
        for (i, card) in self.cards.iter().enumerate() {
            if !card.removed
                && card.get("type") == "arrow"
                && blocks.contains(card.get("from"))
                && blocks.contains(card.get("to"))
                && !ids.contains(&i)
            {
                ids.push(i);
            }
        }
        if ids.iter().all(|&i| self.cards[i].get("type") == "arrow") {
            return Err("Selecione pelo menos um bloco.".into());
        }
        let label = name(&op["title"], "title")?;
        let x = ids
            .iter()
            .map(|&i| self.cards[i].number("x"))
            .fold(f64::INFINITY, f64::min);
        let y = ids
            .iter()
            .map(|&i| self.cards[i].number("y"))
            .fold(f64::INFINITY, f64::min);
        let right = ids
            .iter()
            .map(|&i| self.cards[i].number("x") + self.cards[i].number("w"))
            .fold(f64::NEG_INFINITY, f64::max);
        let bottom = ids
            .iter()
            .map(|&i| self.cards[i].number("y") + self.cards[i].number("h"))
            .fold(f64::NEG_INFINITY, f64::max);
        let selected: BTreeSet<_> = ids
            .iter()
            .map(|&i| self.cards[i].get("id").to_owned())
            .collect();
        for &index in &ids {
            let card = &self.cards[index];
            card.editable()?;
            if matches!(
                card.get("type"),
                "synced" | "board" | "database" | "database-query"
            ) || card.get("src").starts_with("assets/")
                || card.get("ref").starts_with("docs/")
                || card.get("preview").starts_with("assets/")
                || (card.get("type") == "arrow"
                    && (!selected.contains(card.get("from")) || !selected.contains(card.get("to"))))
            {
                return Err(
                    "A seleção contém dependências que precisam ser sincronizadas pelo app.".into(),
                );
            }
        }
        if self.cards.iter().any(|card| {
            !card.removed
                && card.get("type") == "arrow"
                && !selected.contains(card.get("id"))
                && (selected.contains(card.get("from")) || selected.contains(card.get("to")))
        }) {
            return Err("Inclua as conexões da seleção antes de sincronizar.".into());
        }
        let sync = identifier("sync")?;
        let id = identifier("b")?;
        let source = meta_value(frontmatter, "id").unwrap_or_default();
        let meta = format!(
            "---\ntela: 1\nkind: board\nid: {id}\ntitle: {}\nsyncSourceId: {}\n---\n",
            json_string(&label),
            json_string(&source)
        );
        let blocks: Vec<_> = ids
            .iter()
            .map(|&i| {
                let mut attrs = self.cards[i].attrs.clone();
                attrs.remove("groupId");
                attrs.insert("x".into(), (self.cards[i].number("x") - x).to_string());
                attrs.insert("y".into(), (self.cards[i].number("y") - y).to_string());
                (serialize_attrs(&attrs), self.cards[i].body.as_str())
            })
            .collect();
        let document = assemble_board(
            &meta,
            &label,
            "",
            blocks.iter().map(|(a, b)| (a.as_str(), *b)),
        );
        self.files.insert(format!(".{sync}/board.md"), document);
        for index in ids {
            self.cards[index].removed = true;
        }
        self.create(
            &json!({"type":"synced","key":op["key"],"markdown":label,"props":{"syncId":sync},
            "x":x-12.0,"y":y-42.0,"w":(right-x+24.0).max(120.0),"h":(bottom-y+54.0).max(72.0)}),
        )
    }

    fn lock(&mut self, op: &Value) -> Outcome<Vec<usize>> {
        let ids = self.ids(&op["ids"])?;
        let locked = op["locked"]
            .as_bool()
            .ok_or("Informe locked como booleano.")?;
        for &index in &ids {
            self.cards[index].set("locked", if locked { "true".into() } else { String::new() });
        }
        Ok(ids)
    }

    fn move_selection(&mut self, op: &Value) -> Outcome<Vec<usize>> {
        let mut ids = self.expand_groups(self.ids(&op["ids"])?);
        let frames: Vec<_> = ids
            .iter()
            .filter_map(|&i| (self.cards[i].get("type") == "frame").then_some(&self.cards[i]))
            .collect();
        for (i, card) in self.cards.iter().enumerate() {
            if card.stackable()
                && !ids.contains(&i)
                && frames.iter().any(|frame| {
                    card.number("x") >= frame.number("x")
                        && card.number("y") >= frame.number("y")
                        && card.number("x") + card.number("w")
                            <= frame.number("x") + frame.number("w")
                        && card.number("y") + card.number("h")
                            <= frame.number("y") + frame.number("h")
                })
            {
                ids.push(i);
            }
        }
        let ids = self.expand_groups(ids);
        for &index in &ids {
            let card = &mut self.cards[index];
            card.editable()?;
            if card.get("type") == "arrow" {
                continue;
            }
            for (field, delta) in [("x", "dx"), ("y", "dy")] {
                let value = card.number(field) + finite(&op[delta], -1_000_000.0, 1_000_000.0)?;
                if value.abs() > 1_000_000.0 {
                    return Err("O movimento ultrapassaria o canvas.".into());
                }
                card.set(field, value.to_string());
            }
        }
        Ok(ids)
    }

    fn remove(&mut self, op: &Value) -> Outcome<Vec<usize>> {
        let mut ids = self.ids(&op["ids"])?;
        let items: BTreeSet<_> = ids
            .iter()
            .map(|&i| self.cards[i].get("id").to_owned())
            .collect();
        for (i, card) in self.cards.iter().enumerate() {
            if !card.removed
                && card.get("type") == "arrow"
                && (items.contains(card.get("from")) || items.contains(card.get("to")))
                && !ids.contains(&i)
            {
                ids.push(i);
            }
        }
        for &index in &ids {
            self.cards[index].editable()?;
            self.cards[index].removed = true;
        }
        Ok(ids)
    }
}

fn minimum(typ: &str) -> (f64, f64) {
    match typ {
        "note" => (96.0, 72.0),
        "text" => (48.0, 40.0),
        "title" => (120.0, 64.0),
        "todo" | "quote" => (120.0, 48.0),
        "frame" => (144.0, 96.0),
        "bookmark" => (252.0, 144.0),
        "button-mark" => (104.0, 44.0),
        "alarm" => (190.0, 102.0),
        "code" => (200.0, 108.0),
        "database" | "database-query" => (260.0, 168.0),
        "doc" => (216.0, 144.0),
        _ => (24.0, 24.0),
    }
}
fn hex_color(value: &str) -> Outcome<()> {
    if value.len() == 7
        && value.starts_with('#')
        && value.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
    {
        Ok(())
    } else {
        Err("Informe uma cor #RRGGBB.".into())
    }
}
fn sync_name(value: &str) -> bool {
    value.strip_prefix("sync_").is_some_and(|tail| {
        tail.len() == 8
            && tail
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
    })
}
pub(super) fn space_icon(meta: &str) -> Value {
    if let Some(image) = meta_value(meta, "iconImage").filter(|v| !v.is_empty()) {
        json!({"image":image})
    } else if let Some(emoji) = meta_value(meta, "iconEmoji").filter(|v| !v.is_empty()) {
        json!({"emoji":emoji})
    } else {
        Value::Null
    }
}

pub(super) fn meta_value(meta: &str, key: &str) -> Option<String> {
    let raw = meta
        .lines()
        .find_map(|line| line.strip_prefix(key)?.strip_prefix(':'))?
        .trim();
    Some(serde_json::from_str(raw).unwrap_or_else(|_| raw.to_owned()))
}
fn web_url(value: &str) -> Outcome<url::Url> {
    let url =
        url::Url::parse(value.trim()).map_err(|_| "Informe uma URL HTTP ou HTTPS completa.")?;
    if matches!(url.scheme(), "http" | "https")
        && url.host_str().is_some()
        && url.username().is_empty()
        && url.password().is_none()
        && value.len() <= 2048
    {
        Ok(url)
    } else {
        Err("Informe uma URL HTTP ou HTTPS sem credenciais.".into())
    }
}
fn validate_points(value: &Value) -> Outcome<usize> {
    let list = value
        .as_array()
        .filter(|a| a.len() <= 1000)
        .ok_or("Informe pontos como pares [x,y].")?;
    for entry in list {
        let xy = entry
            .as_array()
            .filter(|a| a.len() == 2)
            .ok_or("Informe pontos como pares [x,y].")?;
        for v in xy {
            finite(v, -1_000_000.0, 1_000_000.0)?;
        }
    }
    Ok(list.len())
}
fn validate_data_keys(value: &Value) -> Outcome<()> {
    match value {
        Value::Object(object) => {
            for (key, value) in object {
                if matches!(key.as_str(), "__proto__" | "prototype" | "constructor") {
                    return Err("Chave reservada em data.".into());
                }
                validate_data_keys(value)?;
            }
        }
        Value::Array(array) => {
            for value in array {
                validate_data_keys(value)?;
            }
        }
        _ => {}
    }
    Ok(())
}

pub(crate) fn db_payload(body: &str) -> Outcome<Value> {
    let body = body.trim();
    let payload = body
        .split_once("\n\x60\x60\x60json\n")
        .and_then(|(_, end)| end.strip_suffix("\n\x60\x60\x60"))
        .unwrap_or(body);
    serde_json::from_str(payload).map_err(string)
}
fn media_payload(files: &mut BTreeMap<String, String>, data: &[u8], ext: &str) -> String {
    let hash = format!("{:x}", Sha256::digest(data));
    let filename = format!("{hash}.{ext}");
    files.insert(
        format!(".tela/media/{}/{filename}", &hash[..2]),
        String::from_utf8_lossy(data).into_owned(),
    );
    format!("media:{filename}")
}

fn read_one(server: &Server, space: &str, id: &str) -> Outcome<(String, Card)> {
    let space = canvas_space(space)?;
    let md = server.read(&board_file(&space))?;
    let normalized = normalize(&md);
    let board = scan_board(&normalized);
    for block in board.cards {
        let attrs = fields(block.attrs);
        if attrs.get("id").is_some_and(|value| value == id) {
            return Ok((
                revision(&md),
                Card {
                    attrs,
                    body: block.body.into(),
                    lines: None,
                    changed: false,
                    removed: false,
                },
            ));
        }
    }
    Err("Bloco não encontrado.".into())
}

pub(super) fn read_data(server: &Server, args: &Value) -> Outcome<Value> {
    let space = arg(args, "space")?;
    let id = arg(args, "id")?;
    let (revision, card) = read_one(server, space, id)?;
    let typ = card.get("type").to_owned();
    let mut next = None;
    let data = match typ.as_str() {
        "table" | "database" | "database-query" => {
            let mut data = db_payload(&card.body)?;
            if let Some(records) = data["records"].as_array() {
                if let Some(id) = args["recordId"].as_str() {
                    let record = records
                        .iter()
                        .find(|row| row["id"] == id)
                        .ok_or("Registro não encontrado.")?;
                    data["records"] = json!([record]);
                } else {
                    let (_, visible, after) = page(records, args);
                    next = after;
                    data["records"] = json!(visible);
                }
            }
            data
        }
        "doc" => {
            let path = if topic_name(card.get("topicId")) {
                format!("topics/{}.md", card.get("topicId"))
            } else {
                document_path(&child(space, card.get("ref")))?
            };
            let source = server.read(&path)?;
            json!({"path":path,"markdown":source,
                "revision":super::revision(&source)})
        }
        _ => json!({"attributes":card.attrs,"markdown":card.body}),
    };
    Ok(json!({"space":space,"id":id,"type":typ,"revision":revision,"data":data,"nextOffset":next}))
}

fn check_audio(bytes: &[u8], ext: &str) -> Outcome<()> {
    let ok = match ext {
        "wav" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WAVE"),
        "mp3" => bytes.starts_with(b"ID3") || matches!(bytes, [255, 224..=255, ..]),
        "aac" => matches!(bytes, [255, 240..=255, ..]),
        "ogg" | "oga" | "opus" => bytes.starts_with(b"OggS"),
        "m4a" => bytes.get(4..8) == Some(b"ftyp"),
        "flac" => bytes.starts_with(b"fLaC"),
        "webm" => bytes.starts_with(&[26, 69, 223, 163]),
        _ => false,
    };
    if !ok {
        return Err("Formato de áudio incompatível com a extensão.".into());
    }
    Ok(())
}

pub(super) fn put_audio(server: &Server, args: &Value) -> Outcome<Value> {
    let ext = arg(args, "extension")?.to_ascii_lowercase();
    let data = match (args["base64"].as_str(), args["file"].as_str()) {
        (Some(data), None) if data.len() <= 1_400_000 => {
            let bytes = STANDARD.decode(data).map_err(string)?;
            if bytes.len() > 1024 * 1024 {
                return Err("Áudio base64 acima de 1 MiB.".into());
            }
            bytes
        }
        (None, Some(name))
            if safe_part(name) && name.to_ascii_lowercase().ends_with(&format!(".{ext}")) =>
        {
            let dir = server.exchange.as_ref().ok_or("Configure --exchange.")?;
            let path = dir.join(name).canonicalize().map_err(string)?;
            if path.parent() != Some(dir.as_path()) || !path.is_file() {
                return Err("Arquivo fora da pasta de troca.".into());
            }
            let mut bytes = Vec::new();
            const MAX: u64 = 24 * 1024 * 1024;
            File::open(path)
                .map_err(string)?
                .take(MAX + 1)
                .read_to_end(&mut bytes)
                .map_err(string)?;
            if bytes.len() as u64 > MAX {
                return Err("Áudio acima de 24 MiB.".into());
            }
            bytes
        }
        _ => return Err("Informe base64 até 1 MiB ou file na pasta de troca.".into()),
    };
    check_audio(&data, &ext)?;
    let _lock = server.mutation()?;
    let reference = server.workspace.put_media(&data, &ext).map_err(string)?;
    Ok(json!({"src":reference,"bytes":data.len()}))
}

pub(super) fn put_image(server: &Server, args: &Value) -> Outcome<Value> {
    let data = arg(args, "base64")?;
    if data.len() > 1_400_000 {
        return Err("A imagem ultrapassa o limite de 1 MiB.".into());
    }
    let bytes = STANDARD.decode(data).map_err(string)?;
    if bytes.len() > 1024 * 1024 {
        return Err("A imagem ultrapassa o limite de 1 MiB.".into());
    }
    let format = image::guess_format(&bytes).map_err(|_| "Formato de imagem não reconhecido.")?;
    let ext = match format {
        image::ImageFormat::Png => "png",
        image::ImageFormat::Jpeg => "jpg",
        image::ImageFormat::Gif => "gif",
        image::ImageFormat::WebP => "webp",
        image::ImageFormat::Bmp => "bmp",
        image::ImageFormat::Ico => "ico",
        _ => return Err("Use PNG, JPEG, GIF, WebP, BMP ou ICO.".into()),
    };
    let _lock = server.mutation()?;
    let reference = server.workspace.put_media(&bytes, ext).map_err(string)?;
    Ok(json!({"src":reference,"bytes":bytes.len()}))
}

pub(super) fn place_created<'a>(
    attrs: BTreeMap<String, String>,
    args: &Value,
    existing: impl Iterator<Item = &'a str>,
) -> Outcome<BTreeMap<String, String>> {
    let mut card = Card {
        attrs,
        body: String::new(),
        lines: None,
        changed: false,
        removed: false,
    };
    if let Some(reference) = args.get("below") {
        let id = text(reference, "below", 120)?;
        let neighbors: Vec<_> = existing
            .map(|attrs| Card {
                attrs: fields(attrs),
                body: String::new(),
                lines: None,
                changed: false,
                removed: false,
            })
            .collect();
        let reference = neighbors
            .iter()
            .find(|card| card.get("id") == id)
            .ok_or("Bloco de referência não encontrado neste Space.")?;
        layout::below(&mut card, reference, &neighbors, args)?;
    } else {
        if args.get("copyHeight").is_some() {
            return Err("Use copyHeight junto com below.".into());
        }
        layout::size_title(&mut card, args);
    }
    Ok(card.attrs)
}

pub(super) fn canvas_space(value: &str) -> Outcome<String> {
    if value.strip_prefix('.').is_some_and(sync_name) {
        Ok(value.into())
    } else {
        space_path(value)
    }
}

pub(super) fn run(server: &Server, args: &Value) -> Outcome<Value> {
    let space = canvas_space(arg(args, "space")?)?;
    let operations = args["operations"]
        .as_array()
        .filter(|a| (1..=60).contains(&a.len()))
        .ok_or("Informe de 1 a 60 operações.")?;
    let file = board_file(&space);
    let _lock = server.mutation()?;
    let before = server.read(&file)?;
    required_revision(args, &before)?;
    let source = normalize(&before);
    let layout = scan_board(&source);
    if !is_board(layout.frontmatter) {
        return Err("Arquivo de Space inválido.".into());
    }
    let mut edit = Edit {
        server,
        space: &space,
        keys: BTreeMap::new(),
        files: BTreeMap::new(),
        cards: layout
            .cards
            .into_iter()
            .map(|card| Card {
                attrs: fields(card.attrs),
                body: card.body.into(),
                lines: Some((card.first_line, card.last_line)),
                changed: false,
                removed: false,
            })
            .collect(),
    };
    let mut icon_update = None;
    let mut action_log = Vec::new();
    for (index, op) in operations.iter().enumerate() {
        let action = arg(op, "op")?;
        let result = match action {
            "space_icon" => {
                let value = op.get("icon").ok_or("Informe icon ou null para remover.")?;
                let (emoji, image) = edit.icon_values(value)?;
                if !image.is_empty() && !image.ends_with(".png") {
                    return Err("O ícone do Space precisa de uma imagem PNG.".into());
                }
                icon_update = Some((emoji, image));
                Ok(Vec::new())
            }
            "create" => edit.create(op).map(|n| vec![n]),
            "update" => edit.update(op).map(|n| vec![n]),
            "topic" => edit.topic(op).map(|n| vec![n]),
            "records" => edit.records(op).map(|n| vec![n]),
            "format" => edit.format(op),
            "arrange" => edit.arrange(op),
            "group" | "ungroup" => edit.group(op, action == "ungroup"),
            "sync" => edit.sync(op, layout.frontmatter).map(|n| vec![n]),
            "remove" => edit.remove(op),
            "lock" => edit.lock(op),
            "move" => edit.move_selection(op),
            _ => Err(format!("Operação desconhecida: {action}.")),
        }
        .map_err(|error| format!("Operação {} ({action}): {error}", index + 1))?;
        let affected = result
            .iter()
            .map(|&n| edit.cards[n].get("id"))
            .collect::<Vec<_>>();
        action_log.push(json!({"op":action,"ids":affected}));
    }
    if edit.files.len() > 80 || edit.files.values().any(|file| file.len() as u64 > MAX_TEXT) {
        return Err("O lote excede os limites de novos documentos.".into());
    }
    let mut updated = String::with_capacity(source.len());
    let mut lines = source.split_inclusive('\n');
    let mut line = 1;
    let mut count = 0;
    for card in &edit.cards {
        if !card.changed && !card.removed {
            continue;
        }
        count += 1;
        if let Some((start, end)) = card.lines {
            updated.extend(lines.by_ref().take(start.saturating_sub(line)));
            if !card.removed {
                updated.push_str(&card_source(&serialize_attrs(&card.attrs), &card.body));
            }
            for _ in start..=end {
                lines.next();
            }
            line = end + 1;
        }
    }
    updated.extend(lines);
    for card in &edit.cards {
        if card.lines.is_none() && !card.removed {
            updated.truncate(updated.trim_end_matches('\n').len());
            updated.push_str("\n\n");
            updated.push_str(&card_source(&serialize_attrs(&card.attrs), &card.body));
        }
    }
    // Apply metadata last so line numbers of the original cards stay valid.
    let icon_changed = icon_update.is_some();
    if let Some((emoji, image)) = icon_update {
        let mut meta = String::new();
        for line in layout.frontmatter.lines() {
            if !line
                .split_once(':')
                .is_some_and(|(key, _)| matches!(key.trim(), "iconEmoji" | "iconImage"))
            {
                meta.push_str(line);
                meta.push('\n');
            }
        }
        for (key, value) in [("iconEmoji", emoji), ("iconImage", image)] {
            if !value.is_empty() {
                meta.push_str(&format!("{key}: {}\n", json!(value)));
            }
        }
        updated.replace_range(4..4 + layout.frontmatter.len(), meta.trim_end_matches('\n'));
    }
    let persist = count > 0 || icon_changed;
    if updated.len() as u64 > MAX_BOARD {
        return Err("O Space ultrapassaria 8 MiB.".into());
    }
    let mut created = Vec::new();
    let commit = (|| {
        for (path, content) in &edit.files {
            if path.starts_with(".tela/media/")
                && server.workspace.stat(path).map_err(string)?.is_some()
            {
                continue;
            }
            server.write_new(path, content)?;
            created.push(path);
        }
        if persist {
            server
                .workspace
                .write_text(&file, &updated)
                .map_err(string)?;
        }
        Ok::<_, String>(())
    })();
    if let Err(error) = commit {
        for path in created.into_iter().rev() {
            if let Ok(file) = server.workspace.resolve(path) {
                let _ = fs::remove_file(&file);
                if path.starts_with(".sync_") {
                    if let Some(dir) = file.parent() {
                        let _ = fs::remove_dir(dir);
                    }
                }
            }
        }
        return Err(error);
    }
    Ok(
        json!({"space":edit.space,"revision":if persist { revision(&updated) } else { revision(&before) },
        "cardsChanged":count,"keys":edit.keys,"operations":action_log}),
    )
}

#[path = "mcp_canvas_layout.rs"]
mod layout;

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace() -> (tempfile::TempDir, Server) {
        let root = tempfile::tempdir().unwrap();
        fs::write(root.path().join("workspace.md"), "---\ntela: 1\n---\n").unwrap();
        fs::write(root.path().join("board.md"),
            "---\ntela: 1\nkind: board\nid: b_fixture\ntitle: Canvas\ncustom: preserved\n---\n\n# Canvas\n").unwrap();
        let server = Server::open(root.path(), true, None).unwrap();
        (root, server)
    }

    fn batch(server: &Server, operations: Value) -> Outcome<Value> {
        let md = server.read("board.md")?;
        run(
            server,
            &json!({"space":"","revision":revision(&md),"operations":operations}),
        )
    }

    #[test]
    fn page_icon_and_banner_use_native_fields_atomically() {
        let (_root, server) = workspace();
        let image = put_image(&server, &json!({"base64":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII="})).unwrap();
        let result = batch(&server, json!([
            {"op":"space_icon","icon":{"emoji":"🌙"}},
            {"op":"create","type":"banner","key":"b","props":{"src":image["src"],"bannerIcon":false,"crop":"0,0,1,0.5"}}
        ])).unwrap();
        let id = &result["keys"]["b"];
        let read = || {
            server
                .call("read_space", &json!({"space":"","summary":true}))
                .unwrap()
        };
        assert_eq!(read()["icon"]["emoji"], "🌙");
        let before = server.read("board.md").unwrap();
        assert_eq!(
            read_one(&server, "", id.as_str().unwrap())
                .unwrap()
                .1
                .get("bannerIcon"),
            "false"
        );
        assert!(batch(
            &server,
            json!([
                {"op":"space_icon","icon":null},{"op":"update","id":id,"props":{"bannerIcon":123}}
            ])
        )
        .is_err());
        assert_eq!(before, server.read("board.md").unwrap());
        assert!(batch(&server, json!([{"op":"space_icon"}])).is_err());
        assert!(batch(
            &server,
            json!([{"op":"space_icon","icon":{"image":"missing.png"}}])
        )
        .is_err());
        batch(
            &server,
            json!([
                {"op":"space_icon","icon":{"image":image["src"]}},
                {"op":"update","id":id,"props":{"bannerIcon":null}}
            ]),
        )
        .unwrap();
        assert_eq!(read()["icon"]["image"], image["src"]);
        let after = server.read("board.md").unwrap();
        assert!(after.contains("custom: preserved") && after.contains("crop="));
        assert!(!after.contains("bannerIcon") && !after.contains("iconEmoji"));
        let cleared = batch(&server, json!([{"op":"space_icon","icon":null}])).unwrap();
        assert_eq!(cleared["revision"], read()["revision"]);
        assert_ne!(cleared["revision"], revision(&after));
        assert!(read()["icon"].is_null());
    }

    #[test]
    fn shortcut_icon_round_trip_preserves_the_target_and_supports_removal() {
        let (root, server) = workspace();
        let target =
            "---\ntela: 1\nkind: board\nid: b_target\ntitle: Destination\niconEmoji: 🏠\n---\n";
        server
            .workspace
            .write_text("target/board.md", target)
            .unwrap();
        let created = batch(&server, json!([
            {"op":"create","type":"board","key":"shortcut","props":{"target":"target"},"markdown":"Alias","icon":{"emoji":"🧭"}}
        ])).unwrap();
        let id = created["keys"]["shortcut"].as_str().unwrap();
        let read = |server: &Server| shortcut_icon(&read_one(server, "", id).unwrap().1.attrs);
        assert_eq!(read(&server), json!({"emoji":"🧭"}));
        batch(&server, json!([{"op":"update","id":id,"x":50}])).unwrap();
        assert_eq!(read(&server), json!({"emoji":"🧭"}));
        assert!(batch(
            &server,
            json!([{"op":"update","id":id,"icon":{"image":"missing.png"}}])
        )
        .is_err());
        let image = put_image(&server, &json!({"base64":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII="})).unwrap();
        batch(
            &server,
            json!([{"op":"update","id":id,"icon":{"image":image["src"]}}]),
        )
        .unwrap();
        let reopened = Server::open(root.path(), true, None).unwrap();
        assert_eq!(read(&reopened), json!({"image":image["src"]}));
        let (_, card) = read_one(&reopened, "", id).unwrap();
        assert_eq!(card.body, "Alias");
        assert_eq!(card.get("target"), "target");
        assert_eq!(reopened.read("target/board.md").unwrap(), target);
        batch(&reopened, json!([{"op":"update","id":id,"icon":null}])).unwrap();
        assert_eq!(
            read(&Server::open(root.path(), true, None).unwrap()),
            Value::Null
        );
    }

    #[test]
    fn aligned_creation_copies_geometry_and_skips_occupied_space() {
        let (_root, server) = workspace();
        server
            .workspace
            .write_text(
                "target/board.md",
                "---\ntela: 1\nkind: board\ntitle: Destination\n---\n",
            )
            .unwrap();
        let output = batch(&server, json!([
            {"op":"create","type":"board","key":"first","props":{"target":"target"},"x":30,"y":40,"w":250,"h":100},
            {"op":"create","type":"note","key":"obstacle","x":38,"y":170,"w":112,"h":94},
            {"op":"create","type":"note","x":350,"y":270,"w":130,"h":180},
            {"op":"create","type":"board","key":"second","props":{"target":"target"},"below":"@first","copyHeight":true},
            {"op":"create","type":"title","key":"title","props":{"level":"h3"},"below":"@second","markdown":"A practical title that fits when split into two lines"},
            {"op":"create","type":"title","key":"explicit","props":{"level":"h3"},"x":400,"y":15,"w":166,"h":70,"markdown":"Keep the explicit rectangle"}
        ])).unwrap();
        let rect = |key: &str| {
            let (_, card) = read_one(&server, "", output["keys"][key].as_str().unwrap()).unwrap();
            ["x", "y", "w", "h"].map(|field| card.number(field))
        };
        assert_eq!(rect("obstacle"), [38., 170., 112., 94.]);
        assert_eq!(rect("second"), [30., 288., 250., 100.]);
        assert_eq!(rect("title"), [30., 412., 250., 112.]);
        assert_eq!(rect("explicit"), [400., 15., 166., 70.]);
        assert!(batch(
            &server,
            json!([{"op":"create","type":"note","below":"missing"}])
        )
        .is_err());
    }

    #[test]
    fn scheme_round_trip_links_native_blocks_topics_and_database() {
        let (_root, server) = workspace();
        let output = batch(&server, json!([
            {"op":"create","type":"note","key":"start","props":{"color":"teal","borderColor":"#3fb5aa"},"markdown":"[[Ideas]]","x":24,"y":48,"w":400,"h":180},
            {"op":"create","type":"code","key":"code","props":{"language":"rust"},"markdown":"fn main() {}","x":450,"y":72},
            {"op":"format","source":"@start","targets":["@code"],"mode":"both"},
            {"op":"create","type":"arrow","key":"edge","props":{"from":"@start","to":"@code","route":"curve","points":[[420,70]],"head":"arrow"}},
            {"op":"topic","title":"Checklist","key":"outline","markdown":"- Main\n  - Child","x":24,"y":264},
            {"op":"create","type":"database","key":"db","data":{"name":"Tracks","properties":[{"id":"done","name":"Done","type":"checkbox"}],
                "records":[{"id":"record1","name":"Prototype","values":{"done":false}}]}},
            {"op":"records","id":"@db","upsert":[{"id":"record1","values":{"done":true}}]},
            {"op":"create","type":"database-query","key":"query","data":{"name":"All tracks","source":"@db","view":{"layout":"board"}}},
            {"op":"create","type":"table","key":"matrix","data":{"columns":[{}],"rows":[{"cells":["value"]}]}}
        ])).unwrap();
        let keys = &output["keys"];
        let args = |key| json!({"space":"","id":keys[key]});
        let (_, code) = read_one(&server, "", keys["code"].as_str().unwrap()).unwrap();
        assert_eq!(code.get("language"), "rust");
        assert_eq!(code.get("w"), "400");
        let (_, edge) = read_one(&server, "", keys["edge"].as_str().unwrap()).unwrap();
        assert_eq!(edge.get("from"), keys["start"]);
        assert_eq!(edge.get("to"), keys["code"]);
        assert_eq!(
            read_data(&server, &args("query")).unwrap()["data"]["source"],
            keys["db"]
        );
        let record = &read_data(&server, &args("db")).unwrap()["data"]["records"][0];
        assert_eq!(record["values"]["done"], true);
        assert!(record["topicId"].as_str().is_some_and(topic_name));
        let doc = read_data(&server, &args("outline")).unwrap();
        assert!(doc["data"]["markdown"]
            .as_str()
            .unwrap()
            .contains("  - Child"));
        assert!(server
            .read("board.md")
            .unwrap()
            .contains("custom: preserved"));
    }

    #[test]
    fn insert_uses_the_column_and_rejects_locked_targets_without_partial_edits() {
        let (_root, server) = workspace();
        let result = batch(&server, json!([
            {"op":"create","type":"note","key":"first","x":0,"y":0,"w":120,"h":96},
            {"op":"create","type":"note","key":"other","x":144,"y":0,"w":120,"h":96},
            {"op":"create","type":"note","key":"inserted","x":0,"y":0,"w":120,"h":72,"placement":"insert"}
        ])).unwrap();
        let get = |key| {
            read_one(&server, "", result["keys"][key].as_str().unwrap())
                .unwrap()
                .1
        };
        assert_eq!(get("first").number("y"), 72.0);
        assert_eq!(get("other").number("y"), 0.0);
        batch(
            &server,
            json!([{"op":"update","id":result["keys"]["first"],"props":{"locked":true}}]),
        )
        .unwrap();
        let before = server.read("board.md").unwrap();
        let error = batch(
            &server,
            json!([
                {"op":"topic","title":"Discarded","x":1000},
                {"op":"create","type":"note","x":0,"y":72,"w":120,"h":72,"placement":"insert"}
            ]),
        )
        .unwrap_err();
        assert!(error.contains("travado"), "{error}");
        assert_eq!(server.read("board.md").unwrap(), before);
        assert!(server.workspace.stat("topics").unwrap().is_none());
    }

    #[test]
    fn sync_accepts_a_single_block() {
        let (_root, server) = workspace();
        let result = batch(
            &server,
            json!([
                {"op":"create","type":"text","key":"original","markdown":"Um bloco"},
                {"op":"sync","ids":["@original"],"key":"shared","title":"Shared"}
            ]),
        )
        .unwrap();
        let (_, group) = read_one(&server, "", result["keys"]["shared"].as_str().unwrap()).unwrap();
        let hidden = format!(".{}", group.get("syncId"));
        let (_, card) = read_one(
            &server,
            &hidden,
            result["keys"]["original"].as_str().unwrap(),
        )
        .unwrap();
        assert_eq!(card.body.trim(), "Um bloco");
    }

    #[test]
    fn format_can_cross_spaces_and_synced_group_remains_editable() {
        let (_root, server) = workspace();
        let result = batch(&server, json!([
            {"op":"create","type":"text","key":"style","props":{"color":"purple"},"x":24,"w":456,"h":96},
            {"op":"create","type":"text","key":"second","x":500},
            {"op":"sync","ids":["@style","@second"],"key":"shared","title":"Shared"}
        ])).unwrap();
        let (_, group) = read_one(&server, "", result["keys"]["shared"].as_str().unwrap()).unwrap();
        let hidden = format!(".{}", group.get("syncId"));
        let copied=batch(&server,json!([
            {"op":"create","type":"note","key":"copy"},
            {"op":"format","sourceSpace":hidden,"source":result["keys"]["style"],"targets":["@copy"],"mode":"both"}
        ])).unwrap();
        let (_, card) = read_one(&server, "", copied["keys"]["copy"].as_str().unwrap()).unwrap();
        assert_eq!(card.get("color"), "purple");
        assert_eq!(card.get("w"), "456");
        let md = server.read(&board_file(&hidden)).unwrap();
        let output = run(
            &server,
            &json!({"space":hidden,"revision":revision(&md),"operations":[
                {"op":"update","id":result["keys"]["style"],"markdown":"Shared edit"}
            ]}),
        )
        .unwrap();
        assert_eq!(output["cardsChanged"], 1);
    }
}
