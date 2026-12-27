use super::*;
impl Server {
    pub(super) fn find(&self, args: &Value, objects: bool) -> Outcome<Value> {
        let q = args["query"].as_str().unwrap_or("").trim();
        let filter = args["type"].as_str();
        if filter.is_some_and(|v| v.starts_with(':') || v.is_empty()) {
            return Err("Tipo inválido.".into());
        }
        let block = match args["block"].as_str() {
            Some("tag") => Some(crate::BlockFilter::Tag),
            Some("mention") => Some(crate::BlockFilter::Mention),
            Some("rating") => Some(crate::BlockFilter::Rating),
            None => None,
            _ => return Err("Use tag, mention ou rating.".into()),
        };
        if block.is_some() && filter.is_some() {
            return Err("Escolha block ou type.".into());
        }
        if q.len() > 200 || (q.is_empty() && block.is_none() && !objects) {
            return Err("Use um termo entre 1 e 200 bytes.".into());
        }
        let offset = args["offset"].as_u64().unwrap_or_default() as usize;
        let limit = args["limit"].as_u64().unwrap_or(15).clamp(1, 40) as usize;
        let opts = SearchOptions {
            page: args["space"]
                .as_str()
                .map(canvas::canvas_space)
                .transpose()?,
            descendants: args["descendants"] == true,
            contextual: args["context"] == true,
            block,
            ..Default::default()
        };
        let page = self
            .workspace
            .indexed_search(q, &opts, filter, offset, limit, true)
            .map_err(string)?;
        let mut hits: Vec<_> = page
            .hits
            .into_iter()
            .map(|entry| {
                let h = entry.hit;
                let mut v = json!({"text":h.text});
                if h.card_id.is_none() || (!objects && args["compact"] != true) {
                    v["path"] = json!(h.path);
                    v["line"] = json!(h.line)
                }
                if let Some(space) = h
                    .path
                    .strip_suffix("/board.md")
                    .or_else(|| (h.path == "board.md").then_some(""))
                {
                    v["space"] = json!(space)
                }
                if let Some(id) = h.card_id {
                    v["id"] = json!(id);
                    v["type"] = json!(entry.kind)
                }
                if opts.contextual && !h.context.is_empty() {
                    v["context"] = json!(h.context)
                }
                v
            })
            .collect();
        for hit in &mut hits {
            let Some(topic) = hit["path"]
                .as_str()
                .and_then(|p| p.strip_prefix("topics/"))
                .and_then(|p| p.strip_suffix(".md"))
                .filter(|p| topic_name(p))
            else {
                continue;
            };
            let owners = self
                .workspace
                .indexed_search(
                    topic,
                    &SearchOptions::default(),
                    Some(":owners"),
                    0,
                    8,
                    true,
                )
                .map_err(string)?;
            hit["owners"]=json!(owners.hits.iter().map(|o|json!({"space":o.hit.path.strip_suffix("/board.md").unwrap_or(""),"id":o.hit.card_id})).collect::<Vec<_>>());
            if owners.more || owners.skipped > 0 {
                hit["partialOwners"] = json!(true)
            }
        }
        let mut v = json!({"hits":hits});
        if page.more {
            v["nextOffset"] = json!(offset + limit)
        }
        if page.skipped > 0 {
            v["skippedFiles"] = json!(page.skipped)
        }
        Ok(v)
    }
}
