//! Prévia pública de uma página, obtida em segundo plano pelo aplicativo.

use std::cell::RefCell;
use std::io::{Cursor, Read};
use std::net::IpAddr;
use std::time::{Duration, Instant};

use base64::{engine::general_purpose::STANDARD, Engine};
use encoding_rs::{Encoding, UTF_8};
use html5ever::tokenizer::states::RawKind;
use html5ever::tokenizer::{
    BufferQueue, TagToken, Token, TokenSink, TokenSinkResult, Tokenizer, TokenizerOpts,
};
use html5ever::tokenizer::{CharacterTokens, EndTag, StartTag};
use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, ImageDecoder, ImageReader, Limits};
use serde::Serialize;
use serde_json::Value;
use ureq::config::Config;
use ureq::http::{header, Uri};
use ureq::unversioned::resolver::{DefaultResolver, ResolvedSocketAddrs, Resolver};
use ureq::unversioned::transport::{DefaultConnector, NextTimeout};
use ureq::Agent;
use url::Url;

const HTML_LIMIT: u64 = 1536 * 1024;
const IMAGE_LIMIT: u64 = 6 * 1024 * 1024;
const ICON_LIMIT: u64 = 1024 * 1024;

#[derive(Debug, Serialize)]
pub struct BookmarkPreview {
    title: String,
    description: String,
    site: String,
    limited: bool,
    image: Option<String>,
    icon: Option<String>,
    #[serde(rename = "imageUnavailable")]
    image_unavailable: bool,
}

fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => !matches!(
            ip.octets(),
            [0 | 10 | 127 | 224..=255, ..]
                | [100, 64..=127, ..]
                | [169, 254, ..]
                | [172, 16..=31, ..]
                | [192, 0, 0 | 2, _]
                | [192, 88, 99, _]
                | [192, 168, ..]
                | [198, 18 | 19, ..]
                | [198, 51, 100, _]
                | [203, 0, 113, _]
        ),
        IpAddr::V6(ip) => {
            if let Some(mapped) = ip.to_ipv4_mapped() {
                return public_ip(mapped.into());
            }
            let [first, second, ..] = ip.segments();
            (0x2000..=0x3fff).contains(&first)
                && !matches!(
                    (first, second),
                    (0x2001, 0..=0x1ff | 0xdb8) | (0x2002 | 0x3fff, _)
                )
        }
    }
}

#[derive(Debug)]
struct PublicResolver;

impl Resolver for PublicResolver {
    fn resolve(
        &self,
        uri: &Uri,
        config: &Config,
        timeout: NextTimeout,
    ) -> Result<ResolvedSocketAddrs, ureq::Error> {
        let resolved = DefaultResolver::default().resolve(uri, config, timeout)?;
        let mut addresses = self.empty();
        // Filtra os endereços entregues ao conector, sem uma segunda resolução DNS.
        for addr in resolved.iter().filter(|addr| public_ip(addr.ip())) {
            addresses.push(*addr);
        }
        if addresses.is_empty() {
            return Err(ureq::Error::HostNotFound);
        }
        Ok(addresses)
    }
}

fn validate_url(url: &Url) -> Result<(), String> {
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.host().is_none()
        || url.as_str().len() > 8192
    {
        return Err("Informe um endereço público HTTP ou HTTPS sem credenciais.".into());
    }
    match url.host() {
        Some(url::Host::Ipv4(ip)) if !public_ip(ip.into()) => Err("O endereço é privado.".into()),
        Some(url::Host::Ipv6(ip)) if !public_ip(ip.into()) => Err("O endereço é privado.".into()),
        _ => Ok(()),
    }
}

fn request(
    agent: &Agent,
    mut url: Url,
    accept: &str,
    deadline: Instant,
) -> Result<(Url, ureq::http::Response<ureq::Body>), String> {
    for _ in 0..=5 {
        validate_url(&url)?;
        url.set_fragment(None);
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err("O site demorou demais para enviar a prévia.".into());
        }
        let response = agent
            .get(url.as_str())
            .header(header::ACCEPT, accept)
            .config()
            .timeout_global(Some(remaining.min(Duration::from_secs(7))))
            .build()
            .call()
            .map_err(|error| match error {
                ureq::Error::HostNotFound => "O endereço público não foi encontrado.".to_owned(),
                _ => "Não foi possível acessar o site. Confira a conexão e tente novamente."
                    .to_owned(),
            })?;
        let status = response.status();
        if !matches!(status.as_u16(), 301 | 302 | 303 | 307 | 308) {
            return Ok((url, response));
        }
        url = response
            .headers()
            .get(header::LOCATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|link| url.join(link).ok())
            .ok_or("O site retornou um redirecionamento inválido.")?;
    }
    Err("O site redirecionou vezes demais.".into())
}

#[derive(Default)]
struct Metadata {
    title: String,
    in_title: bool,
    in_head: bool,
    base: Option<String>,
    charset: Option<String>,
    icons: Vec<(bool, String)>,
    extra_images: Vec<String>,
    oembed: Option<String>,
    linked_data: Option<String>,
    values: std::collections::HashMap<&'static str, String>,
}

impl Metadata {
    fn first(&self, keys: &[&'static str]) -> Option<&str> {
        keys.iter()
            .find_map(|key| self.values.get(key))
            .map(String::as_str)
    }
}

fn excerpt(text: &str, limit: usize) -> String {
    text.split_whitespace()
        .flat_map(|word| std::iter::once(' ').chain(word.chars()))
        .skip(1)
        .take(limit)
        .collect()
}

#[derive(Default)]
struct Head(RefCell<Metadata>, bool);

impl TokenSink for Head {
    type Handle = ();

    fn process_token(&self, token: Token, _: u64) -> TokenSinkResult<()> {
        let mut head = self.0.borrow_mut();
        if !head.in_head {
            return TokenSinkResult::Continue;
        }
        match token {
            TagToken(tag) => {
                let attr = |name: &str| {
                    tag.attrs
                        .iter()
                        .find(|attr| &*attr.name.local == name)
                        .map(|attr| attr.value.as_ref())
                };
                match (tag.kind, &*tag.name) {
                    (StartTag, "title") => {
                        head.in_title = head.title.is_empty();
                        return TokenSinkResult::RawData(RawKind::Rcdata);
                    }
                    (StartTag, "script") => {
                        if attr("type")
                            .is_some_and(|ty| ty.trim().eq_ignore_ascii_case("application/ld+json"))
                        {
                            head.linked_data = Some(String::new());
                        }
                        return TokenSinkResult::RawData(RawKind::ScriptData);
                    }
                    (EndTag, "script") => {
                        if let Some(data) = head.linked_data.take() {
                            read_linked_data(&mut head, &data);
                        }
                    }
                    (StartTag, "style" | "noscript") => {
                        return TokenSinkResult::RawData(RawKind::Rawtext)
                    }
                    (EndTag, "title") => head.in_title = false,
                    (EndTag, "head") | (StartTag, "body") if !self.1 => head.in_head = false,
                    (StartTag, "base") if head.base.is_none() => {
                        head.base = attr("href").map(str::to_owned)
                    }
                    (StartTag, "meta") => {
                        if head.charset.is_none() {
                            head.charset = attr("charset").map(str::to_owned);
                        }
                        let key = attr("property")
                            .or_else(|| attr("name"))
                            .or_else(|| attr("itemprop"))
                            .unwrap_or_default();
                        let key = match key.to_ascii_lowercase().as_str() {
                            "og:title" => "og:title",
                            "og:site_name" => "og:site_name",
                            "twitter:title" => "twitter:title",
                            "description" => "description",
                            "og:description" => "og:description",
                            "twitter:description" => "twitter:description",
                            "og:image" | "og:image:url" => "og:image",
                            "og:image:secure_url" => "og:image:secure_url",
                            "twitter:image" | "twitter:image:src" => "twitter:image",
                            "image" | "thumbnailurl" => "schema:image",
                            _ => return TokenSinkResult::Continue,
                        };
                        if let Some(value) = attr("content")
                            .map(str::trim)
                            .filter(|value| !value.is_empty())
                        {
                            if matches!(
                                key,
                                "og:image"
                                    | "og:image:secure_url"
                                    | "twitter:image"
                                    | "schema:image"
                            ) && head.values.contains_key(key)
                                && head.extra_images.len() < 8
                            {
                                head.extra_images.push(value.to_owned());
                            }
                            head.values.entry(key).or_insert_with(|| value.to_owned());
                        }
                    }
                    (StartTag, "link") => {
                        let rel = attr("rel").unwrap_or_default();
                        let has = |key| {
                            rel.split_ascii_whitespace()
                                .any(|token| token.eq_ignore_ascii_case(key))
                        };
                        let icon = has("icon");
                        let touch = has("apple-touch-icon") || has("apple-touch-icon-precomposed");
                        if let Some(value) = attr("href")
                            .map(str::trim)
                            .filter(|value| !value.is_empty())
                        {
                            if (icon || touch) && head.icons.len() < 12 {
                                head.icons.push((!icon, value.to_owned()));
                            } else if has("alternate")
                                && head.oembed.is_none()
                                && attr("type").is_some_and(|ty| {
                                    ty.eq_ignore_ascii_case("application/json+oembed")
                                })
                            {
                                head.oembed = Some(value.to_owned());
                            } else if has("image_src") {
                                head.values
                                    .entry("image_src")
                                    .or_insert_with(|| value.to_owned());
                            }
                        }
                    }
                    _ => {}
                }
            }
            CharacterTokens(text) if head.in_title => head.title.push_str(&text),
            CharacterTokens(text) if head.linked_data.is_some() => {
                let script = head.linked_data.as_mut().expect("already present");
                if script.len() + text.len() <= 128 * 1024 {
                    script.push_str(&text);
                } else {
                    head.linked_data = None;
                }
            }
            _ => {}
        }
        TokenSinkResult::Continue
    }
}

fn parse_head(html: &str) -> Metadata {
    parse_metadata_tags(html, false)
}

fn parse_metadata_tags(html: &str, allow_late_metadata: bool) -> Metadata {
    let head = Head(
        RefCell::new(Metadata {
            in_head: true,
            ..Metadata::default()
        }),
        allow_late_metadata,
    );
    let tokenizer = Tokenizer::new(head, TokenizerOpts::default());
    let input = BufferQueue::default();
    input.push_back(html.into());
    let _ = tokenizer.feed(&input);
    tokenizer.end();
    tokenizer.sink.0.into_inner()
}

#[derive(Default)]
struct Content {
    depth: usize,
    capture: bool,
    title: String,
    images: Vec<String>,
}

struct ContentSink {
    state: RefCell<Content>,
    heading: &'static str,
    section: &'static [&'static str],
}

impl TokenSink for ContentSink {
    type Handle = ();

    fn process_token(&self, token: Token, _: u64) -> TokenSinkResult<()> {
        let mut state = self.state.borrow_mut();
        match token {
            TagToken(tag) => {
                let name = tag.name.as_ref();
                let attr = |name: &str| {
                    tag.attrs
                        .iter()
                        .find(|attr| attr.name.local.as_ref() == name)
                        .map(|attr| attr.value.as_ref())
                };
                match tag.kind {
                    StartTag if matches!(name, "script" | "style" | "noscript" | "iframe") => {
                        return TokenSinkResult::RawData(if name == "script" {
                            RawKind::ScriptData
                        } else {
                            RawKind::Rawtext
                        });
                    }
                    StartTag if self.section.contains(&name) => state.depth += 1,
                    EndTag if self.section.contains(&name) => {
                        state.depth = state.depth.saturating_sub(1)
                    }
                    StartTag
                        if name == self.heading
                            && state.title.trim().is_empty()
                            && (self.heading != "p" || state.depth > 0) =>
                    {
                        state.capture = true
                    }
                    EndTag if name == self.heading => state.capture = false,
                    StartTag if name == "br" && state.capture => state.title.push(' '),
                    StartTag if name == "img" && state.depth > 0 && state.images.len() < 6 => {
                        let too_small = ["width", "height"].iter().any(|dim| {
                            attr(dim)
                                .and_then(|value| value.parse::<u32>().ok())
                                .is_some_and(|size| size < 100)
                        });
                        if !too_small {
                            if let Some(src) = ["data-src", "src"]
                                .into_iter()
                                .filter_map(attr)
                                .map(str::trim)
                                .find(|src| !src.is_empty() && !src.starts_with("data:"))
                            {
                                state.images.push(src.to_owned());
                            }
                        }
                    }
                    _ => {}
                }
            }
            CharacterTokens(text) if state.capture && state.title.len() < 4096 => {
                state.title.push_str(&text)
            }
            _ => {}
        }
        TokenSinkResult::Continue
    }
}

fn parse_content(html: &str, heading: &'static str, section: &'static [&'static str]) -> Content {
    let tokenizer = Tokenizer::new(
        ContentSink {
            state: RefCell::default(),
            heading,
            section,
        },
        TokenizerOpts::default(),
    );
    let input = BufferQueue::default();
    input.push_back(html.into());
    let _ = tokenizer.feed(&input);
    tokenizer.end();
    tokenizer.sink.state.into_inner()
}

const IMAGE_FIELDS: [&str; 5] = [
    "og:image:secure_url",
    "og:image",
    "twitter:image",
    "schema:image",
    "image_src",
];

#[cfg(test)]
fn read_metadata(bytes: &[u8], content_type: &str) -> Metadata {
    read_page_metadata(bytes, content_type, false)
}

fn read_page_metadata(bytes: &[u8], content_type: &str, channel: bool) -> Metadata {
    let header_encoding = content_type.split(';').skip(1).find_map(|part| {
        let (key, value) = part.split_once('=')?;
        if !key.trim().eq_ignore_ascii_case("charset") {
            return None;
        }
        Encoding::for_label(value.trim().trim_matches(['"', '\'']).as_bytes())
    });
    let encoding = header_encoding.unwrap_or(UTF_8);
    let (mut html, actual, had_errors) = encoding.decode(bytes);
    // YouTube sometimes streams the channel's social metadata after <body>.
    let mut head = parse_metadata_tags(&html, channel);
    if header_encoding.is_none() && had_errors {
        let declared = head
            .charset
            .as_ref()
            .and_then(|name| Encoding::for_label(name.as_bytes()));
        if let Some(encoding) = declared.filter(|encoding| *encoding != actual) {
            html = encoding.decode(bytes).0;
            head = parse_metadata_tags(&html, channel);
        }
    }
    if channel {
        read_channel_metadata(&mut head, &html);
    } else if head.extra_images.is_empty() || head.title.is_empty() {
        let content = parse_content(&html, "h1", &["article", "main"]);
        if !content.title.trim().is_empty() {
            head.values.insert("html:heading", content.title);
        }
        head.extra_images.extend(content.images);
    }
    head
}

fn youtube_channel_id(value: &str) -> bool {
    value.len() == 24
        && value.starts_with("UC")
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

fn youtube_host(url: &Url) -> bool {
    matches!(
        url.host_str(),
        Some("youtube.com" | "www.youtube.com" | "m.youtube.com" | "music.youtube.com")
    )
}

fn read_channel_metadata(head: &mut Metadata, html: &str) {
    if let Some((_, initial)) = html
        .split_once("var ytInitialData =")
        .or_else(|| html.split_once(r#"window["ytInitialData"] ="#))
    {
        if let Some((_, raw)) = initial.split_once(r#""key":"browse_id","value":"#) {
            if let Some(Ok(id)) = serde_json::Deserializer::from_str(raw)
                .into_iter::<String>()
                .next()
                .filter(|id| id.as_ref().is_ok_and(|id| youtube_channel_id(id)))
            {
                head.values.insert("channel:id", id);
            }
        }
    }
    let Some((_, raw)) = html.split_once(r#""channelMetadataRenderer":"#) else {
        return;
    };
    let Some(Ok(channel)) = serde_json::Deserializer::from_str(raw)
        .into_iter::<Value>()
        .next()
    else {
        return;
    };
    for (source, field) in [
        ("title", "channel:title"),
        ("description", "channel:description"),
    ] {
        if let Some(value) = channel.get(source).and_then(metadata_text) {
            head.values.insert(field, value.to_owned());
        }
    }
    let thumbnails = channel
        .pointer("/avatar/thumbnails")
        .and_then(Value::as_array);
    if let Some(avatar) = thumbnails
        .into_iter()
        .flatten()
        .take(12)
        .filter_map(|thumb| {
            let url = metadata_text(thumb.get("url")?)?;
            Some((thumb.get("width").and_then(Value::as_u64).unwrap_or(0), url))
        })
        .max_by_key(|(width, _)| *width)
        .map(|(_, url)| url)
    {
        head.values.insert("channel:avatar", avatar.to_owned());
    }
}

fn media_type(response: &ureq::http::Response<ureq::Body>) -> &str {
    response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
}

fn decode_image(bytes: &[u8]) -> Option<DynamicImage> {
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);
    let decoder = reader.into_decoder().ok()?;
    let (width, height) = decoder.dimensions();
    if u64::from(width) * u64::from(height) > 16 * 1024 * 1024 {
        return None;
    }
    DynamicImage::from_decoder(decoder).ok()
}

fn thumbnail(bytes: &[u8]) -> Option<String> {
    let image = decode_image(bytes)?.thumbnail(640, 420).to_rgb8();
    let mut jpeg = Vec::new();
    JpegEncoder::new_with_quality(&mut jpeg, 80)
        .encode_image(&image)
        .ok()?;
    Some(format!("data:image/jpeg;base64,{}", STANDARD.encode(jpeg)))
}

fn site_icon(
    agent: &Agent,
    page: &Url,
    base: &Url,
    head: &Metadata,
    deadline: Instant,
) -> Option<String> {
    let deadline = deadline.min(Instant::now() + Duration::from_secs(5));
    let mut links = head.icons.iter().collect::<Vec<_>>();
    links.sort_by_key(|(touch, _)| *touch);
    let mut urls = Vec::new();
    for (_, href) in links {
        if let Ok(url) = base.join(href) {
            if !urls.contains(&url) {
                urls.push(url);
            }
        }
    }
    if let Ok(url) = page.join("/favicon.ico") {
        if !urls.contains(&url) {
            urls.push(url);
        }
    }
    for url in urls {
        if url.scheme() == "data" {
            if let Some(icon) = inline_icon(url.as_str()) {
                return Some(icon);
            }
            continue;
        }
        let svg_path = url.path().to_ascii_lowercase().ends_with(".svg");
        let Ok((_, mut response)) = request(agent, url, "image/*", deadline) else {
            continue;
        };
        if !response.status().is_success() {
            continue;
        }
        let is_svg = svg_path
            || media_type(&response)
                .split(';')
                .next()
                .is_some_and(|kind| kind.trim().eq_ignore_ascii_case("image/svg+xml"));
        let Ok(bytes) = response
            .body_mut()
            .with_config()
            .limit(ICON_LIMIT)
            .read_to_vec()
        else {
            continue;
        };
        if let Some(icon) = icon_data(&bytes, is_svg) {
            return Some(icon);
        }
    }
    None
}

fn inline_icon(url: &str) -> Option<String> {
    let (mime, data) = url.strip_prefix("data:")?.split_once(',')?;
    let content_type = mime.split(';').next()?;
    if !content_type.starts_with("image/") || data.len() as u64 > ICON_LIMIT * 3 {
        return None;
    }
    let bytes = if mime.ends_with(";base64") {
        STANDARD.decode(data).ok()?
    } else {
        let mut output = Vec::new();
        let mut input = data.bytes();
        while let Some(byte) = input.next() {
            if byte == b'%' {
                let high = char::from(input.next()?).to_digit(16)?;
                let low = char::from(input.next()?).to_digit(16)?;
                output.push((high * 16 + low) as u8);
            } else {
                output.push(byte);
            }
        }
        output
    };
    icon_data(&bytes, content_type == "image/svg+xml")
}

fn icon_data(bytes: &[u8], is_svg: bool) -> Option<String> {
    if bytes.len() as u64 > ICON_LIMIT {
        return None;
    }
    if is_svg
        && std::str::from_utf8(bytes).ok().is_some_and(|text| {
            text.trim_start_matches('\u{feff}')
                .trim_start()
                .starts_with('<')
                && text.contains("<svg")
        })
    {
        return Some(format!(
            "data:image/svg+xml;base64,{}",
            STANDARD.encode(bytes)
        ));
    }
    let mut png = Cursor::new(Vec::new());
    decode_image(bytes)?
        .thumbnail(64, 64)
        .write_to(&mut png, image::ImageFormat::Png)
        .ok()?;
    Some(format!(
        "data:image/png;base64,{}",
        STANDARD.encode(png.into_inner())
    ))
}

fn download_image(agent: &Agent, url: Url, deadline: Instant) -> Result<Option<String>, String> {
    let (_, mut response) = request(
        agent,
        url,
        "image/webp,image/png,image/jpeg,image/gif",
        deadline,
    )?;
    let status = response.status();
    if matches!(status.as_u16(), 404 | 410) {
        return Ok(None);
    }
    if !status.is_success() {
        return Err(format!("A imagem retornou HTTP {}.", status.as_u16()));
    }
    let bytes = response
        .body_mut()
        .with_config()
        .limit(IMAGE_LIMIT)
        .read_to_vec()
        .map_err(|_| "Não foi possível ler a imagem do site.")?;
    Ok(thumbnail(&bytes))
}

pub fn fetch_bookmark(address: &str) -> Result<BookmarkPreview, String> {
    load_preview(address, false)
}

pub fn fetch_bookmark_icon(address: &str) -> Result<BookmarkPreview, String> {
    load_preview(address, true)
}

fn load_preview(address: &str, icon_only: bool) -> Result<BookmarkPreview, String> {
    let url = Url::parse(address).map_err(|_| "Endereço inválido.")?;
    let config = Agent::config_builder()
        .proxy(None)
        .max_redirects(0)
        .http_status_as_error(false)
        .user_agent("Tela/0.1 (Bookmark Preview)")
        .build();
    let agent = Agent::with_parts(config, DefaultConnector::default(), PublicResolver);
    fetch_preview(&agent, url, icon_only)
}

fn metadata_text(value: &Value) -> Option<&str> {
    value.as_str().filter(|text| !text.trim().is_empty())
}

fn image_value(value: &Value) -> Option<&str> {
    match value {
        Value::String(_) => metadata_text(value),
        Value::Object(_) => value
            .get("url")
            .or_else(|| value.get("contentUrl"))
            .and_then(metadata_text),
        Value::Array(values) => values.iter().take(6).find_map(image_value),
        _ => None,
    }
}

fn read_linked_data(head: &mut Metadata, json: &str) {
    let Ok(value) = serde_json::from_str::<Value>(json) else {
        return;
    };
    let mut nodes = vec![&value];
    for _ in 0..64 {
        let Some(node) = nodes.pop() else { break };
        if let Some(values) = node.as_array() {
            nodes.extend(values.iter().take(32).rev());
            continue;
        }
        if let Some(graph) = node.get("@graph") {
            nodes.push(graph);
        }
        let kind = |name: &str| {
            matches!(
                name,
                "Article"
                    | "NewsArticle"
                    | "BlogPosting"
                    | "DiscussionForumPosting"
                    | "SocialMediaPosting"
                    | "Product"
                    | "VideoObject"
                    | "WebPage"
                    | "ProfilePage"
                    | "Recipe"
            )
        };
        let known = node.get("@type").is_some_and(|value| {
            value.as_str().is_some_and(kind)
                || value
                    .as_array()
                    .is_some_and(|types| types.iter().filter_map(Value::as_str).any(kind))
        });
        if !known && node.get("headline").is_none() {
            continue;
        }
        let properties = [
            (
                "schema:title",
                node.get("headline")
                    .and_then(metadata_text)
                    .or_else(|| node.get("name").and_then(metadata_text)),
            ),
            (
                "schema:description",
                node.get("description")
                    .and_then(metadata_text)
                    .or_else(|| node.get("abstract").and_then(metadata_text)),
            ),
            (
                "schema:image",
                node.get("image")
                    .and_then(image_value)
                    .or_else(|| node.get("thumbnailUrl").and_then(image_value)),
            ),
        ];
        for (key, value) in properties {
            if let Some(text) = value {
                head.values.entry(key).or_insert_with(|| text.to_owned());
            }
        }
    }
}

fn decode_segment(segment: &str) -> String {
    let escaped = format!("x={}", segment.replace('+', "%2B").replace('&', "%26"));
    url::form_urlencoded::parse(escaped.as_bytes())
        .next()
        .map_or_else(String::new, |(_, decoded)| decoded.into_owned())
}

fn human_title(slug: &str) -> Option<String> {
    let text = decode_segment(slug);
    let text = text.split(['-', '_']).collect::<Vec<_>>().join(" ");
    if text.split_whitespace().count() < 2 || !text.chars().any(char::is_alphabetic) {
        return None;
    }
    let text = excerpt(&text, 160);
    let mut chars = text.chars();
    let first: String = chars.next()?.to_uppercase().collect();
    Some(first + chars.as_str())
}

fn reddit_community(url: &Url) -> Option<&str> {
    if !matches!(
        url.host_str()?,
        "www.reddit.com" | "reddit.com" | "old.reddit.com" | "new.reddit.com" | "np.reddit.com"
    ) {
        return None;
    }
    let mut parts = url.path_segments()?;
    if parts.next()? != "r" {
        return None;
    }
    parts.next().filter(|name| {
        !name.is_empty()
            && name.len() <= 32
            && name
                .bytes()
                .all(|ch| ch.is_ascii_alphanumeric() || ch == b'_')
    })
}

fn reddit_embed(page: &Url) -> Option<Url> {
    let mut canonical = Url::parse("https://www.reddit.com").ok()?;
    let parts: Vec<_> = page.path_segments()?.collect();
    if reddit_community(page).is_some() {
        if parts.get(2)? != &"comments"
            || !parts.get(3)?.bytes().all(|ch| ch.is_ascii_alphanumeric())
            || parts[3].is_empty()
        {
            return None;
        }
        if let Some(comment) = parts
            .get(5)
            .filter(|id| !id.is_empty() && id.bytes().all(|b| b.is_ascii_alphanumeric()))
        {
            canonical.set_path(&format!(
                "/r/{}/comments/{}/_/{comment}/",
                parts[1], parts[3]
            ));
        } else {
            canonical.set_path(&format!("/r/{}/comments/{}/", parts[1], parts[3]));
        }
    } else if matches!(
        page.host_str()?,
        "reddit.com" | "www.reddit.com" | "old.reddit.com"
    ) && parts.first() == Some(&"comments")
        && parts
            .get(1)
            .is_some_and(|id| !id.is_empty() && id.bytes().all(|b| b.is_ascii_alphanumeric()))
    {
        if let Some(comment) = parts
            .get(3)
            .filter(|id| !id.is_empty() && id.bytes().all(|b| b.is_ascii_alphanumeric()))
        {
            canonical.set_path(&format!("/comments/{}/_/{comment}/", parts[1]));
        } else {
            canonical.set_path(&format!("/comments/{}/", parts[1]));
        }
    } else if page.host_str()? == "redd.it"
        && parts.len() <= 2
        && parts
            .first()
            .is_some_and(|id| !id.is_empty() && id.bytes().all(|ch| ch.is_ascii_alphanumeric()))
    {
        canonical.set_path(&format!("/comments/{}/", parts[0]));
    } else {
        return None;
    }
    let mut endpoint = Url::parse("https://www.reddit.com/oembed").ok()?;
    endpoint
        .query_pairs_mut()
        .append_pair("url", canonical.as_str());
    Some(endpoint)
}

#[derive(Debug, PartialEq, Eq)]
enum Provider {
    YouTubeChannel { path: String, label: String },
    YouTubeVideo(String),
    YouTubePlaylist,
    XPost { account: String, id: String },
    RedditPost,
    Generic,
}

impl Provider {
    fn identify(url: &Url) -> Self {
        let parts: Vec<_> = url
            .path_segments()
            .into_iter()
            .flatten()
            .filter(|part| !part.is_empty())
            .collect();
        let host = url.host_str().unwrap_or_default();
        let token = |value: &str| {
            value
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
        };
        let video =
            |id: &str| (id.len() == 11 && token(id)).then(|| Self::YouTubeVideo(id.to_owned()));
        if matches!(
            host,
            "youtube.com" | "www.youtube.com" | "m.youtube.com" | "music.youtube.com" | "youtu.be"
        ) {
            return match parts.as_slice() {
                [id, ..] if host == "youtu.be" => video(id).unwrap_or(Self::Generic),
                ["watch"] => url
                    .query_pairs()
                    .find(|(key, _)| key == "v")
                    .and_then(|(_, id)| video(&id))
                    .unwrap_or(Self::Generic),
                ["shorts" | "live" | "embed", id, ..] => video(id).unwrap_or(Self::Generic),
                ["playlist", ..] => Self::YouTubePlaylist,
                [handle, ..] if handle.starts_with('@') && handle.len() > 1 => {
                    Self::YouTubeChannel {
                        path: format!("/{handle}"),
                        label: decode_segment(handle),
                    }
                }
                [kind @ ("channel" | "c" | "user"), id, ..] => Self::YouTubeChannel {
                    path: format!("/{kind}/{id}"),
                    label: if *kind == "channel" {
                        "Canal no YouTube".into()
                    } else {
                        decode_segment(id)
                    },
                },
                _ => Self::Generic,
            };
        }
        if matches!(
            host,
            "x.com" | "www.x.com" | "twitter.com" | "www.twitter.com" | "mobile.twitter.com"
        ) {
            let post = match parts.as_slice() {
                [account, "status", id, ..] if token(account) && account.len() <= 32 => {
                    Some((*account, *id))
                }
                ["i", "web", "status", id, ..] => Some(("", *id)),
                _ => None,
            };
            if let Some((account, id)) =
                post.filter(|(_, id)| id.len() <= 22 && id.bytes().all(|b| b.is_ascii_digit()))
            {
                return Self::XPost {
                    account: account.to_owned(),
                    id: id.to_owned(),
                };
            }
        }
        if reddit_embed(url).is_some() {
            Self::RedditPost
        } else {
            Self::Generic
        }
    }

    fn fetch_page(&self, original: &Url) -> Url {
        if let Self::YouTubeChannel { path, .. } = self {
            if let Ok(page) = Url::parse(&format!("https://www.youtube.com{path}")) {
                return page;
            }
        }
        original.clone()
    }

    fn embed(&self, page: &Url) -> Option<Url> {
        let (endpoint, target) = match self {
            Self::YouTubeVideo(id) => (
                "https://www.youtube.com/oembed",
                format!("https://www.youtube.com/watch?v={id}"),
            ),
            Self::XPost { account, id } => (
                "https://publish.x.com/oembed",
                if account.is_empty() || account == "i" {
                    format!("https://x.com/i/web/status/{id}")
                } else {
                    format!("https://x.com/{account}/status/{id}")
                },
            ),
            Self::RedditPost => return reddit_embed(page),
            _ => return None,
        };
        let mut url = Url::parse(endpoint).ok()?;
        url.query_pairs_mut()
            .append_pair("url", &target)
            .append_pair("format", "json");
        if matches!(self, Self::XPost { .. }) {
            url.query_pairs_mut()
                .append_pair("omit_script", "true")
                .append_pair("hide_thread", "true");
        }
        Some(url)
    }

    fn fallback(&self) -> Option<(String, &'static str)> {
        match self {
            Self::YouTubeChannel { label, .. } => Some((label.clone(), "YouTube · Canal")),
            Self::YouTubeVideo(_) => Some(("Vídeo no YouTube".into(), "YouTube")),
            Self::YouTubePlaylist => Some(("Playlist no YouTube".into(), "YouTube · Playlist")),
            Self::XPost { account, .. } => Some((
                if account.is_empty() || account == "i" {
                    "Publicação no X".into()
                } else {
                    format!("Publicação de @{account}")
                },
                "X",
            )),
            _ => None,
        }
    }
}

fn generic_title(title: &str, provider: &Provider) -> bool {
    let title = title.trim().to_lowercase();
    title.is_empty()
        || [
            "access denied",
            "just a moment",
            "verify you are human",
            "request blocked",
            "robot check",
            "attention required",
            "sign in",
            "log in",
            "403 forbidden",
            "404 not found",
        ]
        .iter()
        .any(|prefix| title == *prefix || title.starts_with(&format!("{prefix} ")))
        || matches!(title.as_str(), "forbidden" | "not found" | "unauthorized")
        || matches!(provider, Provider::RedditPost)
            && (title == "reddit" || title.contains("the heart of the internet"))
        || matches!(
            provider,
            Provider::YouTubeChannel { .. } | Provider::YouTubeVideo(_) | Provider::YouTubePlaylist
        ) && matches!(
            title.as_str(),
            "youtube" | "video unavailable" | "before you continue to youtube"
        )
        || matches!(provider, Provider::XPost { .. })
            && matches!(title.as_str(), "x" | "twitter" | "something went wrong")
}

fn fallback_preview(url: &Url) -> BookmarkPreview {
    let domain = url
        .host_str()
        .unwrap_or_default()
        .trim_start_matches("www.");
    let provider = Provider::identify(url);
    let known = provider.fallback();
    let reddit = reddit_community(url);
    let parts: Vec<_> = url
        .path_segments()
        .into_iter()
        .flatten()
        .filter(|part| !part.is_empty())
        .collect();
    let slug = if reddit.is_some() && parts.get(2) == Some(&"comments") {
        parts.get(4).copied()
    } else {
        parts.last().copied()
    };
    let title = known
        .as_ref()
        .map(|(title, _)| title.clone())
        .or_else(|| slug.and_then(human_title))
        .unwrap_or_else(|| {
            reddit
                .map(|name| format!("Publicação em r/{name}"))
                .unwrap_or_else(|| domain.to_owned())
        });
    BookmarkPreview {
        title,
        description: String::new(),
        site: known
            .map(|(_, site)| site.to_owned())
            .or_else(|| reddit.map(|name| format!("r/{name} · Reddit")))
            .unwrap_or_else(|| domain.to_owned()),
        image: None,
        icon: None,
        limited: true,
        image_unavailable: false,
    }
}

fn read_embed(agent: &Agent, url: Url, deadline: Instant) -> Option<(Url, Value)> {
    let (base, mut response) = request(agent, url, "application/json", deadline).ok()?;
    if !response.status().is_success() {
        return None;
    }
    let bytes = response
        .body_mut()
        .with_config()
        .limit(128 * 1024)
        .read_to_vec()
        .ok()?;
    let data = serde_json::from_slice(&bytes).ok()?;
    Some((base, data))
}

fn apply_embed(
    base: &Url,
    data: &Value,
    preview: &mut BookmarkPreview,
    provider: &Provider,
    missing_title: bool,
) -> Vec<Url> {
    let text = |field| data.get(field).and_then(metadata_text);
    let snippet = if matches!(provider, Provider::XPost { .. } | Provider::RedditPost) {
        text("html")
            .map(|html| parse_content(html, "p", &["blockquote"]))
            .unwrap_or_default()
    } else {
        Content::default()
    };
    let post_text = (!snippet.title.trim().is_empty() && !generic_title(&snippet.title, provider))
        .then_some(snippet.title.as_str());
    if missing_title {
        if let Some(title) = text("title").filter(|title| !generic_title(title, provider)) {
            preview.title = excerpt(title, 200);
            preview.limited = false;
        } else if matches!(provider, Provider::XPost { .. }) {
            if let Some(author) = text("author_name").or(post_text) {
                preview.title = excerpt(author, 120);
                preview.limited = false;
            }
        }
    }
    if preview.description.is_empty() {
        if let Some(description) = text("description").or(post_text) {
            preview.description = excerpt(description, 640);
            preview.limited = false;
        } else if let Some(author) = text("author_name") {
            let author = excerpt(author, 100);
            preview.description = match provider {
                Provider::RedditPost => {
                    format!("Publicado por u/{}", author.trim_start_matches("u/"))
                }
                _ => author,
            };
        }
    }
    if let Some(name) = text("provider_name") {
        if matches!(provider, Provider::Generic | Provider::RedditPost)
            && !preview.site.starts_with("r/")
        {
            preview.site = excerpt(name, 88);
        }
    }
    text("thumbnail_url")
        .or_else(|| {
            (text("type") == Some("photo"))
                .then(|| text("url"))
                .flatten()
        })
        .into_iter()
        .chain(snippet.images.iter().map(String::as_str))
        .filter_map(|image| base.join(image).ok())
        .collect()
}

fn load_embed(
    agent: &Agent,
    endpoint: Option<Url>,
    preview: &mut BookmarkPreview,
    provider: &Provider,
    deadline: Instant,
    missing_title: bool,
) -> Vec<Url> {
    let Some((base, data)) = endpoint.and_then(|url| {
        read_embed(
            agent,
            url,
            deadline.min(Instant::now() + Duration::from_secs(4)),
        )
    }) else {
        return Vec::new();
    };
    apply_embed(&base, &data, preview, provider, missing_title)
}

fn load_image_candidates(
    agent: &Agent,
    images: impl IntoIterator<Item = Url>,
    preview: &mut BookmarkPreview,
    deadline: Instant,
) {
    let mut tried = Vec::new();
    for image in images {
        if tried.contains(&image) || validate_url(&image).is_err() {
            continue;
        }
        if Instant::now() >= deadline {
            preview.image_unavailable = true;
            break;
        }
        if tried.len() >= 5 {
            break;
        }
        tried.push(image.clone());
        let attempt = deadline.min(Instant::now() + Duration::from_secs(3));
        match download_image(agent, image, attempt) {
            Ok(Some(data)) => {
                preview.image = Some(data);
                preview.image_unavailable = false;
                preview.limited = false;
                return;
            }
            Err(_) => preview.image_unavailable = true,
            Ok(None) => {}
        }
    }
}

fn read_preview_fields(
    head: &Metadata,
    preview: &mut BookmarkPreview,
    provider: &Provider,
) -> bool {
    let title = ["channel:title", "og:title", "twitter:title", "schema:title"]
        .iter()
        .filter_map(|key| head.values.get(key).map(String::as_str))
        .chain([head.title.as_str()])
        .chain(head.first(&["html:heading"]))
        .map(|title| excerpt(title, 200))
        .find(|title| !generic_title(title, provider));
    let has_title = title.is_some();
    if let Some(title) = title {
        preview.title = title;
        preview.limited = false;
    }
    if let Some(description) = head
        .first(&[
            "channel:description",
            "og:description",
            "twitter:description",
            "description",
            "schema:description",
        ])
        .filter(|description| !generic_title(description, provider))
    {
        preview.description = excerpt(description, 640);
        preview.limited = false;
    }
    if let Some(site) = head
        .first(&["og:site_name"])
        .filter(|_| matches!(provider, Provider::Generic))
    {
        preview.site = excerpt(site, 88);
    }
    has_title
}

fn access_gate(page: &Url, requested: &Url, html_title: &str) -> bool {
    let title = html_title.trim().to_ascii_lowercase();
    (page.path() != requested.path()
        && (page.host_str() == Some("accounts.google.com")
            || ["/login", "/signin", "/i/flow/login", "/auth/login"]
                .contains(&page.path().trim_end_matches('/'))))
        || [
            "access denied",
            "just a moment",
            "verify you are human",
            "attention required",
            "request blocked",
            "before you continue to youtube",
        ]
        .iter()
        .any(|prefix| title.starts_with(prefix))
}

fn channel_feed_title(xml: &str) -> Option<String> {
    let (_, feed) = xml.split_once("<feed")?;
    let metadata = feed
        .split_once("<entry")
        .map_or(feed, |(metadata, _)| metadata);
    let title = parse_head(metadata).title;
    (!generic_title(&title, &Provider::Generic)).then(|| excerpt(&title, 200))
}

fn load_channel_feed(agent: &Agent, id: &str, deadline: Instant) -> Option<String> {
    let mut url = Url::parse("https://www.youtube.com/feeds/videos.xml").ok()?;
    url.query_pairs_mut().append_pair("channel_id", id);
    let (_, mut response) = request(
        agent,
        url,
        "application/atom+xml,application/xml",
        deadline.min(Instant::now() + Duration::from_secs(3)),
    )
    .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let xml = response
        .body_mut()
        .with_config()
        .limit(128 * 1024)
        .read_to_string()
        .ok()?;
    channel_feed_title(&xml)
}

fn fetch_preview(agent: &Agent, url: Url, icon_only: bool) -> Result<BookmarkPreview, String> {
    validate_url(&url)?;
    let deadline = Instant::now() + Duration::from_secs(16);
    let requested_provider = Provider::identify(&url);
    let requested_page = requested_provider.fetch_page(&url);
    let mut provider = Provider::identify(&url);
    let mut preview = fallback_preview(&url);
    let mut page = url.clone();
    let mut base = url.clone();
    let mut head = Metadata::default();
    let mut image_source = false;
    let mut missing_title = true;
    let mut status_code = None;
    if let Ok((resolved, mut response)) = request(
        agent,
        requested_page.clone(),
        "text/html,application/xhtml+xml,image/*;q=0.8,*/*;q=0.5",
        if requested_provider.embed(&url).is_some() {
            deadline.min(Instant::now() + Duration::from_secs(5))
        } else {
            deadline
        },
    ) {
        page = resolved;
        base = page.clone();
        let status = response.status();
        status_code = Some(status.as_u16());
        if status.is_success() {
            let resolved_provider = Provider::identify(&page);
            if !matches!(resolved_provider, Provider::Generic)
                || matches!(provider, Provider::Generic)
            {
                provider = resolved_provider;
                preview = fallback_preview(&page);
            }
            let content_type = media_type(&response).to_owned();
            let mime = content_type
                .split(';')
                .next()
                .unwrap_or_default()
                .trim()
                .to_ascii_lowercase();
            if mime.starts_with("image/") {
                image_source = true;
                if !icon_only {
                    if let Ok(bytes) = response
                        .body_mut()
                        .with_config()
                        .limit(IMAGE_LIMIT)
                        .read_to_vec()
                    {
                        preview.image = thumbnail(&bytes);
                        preview.limited = preview.image.is_none();
                    } else {
                        preview.image_unavailable = true;
                    }
                }
            } else if matches!(mime.as_str(), "" | "text/html" | "application/xhtml+xml") {
                let mut bytes = Vec::new();
                if response
                    .body_mut()
                    .as_reader()
                    .take(HTML_LIMIT)
                    .read_to_end(&mut bytes)
                    .is_ok()
                {
                    head = read_page_metadata(
                        &bytes,
                        &content_type,
                        youtube_host(&page) && matches!(provider, Provider::YouTubeChannel { .. }),
                    );
                    if access_gate(&page, &requested_page, &head.title) {
                        head = Metadata::default();
                        page = requested_page.clone();
                        base = page.clone();
                    } else {
                        base = head
                            .base
                            .as_deref()
                            .and_then(|href| page.join(href).ok())
                            .unwrap_or_else(|| page.clone());
                        missing_title = !read_preview_fields(&head, &mut preview, &provider);
                    }
                }
            }
        } else if reddit_community(&page).is_some() {
            preview = fallback_preview(&page);
        }
    }
    if !icon_only && !image_source {
        if missing_title && matches!(provider, Provider::YouTubeChannel { .. }) {
            let id = head.first(&["channel:id"]).or_else(|| {
                requested_page
                    .path()
                    .strip_prefix("/channel/")
                    .filter(|id| youtube_channel_id(id))
            });
            if let Some(title) = id.and_then(|id| load_channel_feed(agent, id, deadline)) {
                preview.title = title;
                preview.limited = false;
                missing_title = false;
            }
        }
        let has_image =
            head.first(&IMAGE_FIELDS).is_some() || head.first(&["channel:avatar"]).is_some();
        let needs_more = missing_title || preview.description.is_empty() || !has_image;
        let embed = if needs_more && !matches!(status_code, Some(404 | 410)) {
            provider
                .embed(&page)
                .or_else(|| requested_provider.embed(&url))
                .or_else(|| {
                    head.oembed
                        .as_deref()
                        .and_then(|href| base.join(href).ok())
                        .filter(|embed| embed.origin() == page.origin())
                })
        } else {
            None
        };
        let embed_images = load_embed(
            agent,
            embed,
            &mut preview,
            &provider,
            deadline,
            missing_title,
        );
        let video_image = match &provider {
            Provider::YouTubeVideo(id) if !preview.limited => {
                Url::parse(&format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg")).ok()
            }
            _ => None,
        };
        let candidates = ["channel:avatar"]
            .into_iter()
            .chain(IMAGE_FIELDS)
            .filter_map(|key| head.values.get(key))
            .filter_map(|image| base.join(image).ok())
            .chain(embed_images)
            .chain(video_image)
            .chain(
                head.extra_images
                    .iter()
                    .filter_map(|image| base.join(image).ok()),
            );
        load_image_candidates(agent, candidates, &mut preview, deadline);
    }
    if !image_source && (icon_only || status_code.is_some_and(|code| (200..300).contains(&code))) {
        preview.icon = site_icon(
            agent,
            &page,
            &base,
            &head,
            deadline.min(Instant::now() + Duration::from_secs(3)),
        );
    }
    Ok(preview)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_social_metadata_as_plain_text() {
        let html = br#"<html><head>
            <title>P&aacute;gina &amp; arquivo</title>
            <script>const fake = "<meta property='og:title' content='Ignorar'>"</script>
            <!-- <meta name="description" content="Ignorar"> -->
            <meta content='Livro &quot;Tela&quot;' property="OG:TITLE">
            <meta name=description content="Resumo &amp; contexto">
            <base href="/static/"><meta property="og:image" content="capa.webp">
            <link rel="shortcut ICON" href="site.ico"><link rel="apple-touch-icon" href="/touch.png">
            <link rel="icon" href="/alternate.svg">
            </head><body><meta property="og:description" content="Ignorar"></body>"#;
        let head = read_metadata(html, "text/html");
        assert_eq!(head.title, "Página & arquivo");
        assert_eq!(head.values["og:title"], "Livro \"Tela\"");
        assert_eq!(head.values["description"], "Resumo & contexto");
        assert!(!head.values.contains_key("og:description"));
        assert_eq!(head.values["og:image"], "capa.webp");
        assert_eq!(
            head.icons,
            [
                (false, "site.ico".to_owned()),
                (true, "/touch.png".to_owned()),
                (false, "/alternate.svg".to_owned())
            ]
        );
        assert_eq!(head.base.as_deref(), Some("/static/"));
    }

    #[test]
    fn reads_linked_data_and_discovers_json_embed() {
        let head = parse_head(
            r#"<head><title>Site</title>
            <script type="application/ld+json">
            {"@graph":[{"@type":"Organization","name":"Firma"},
             {"@type":"Article","headline":"Artigo do dia","description":"Contexto",
              "image":[{"contentUrl":"/capa.png"}]}]}
            </script>
            <link rel="alternate" type="application/json+oembed" href="/embed.json">
            </head>"#,
        );
        assert_eq!(head.first(&["schema:title"]), Some("Artigo do dia"));
        assert_eq!(head.first(&["schema:description"]), Some("Contexto"));
        assert_eq!(head.first(&["schema:image"]), Some("/capa.png"));
        assert_eq!(head.oembed.as_deref(), Some("/embed.json"));
    }

    #[test]
    fn builds_a_truthful_reddit_fallback_without_access_to_the_post() {
        let url = Url::parse("https://www.reddit.com/r/rust/comments/abc123/uma_discuss%C3%A3o_sobre_rust/?utm_source=example").unwrap();
        let preview = fallback_preview(&url);
        assert_eq!(preview.title, "Uma discussão sobre rust");
        assert_eq!(preview.site, "r/rust · Reddit");
        assert!(preview.limited && preview.description.is_empty() && preview.image.is_none());

        let endpoint = reddit_embed(&url).unwrap();
        assert_eq!(endpoint.host_str(), Some("www.reddit.com"));
        assert_eq!(endpoint.path(), "/oembed");
        assert_eq!(
            endpoint.query_pairs().next().unwrap().1.as_ref(),
            "https://www.reddit.com/r/rust/comments/abc123/"
        );
        let other =
            Url::parse("https://reddit.com.example.net/r/rust/comments/abc123/title/").unwrap();
        assert!(reddit_embed(&other).is_none());
        let short = Url::parse("https://redd.it/abc123?share=1").unwrap();
        assert!(reddit_embed(&short)
            .unwrap()
            .query_pairs()
            .next()
            .unwrap()
            .1
            .ends_with("/comments/abc123/"));
    }

    #[test]
    fn identifies_channel_links_and_uses_public_channel_metadata() {
        for (address, normalized) in [
            (
                "https://www.youtube.com/@youtubecreators/videos?source=copy",
                "/@youtubecreators",
            ),
            (
                "https://m.youtube.com/channel/UCUZHFZ9jIKrLroW8LcyJEQQ",
                "/channel/UCUZHFZ9jIKrLroW8LcyJEQQ",
            ),
            (
                "https://www.youtube.com/c/YouTubeCreators/about",
                "/c/YouTubeCreators",
            ),
            ("https://www.youtube.com/user/YouTube", "/user/YouTube"),
        ] {
            let url = Url::parse(address).unwrap();
            let provider = Provider::identify(&url);
            let homepage = provider.fetch_page(&url);
            assert_eq!(homepage.path(), normalized);
            assert!(homepage.query().is_none());
            assert!(provider.embed(&url).is_none());
            let head = read_page_metadata(br#"<head><title>YouTube</title></head>
              <script>var ytInitialData = {"metadata":{"channelMetadataRenderer":{"title":"Canal Rust",
                "description":"Projetos e tutoriais","avatar":{"thumbnails":[
                  {"url":"/avatar-small.png","width":64},{"url":"/avatar-large.png","width":320}]}}}};</script>"#,
                "text/html", true);
            let mut preview = fallback_preview(&url);
            assert!(read_preview_fields(&head, &mut preview, &provider));
            assert_eq!(preview.title, "Canal Rust");
            assert_eq!(preview.site, "YouTube · Canal");
            assert_eq!(head.first(&["channel:avatar"]), Some("/avatar-large.png"));
        }
        let url = Url::parse("https://youtube.com.example.test/@canal").unwrap();
        assert_eq!(Provider::identify(&url), Provider::Generic);
    }

    #[test]
    fn reads_youtube_channel_tags_streamed_after_body() {
        let html = br#"<head></head><body><script>const fake = "<meta property='og:image' content='ignore.png'>";</script>
          <meta property="og:title" content="Exemplo de canal">
          <meta property="og:image" content="https://yt3.googleusercontent.com/avatar.jpg"></body>"#;
        let head = read_page_metadata(html, "text/html", true);
        assert_eq!(head.first(&["og:title"]), Some("Exemplo de canal"));
        assert_eq!(
            head.first(&["og:image"]),
            Some("https://yt3.googleusercontent.com/avatar.jpg")
        );
        assert!(read_metadata(html, "text/html")
            .first(&["og:image"])
            .is_none());
    }

    #[test]
    fn recovers_channel_name_from_public_feed_when_channel_html_is_sparse() {
        let head = read_page_metadata(
            br#"<script>var ytInitialData = {"responseContext":{"serviceTrackingParams":[{"params":[{"key":"browse_id","value":"UCUZHFZ9jIKrLroW8LcyJEQQ"}]}]}};</script>"#,
            "text/html",
            true,
        );
        assert_eq!(
            head.first(&["channel:id"]),
            Some("UCUZHFZ9jIKrLroW8LcyJEQQ")
        );
        let xml = r#"<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>YouTube Creators &amp; Co.</title><entry><title>Vídeo do dia</title></entry></feed>"#;
        assert_eq!(
            channel_feed_title(xml).as_deref(),
            Some("YouTube Creators & Co.")
        );
        assert!(channel_feed_title("<html><title>Forbidden</title></html>").is_none());
    }

    #[test]
    fn identifies_videos_without_confusing_playlists_and_keeps_reddit_comments() {
        for address in [
            "https://youtu.be/dQw4w9WgXcQ?t=15",
            "https://www.youtube.com/shorts/dQw4w9WgXcQ",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=abc",
        ] {
            let url = Url::parse(address).unwrap();
            let endpoint = Provider::identify(&url).embed(&url).unwrap();
            assert_eq!(
                endpoint.query_pairs().next().unwrap().1,
                "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
            );
        }
        let playlist = Url::parse("https://www.youtube.com/playlist?list=abc").unwrap();
        assert_eq!(Provider::identify(&playlist), Provider::YouTubePlaylist);
        let reddit = Url::parse(
            "https://old.reddit.com/r/rust/comments/abc123/titulo/def456/?utm_source=example",
        )
        .unwrap();
        assert_eq!(
            reddit_embed(&reddit)
                .unwrap()
                .query_pairs()
                .next()
                .unwrap()
                .1,
            "https://www.reddit.com/r/rust/comments/abc123/_/def456/"
        );
    }

    #[test]
    fn reads_x_publish_text_and_thumbnail_without_rendering_markup() {
        let url = Url::parse("https://x.com/rustlang/status/123456/photo/1?s=20").unwrap();
        let provider = Provider::identify(&url);
        let endpoint = provider.embed(&url).unwrap();
        assert_eq!(endpoint.host_str(), Some("publish.x.com"));
        assert_eq!(
            endpoint.query_pairs().next().unwrap().1,
            "https://x.com/rustlang/status/123456"
        );
        let content = serde_json::json!({
            "title": null, "author_name": "Rust Project", "provider_name": "Twitter",
            "html": "<script><blockquote><p>Ignorar</p></blockquote></script><blockquote><p>Rust &amp; segurança<br>Nova edição</p></blockquote>",
            "thumbnail_url":"https://pbs.twimg.com/media/example.jpg"
        });
        let mut preview = fallback_preview(&url);
        let images = apply_embed(&endpoint, &content, &mut preview, &provider, true);
        assert_eq!(preview.title, "Rust Project");
        assert_eq!(preview.description, "Rust & segurança Nova edição");
        assert_eq!(preview.site, "X");
        assert_eq!(images[0].host_str(), Some("pbs.twimg.com"));
        assert!(!preview.limited);
    }

    #[test]
    fn tries_alternative_metadata_and_images_without_using_error_pages() {
        let html = br#"<head><title>Example</title>
          <meta property="og:title" content="Access denied">
          <meta name="twitter:title" content="Artigo do dia">
          <meta property="og:image" content="/unavailable.jpg">
          <meta property="og:image" content="/second.jpg"></head>
          <body><aside><img src="/advert.jpg"></aside></body>"#;
        let head = read_metadata(html, "text/html");
        let url = Url::parse("https://example.org/article").unwrap();
        let mut preview = fallback_preview(&url);
        assert!(read_preview_fields(&head, &mut preview, &Provider::Generic));
        assert_eq!(preview.title, "Artigo do dia");
        assert_eq!(head.extra_images, ["/second.jpg"]);
        let no_metadata = read_metadata(
            br#"<body><img src="/logo.jpg">
            <main><h1>Artigo com capa</h1><img width="1" height="1" src="/pixel.gif">
            <img data-src="/article.webp" src="/placeholder.gif"></main></body>"#,
            "text/html",
        );
        assert_eq!(
            no_metadata.first(&["html:heading"]),
            Some("Artigo com capa")
        );
        assert_eq!(no_metadata.extra_images, ["/article.webp"]);
        assert!(access_gate(
            &Url::parse("https://example.org/login").unwrap(),
            &url,
            "Log in"
        ));
        assert!(access_gate(&url, &url, "Just a moment..."));
    }

    #[test]
    fn accepts_inline_svg_and_rejects_non_image_data() {
        let icon = inline_icon(
            "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E",
        )
        .unwrap();
        assert!(icon.starts_with("data:image/svg+xml;base64,"));
        assert!(inline_icon("data:text/html,%3Csvg%2F%3E").is_none());
        assert!(inline_icon("data:image/svg+xml,not-an-image").is_none());
    }

    #[test]
    fn preserves_legacy_text_and_embeds_a_thumbnail() {
        let head = read_metadata(
            b"<meta charset=windows-1252><title>Edi\xe7\xe3o</title>",
            "text/html",
        );
        assert_eq!(head.title, "Edição");
        let mut bytes = Cursor::new(Vec::new());
        DynamicImage::new_rgb8(800, 420)
            .write_to(&mut bytes, image::ImageFormat::Png)
            .unwrap();
        let thumb = thumbnail(bytes.get_ref()).unwrap();
        let jpeg = STANDARD
            .decode(thumb.strip_prefix("data:image/jpeg;base64,").unwrap())
            .unwrap();
        assert_eq!(image::load_from_memory(&jpeg).unwrap().width(), 640);
        assert!(thumbnail(b"<html>not an image</html>").is_none());
    }

    #[test]
    fn rejects_private_ranges_and_credentialed_urls() {
        for addr in [
            "0.0.0.0",
            "127.0.0.1",
            "10.0.0.1",
            "169.254.1.1",
            "100.65.1.1",
            "172.18.2.3",
            "192.168.0.1",
            "::1",
            "fc00::1",
            "::ffff:127.0.0.1",
            "2002:7f00:1::",
        ] {
            assert!(!public_ip(addr.parse().unwrap()), "{addr}");
        }
        for address in [
            "http://2130706433/",
            "https://user@example.com",
            "file:///arquivo.md",
        ] {
            assert!(
                validate_url(&Url::parse(address).unwrap()).is_err(),
                "{address}"
            );
        }
        assert!(public_ip("1.1.1.1".parse().unwrap()));
        assert!(public_ip("2606:4700::1111".parse().unwrap()));
    }
}
