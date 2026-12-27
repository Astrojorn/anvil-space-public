use super::*;
use ab_glyph::{Font, FontRef, ScaleFont};
use image::{DynamicImage, ImageReader, Rgb, RgbImage};
use std::{collections::VecDeque, io::Cursor};

type Board<'a> = tela_format::BoardSource<'a>;
pub(super) struct Snapshot {
    space: String,
    rev: String,
    entries: BTreeMap<String, [u8; 32]>,
    header: String,
}
pub(super) type History = std::sync::Mutex<VecDeque<Snapshot>>;
impl Server {
    pub(super) fn track(
        &self,
        space: &str,
        rev: &str,
        b: &Board<'_>,
        args: &Value,
    ) -> Outcome<Value> {
        use sha2::{Digest, Sha256};
        let mut history = self.history.lock().map_err(|_| "Histórico indisponível.")?;
        let mut entries = BTreeMap::new();
        for (i, c) in b.cards.iter().enumerate() {
            if let Some(id) = fields(c.attrs).remove("id") {
                entries.insert(
                    id,
                    Sha256::new()
                        .chain_update(i.to_le_bytes())
                        .chain_update(c.attrs)
                        .chain_update([0])
                        .chain_update(c.body)
                        .finalize()
                        .into(),
                );
            }
        }
        let header = revision(b.frontmatter);
        let mut result = json!({"space":space,"revision":rev});
        if let Some(from) = args["revision"].as_str() {
            if let Some(old) = history.iter().find(|s| s.space == space && s.rev == from) {
                let mut delta = Vec::new();
                for (id, hash) in &entries {
                    match old.entries.get(id) {
                        Some(value) if value == hash => (),
                        Some(_) => delta.push(json!({"id":id,"change":"updated"})),
                        None => delta.push(json!({"id":id,"change":"added"})),
                    }
                }
                for id in old.entries.keys().filter(|k| !entries.contains_key(*k)) {
                    delta.push(json!({"id":id,"change":"removed"}))
                }
                let (_, items, next) = page(&delta, args);
                result["changes"] = json!(items);
                result["headerChanged"] = json!(header != old.header);
                result["nextOffset"] = json!(next);
            } else {
                result["resyncRequired"] = json!(true)
            }
        }
        if !history.iter().any(|s| s.space == space && s.rev == rev) {
            history.push_back(Snapshot {
                space: space.into(),
                rev: rev.into(),
                entries,
                header,
            });
            while history.len() > 8
                || history.len() > 1
                    && history.iter().map(|s| s.entries.len()).sum::<usize>() > 50000
            {
                history.pop_front();
            }
        }
        Ok(result)
    }
    pub(super) fn inspect_board(&self, name: &str, args: &Value) -> Outcome<Value> {
        let space = canvas::canvas_space(arg(args, "space")?)?;
        let md = self.read(&board_file(&space))?;
        let rev = revision(&md);
        let source = normalize(&md);
        let b = scan_board(&source);
        if name == "read_changes" {
            return self.track(&space, &rev, &b, args);
        }
        let mut result = json!({"space":space,"revision":rev});
        let edge = args["maxEdge"].as_u64().unwrap_or(960).clamp(128, 1600) as u32;
        let mut rows = Vec::new();
        for c in &b.cards {
            let attrs = fields(c.attrs);
            let Some(id) = attrs.get("id") else { continue };
            if name == "read_image" {
                if id != arg(args, "id")? {
                    continue;
                }
                let key = args["field"].as_str().unwrap_or("src");
                if !matches!(key, "src" | "iconImage" | "quoteImage") {
                    return Err("Use src, iconImage ou quoteImage.".into());
                }
                let path = attrs
                    .get(key)
                    .and_then(|r| crate::media::media_path(r))
                    .ok_or("Imagem de mídia indisponível.")?;
                let data = self.workspace.read_bytes(&path).map_err(string)?;
                let reader = || {
                    ImageReader::new(Cursor::new(&data))
                        .with_guessed_format()
                        .map_err(string)
                };
                let (w, h) = reader()?.into_dimensions().map_err(string)?;
                if u64::from(w) * u64::from(h) > 20_000_000 || w.max(h) > 16384 {
                    return Err("Imagem acima do limite.".into());
                }
                let mut decoder = reader()?;
                let mut limits = image::Limits::default();
                limits.max_alloc = Some(128 * 1024 * 1024);
                decoder.limits(limits);
                let img = decoder.decode().map_err(string)?;
                result["originalSize"] = json!([w, h]);
                result["id"] = json!(id);
                return encode(
                    result,
                    if w.max(h) > edge {
                        img.thumbnail(edge, edge)
                    } else {
                        img
                    },
                );
            }
            let rect = ["x", "y", "w", "h"].map(|k| {
                attrs
                    .get(k)
                    .and_then(|s| s.parse::<f64>().ok())
                    .filter(|x| x.is_finite())
                    .unwrap_or(if matches!(k, "w" | "h") { 100.0 } else { 0.0 })
                    .clamp(-1e7, 1e7)
            });
            let text = crate::search_index::clean(c.body)
                .split_whitespace()
                .take(16)
                .collect::<Vec<_>>()
                .join(" ");
            rows.push((attrs, rect, text.chars().take(96).collect::<String>()));
        }
        if name == "read_image" {
            return Err("Bloco indisponível.".into());
        }
        if name == "read_connections" {
            let id = arg(args, "id")?;
            let a = &rows
                .iter()
                .find(|(a, _, _)| a["id"] == id)
                .ok_or("Bloco indisponível.")?
                .0;
            let graph =
                crate::block_search::Index::new(&source, crate::is_synced_directory(&space), false);
            let neighbors = graph.neighbors(id);
            let mut links = Vec::new();
            let mut endpoints = std::collections::HashSet::new();
            for (b, _, _) in &rows {
                if b.get("type").is_some_and(|v| v == "arrow")
                    && (b["id"] == id
                        || ["from", "to"]
                            .iter()
                            .any(|&k| b.get(k).is_some_and(|v| v == id)))
                {
                    for key in ["from", "to", "id"] {
                        if let Some(v) = b.get(key) {
                            endpoints.insert(v.as_str());
                        }
                    }
                }
            }
            for (b, _, label) in &rows {
                let other = b["id"].as_str();
                if other == id {
                    continue;
                }
                let mut via = Vec::new();
                if neighbors.contains(&other) {
                    via.push("context")
                }
                if endpoints.contains(other) {
                    via.push("arrow")
                }
                for k in ["groupId", "topicId", "syncId", "target"] {
                    if a.get(k)
                        .is_some_and(|v| !v.is_empty() && Some(v) == b.get(k))
                    {
                        via.push(k)
                    }
                }
                if !via.is_empty() {
                    links.push(json!({"id":other,"type":b.get("type"),"via":via,"label":label,"from":b.get("from"),"to":b.get("to")}))
                }
            }
            let (_, items, next) = page(&links, args);
            result["links"] = json!(items);
            result["nextOffset"] = json!(next);
            for k in [
                "groupId",
                "contactId",
                "target",
                "syncId",
                "topicId",
                "from",
                "to",
            ] {
                if let Some(v) = a.get(k) {
                    result[k] = json!(v)
                }
            }
            return Ok(result);
        }
        let region = if ["x", "y", "w", "h"].iter().any(|&k| args.get(k).is_some()) {
            let [Some(x), Some(y), Some(w), Some(h)] =
                ["x", "y", "w", "h"].map(|k| args[k].as_f64())
            else {
                return Err("Informe x, y, w e h.".into());
            };
            if w <= 0.0 || h <= 0.0 {
                return Err("Dimensões inválidas.".into());
            }
            [x, y, w, h]
        } else {
            let mut bounds = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
            for (_, [x, y, w, h], _) in &rows {
                bounds = [
                    bounds[0].min(*x),
                    bounds[1].min(*y),
                    bounds[2].max(x + w),
                    bounds[3].max(y + h),
                ]
            }
            if rows.is_empty() {
                [0., 0., 640., 480.]
            } else {
                [
                    bounds[0] - 8.,
                    bounds[1] - 8.,
                    bounds[2] - bounds[0] + 16.,
                    bounds[3] - bounds[1] + 16.,
                ]
            }
        };
        let [x, y, w, h] = region;
        rows.retain(|(a, [u, v, r, s], _)| {
            *u < x + w
                && *v < y + h
                && u + r > x
                && v + s > y
                && ["type", "color"].iter().all(|&k| {
                    args[k]
                        .as_str()
                        .is_none_or(|v| a.get(k).is_some_and(|p| p == v))
                })
        });
        result["region"] = json!(region);
        result["count"] = json!(rows.len());
        if name == "read_region" {
            let (_, items, next) = page(&rows, args);
            result["cards"] = json!(items
                .iter()
                .map(|(a, r, t)| json!({"id":a["id"],"type":a.get("type"),"rect":r,"preview":t}))
                .collect::<Vec<_>>());
            result["nextOffset"] = json!(next);
            return Ok(result);
        }
        let scale = (edge as f64) / w.max(h);
        let mut map = RgbImage::from_pixel(
            (w * scale).ceil().max(1.) as u32,
            (h * scale).ceil().max(1.) as u32,
            Rgb([24, 26, 31]),
        );
        let font = FontRef::try_from_slice(include_bytes!(
            "../../../ui/data/fonts/BricolageGrotesque-ExtraBold.ttf"
        ))
        .map_err(string)?;
        let mut budget = 24_000_000;
        let mut drawn = 0;
        for (attrs, [u, v, r, s], label) in rows.iter().take(2000) {
            let [left, top, right, bottom] =
                [u - x, v - y, u + r - x, v + s - y].map(|n| (n * scale).round() as u32);
            let right = right.min(map.width());
            let bottom = bottom.min(map.height());
            let area = right.saturating_sub(left) * bottom.saturating_sub(top);
            if area > budget {
                break;
            }
            budget -= area;
            drawn += 1;
            let kind = attrs.get("type").map_or("?", String::as_str);
            let color = match kind {
                "board" => [46, 94, 85],
                "image" | "banner" => [88, 69, 112],
                "tag" | "rating" => [128, 88, 42],
                _ => [51, 61, 78],
            };
            for j in top..bottom {
                for i in left..right {
                    map.put_pixel(
                        i,
                        j,
                        Rgb(
                            if i == left || j == top || i + 1 == right || j + 1 == bottom {
                                [148, 163, 184]
                            } else {
                                color
                            },
                        ),
                    )
                }
            }
            if right > left.saturating_add(15) && bottom > top.saturating_add(17) {
                draw_label(
                    &mut map,
                    &font,
                    left + 4,
                    top + 14,
                    right,
                    &format!("{kind} {label}"),
                )
            }
        }
        result["schematic"] = json!(true);
        result["drawn"] = json!(drawn);
        encode(result, DynamicImage::ImageRgb8(map))
    }
}
fn draw_label(map: &mut RgbImage, font: &FontRef<'_>, x: u32, y: u32, right: u32, text: &str) {
    let scaled = font.as_scaled(15.0);
    let mut cursor = x as f32;
    for ch in text.chars() {
        let mut glyph = scaled.scaled_glyph(ch);
        cursor += scaled.h_advance(glyph.id);
        if cursor >= right as f32 {
            break;
        }
        glyph.position = ab_glyph::point(cursor - scaled.h_advance(glyph.id), y as f32);
        if let Some(outline) = font.outline_glyph(glyph) {
            let bounds = outline.px_bounds();
            outline.draw(|i, j, c| {
                let u = (bounds.min.x + i as f32) as u32;
                let v = (bounds.min.y + j as f32) as u32;
                if c > 0.38 && u < right && v < map.height() {
                    map.put_pixel(u, v, Rgb([245, 246, 250]))
                }
            });
        }
    }
}
fn encode(mut result: Value, img: DynamicImage) -> Outcome<Value> {
    let mut buf = Cursor::new(Vec::new());
    img.write_to(&mut buf, image::ImageFormat::Png)
        .map_err(string)?;
    if buf.get_ref().len() > 5 * 1024 * 1024 {
        return Err("Reduza maxEdge.".into());
    }
    result["size"] = json!([img.width(), img.height()]);
    result["image"] =
        json!({"type":"image","mimeType":"image/png","data":STANDARD.encode(buf.get_ref())});
    Ok(result)
}
