fn main() {
    // Keep the stdio identity in sync with the desktop version in portable builds.
    println!("cargo:rerun-if-env-changed=TAURI_CONFIG");
    let config = std::env::var("TAURI_CONFIG")
        .ok()
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok());
    let version = config
        .as_ref()
        .and_then(|cfg| cfg["version"].as_str())
        .filter(|v| {
            !v.is_empty()
                && v.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b".-+".contains(&b))
        })
        .unwrap_or(env!("CARGO_PKG_VERSION"));
    println!("cargo:rustc-env=ANVIL_MCP_VERSION={version}");
    tauri_build::build()
}
