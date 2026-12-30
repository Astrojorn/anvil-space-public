//! Shell Tauri do Tela. Fino de propósito: cada comando só valida e delega
//! para `tela-core`. Toda a lógica de produto (cards, boards, plugins) vive em
//! JavaScript dentro de `ui/`, para que novidades carreguem com um simples reload.

#[cfg(windows)]
mod app_updates;
mod backup_ipc;
mod spell_ipc;
#[cfg(windows)]
mod windows_clipboard;
#[cfg(windows)]
mod windows_color;

use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State, UserAttentionType, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tela_core::{
    BookmarkPreview, Entry, ExportEntry, GraphOptions, Hit, Stat, Workspace, WorkspaceGraph,
};

#[derive(Default)]
struct AppState {
    ws: Mutex<Option<Workspace>>,
    picked_workspace: Mutex<Option<PathBuf>>,
    backup_registry: Mutex<()>,
    backup_job: std::sync::Arc<std::sync::atomic::AtomicBool>,
}

#[derive(Serialize)]
struct WsInfo {
    root: String,
    name: String,
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn with_ws<T>(
    state: &State<AppState>,
    f: impl FnOnce(&Workspace) -> tela_core::Result<T>,
) -> Result<T, String> {
    let guard = state
        .ws
        .lock()
        .map_err(|_| "estado bloqueado".to_string())?;
    let ws = guard
        .as_ref()
        .ok_or_else(|| "nenhum workspace aberto".to_string())?;
    f(ws).map_err(err)
}

async fn workspace_io<T: Send + 'static>(
    state: &State<'_, AppState>,
    work: impl FnOnce(Workspace) -> tela_core::Result<T> + Send + 'static,
) -> Result<T, String> {
    let workspace = with_ws(state, |workspace| Ok(workspace.clone()))?;
    tauri::async_runtime::spawn_blocking(move || work(workspace))
        .await
        .map_err(err)?
        .map_err(err)
}

fn mutate_workspace<T>(
    workspace: &Workspace,
    work: impl FnOnce(&Workspace) -> tela_core::Result<T>,
) -> tela_core::Result<T> {
    let _mutation = workspace.begin_mutation()?;
    work(workspace)
}

async fn workspace_mutation<T: Send + 'static>(
    state: &State<'_, AppState>,
    work: impl FnOnce(&Workspace) -> tela_core::Result<T> + Send + 'static,
) -> Result<T, String> {
    workspace_io(state, move |workspace| mutate_workspace(&workspace, work)).await
}

/// Preserva a pasta padrão de instalações anteriores à mudança de nome.
#[tauri::command]
fn default_workspace(app: AppHandle) -> Result<String, String> {
    let base = app
        .path()
        .document_dir()
        .or_else(|_| app.path().home_dir())
        .map_err(err)?;
    let current = base.join("Anvil Space");
    let workspace = if current.exists() {
        current
    } else {
        ["Anvi Space", "Tela"]
            .into_iter()
            .map(|name| base.join(name))
            .find(|path| path.is_dir())
            .unwrap_or(current)
    };
    Ok(workspace.to_string_lossy().into_owned())
}

fn validate_workspace_name(name: &str) -> Result<(), String> {
    if name.is_empty()
        || name.chars().count() > 120
        || name.trim() != name
        || name.ends_with('.')
        || name.contains(['<', '>', ':', '"', '/', '\\', '|', '?', '*'])
        || name.chars().any(char::is_control)
    {
        return Err("Use um nome de pasta válido para o workspace.".into());
    }
    Ok(())
}

#[tauri::command]
async fn choose_workspace(
    window: WebviewWindow,
    state: State<'_, AppState>,
    name: Option<String>,
) -> Result<Option<String>, String> {
    let active_root = if let Some(name) = &name {
        validate_workspace_name(name)?;
        Some(with_ws(&state, |workspace| {
            Ok(workspace.root().to_path_buf())
        })?)
    } else {
        None
    };
    let title = if name.is_some() {
        "Escolha a pasta onde o novo workspace será criado"
    } else {
        "Escolha a pasta do workspace"
    };
    let picker = window.dialog().file().set_parent(&window).set_title(title);
    let path = tauri::async_runtime::spawn_blocking(move || {
        picker
            .blocking_pick_folder()
            .map(|file| {
                let path = fs::canonicalize(file.into_path().map_err(err)?).map_err(err)?;
                let Some(name) = name else { return Ok(path); };
                if active_root.as_ref().is_some_and(|root| path.starts_with(root)) {
                    return Err("Escolha um local fora do workspace atual.".into());
                }
                let destination = path.join(name);
                fs::create_dir(&destination).map_err(|error| {
                    if error.kind() == std::io::ErrorKind::AlreadyExists {
                        "Já existe uma pasta ou arquivo com esse nome. Use Abrir pasta para um workspace existente.".into()
                    } else {
                        err(error)
                    }
                })?;
                fs::canonicalize(destination).map_err(err)
            })
            .transpose()
    })
    .await
    .map_err(err)??;
    if let Some(path) = &path {
        *state.picked_workspace.lock().map_err(err)? = Some(path.clone());
    }
    Ok(path.map(|path| path.to_string_lossy().into_owned()))
}

fn workspace_path_is_authorized(
    path: &std::path::Path,
    default: &std::path::Path,
    picked: Option<&std::path::Path>,
    config: &str,
) -> bool {
    path.is_absolute()
        && !path.to_string_lossy().contains(['\r', '\n'])
        && (path == default
            || fs::canonicalize(default).is_ok_and(|canonical| path == canonical)
            || picked == Some(path)
            || spell_ipc::recent_workspace_paths(config)
                .any(|saved| path == std::path::Path::new(saved)))
}

fn authorize_workspace(path: &str, app: &AppHandle, state: &AppState) -> Result<PathBuf, String> {
    let path = std::path::Path::new(path);
    let default = PathBuf::from(default_workspace(app.clone())?);
    let config = config_read(app.clone())?;
    let picked = state.picked_workspace.lock().map_err(err)?.clone();
    if !workspace_path_is_authorized(path, &default, picked.as_deref(), &config) {
        return Err("Selecione esta pasta no seletor de workspaces do aplicativo.".into());
    }
    if path == default {
        return Ok(default);
    }
    let canonical = fs::canonicalize(path).map_err(err)?;
    if path != canonical {
        return Err(
            "O caminho do workspace mudou. Selecione novamente no seletor de pastas.".into(),
        );
    }
    Ok(canonical)
}

/// Abre o workspace padrão, um workspace recente ou a pasta escolhida no diálogo nativo.
#[tauri::command]
fn ws_open(
    path: String,
    app: AppHandle,
    state: State<AppState>,
    spell: State<spell_ipc::Runtime>,
) -> Result<WsInfo, String> {
    let path = authorize_workspace(&path, &app, &state)?;
    let ws = Workspace::open(path).map_err(err)?;
    let root = ws.root().to_string_lossy().into_owned();
    let name = ws
        .root()
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "workspace".into());
    *state
        .ws
        .lock()
        .map_err(|_| "estado bloqueado".to_string())? = Some(ws.clone());
    spell.open(app, ws)?;
    Ok(WsInfo { root, name })
}

#[tauri::command]
fn mcp_configuration(state: State<AppState>) -> Result<serde_json::Value, String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    if !tela_core::mcp::workspace_access_allowed(&workspace)? {
        return Err("Desbloqueie o acesso MCP para copiar a configuração.".into());
    }
    let workspace = tela_core::backup::display_path(workspace.root());
    let app_exe = std::env::current_exe().map_err(err)?;
    // A mounted AppImage disappears on exit. Give MCP clients the persistent
    // launcher path instead of the server path under /tmp/.mount_*.
    #[cfg(target_os = "linux")]
    if let (Some(image), Some(dir)) = (std::env::var_os("APPIMAGE"), std::env::var_os("APPDIR")) {
        let image = PathBuf::from(image);
        if app_exe.starts_with(PathBuf::from(dir).join("usr/bin"))
            && image.is_absolute()
            && image.is_file()
        {
            return Ok(serde_json::json!({
                "command": tela_core::backup::display_path(&image),
                "cwd": tela_core::backup::display_path(image.parent().ok_or("Invalid AppImage path")?),
                "args": ["--mcp", "--workspace", workspace]
            }));
        }
    }
    let executable = app_exe.with_file_name(if cfg!(windows) {
        "anvil-space-mcp.exe"
    } else {
        "anvil-space-mcp"
    });
    #[cfg(windows)]
    let mut executable = executable;
    #[cfg(windows)]
    if let Some(release_root) = app_exe.parent().and_then(std::path::Path::parent) {
        let stable = release_root.join("Anvil Space MCP");
        let launcher = stable.join("anvil-space-mcp.exe");
        if launcher.is_file() && stable.join("current.txt").is_file() {
            executable = launcher;
        }
    }
    if !executable.is_file() {
        return Err("O executável MCP não está ao lado do Anvil Space.".into());
    }
    let cwd = executable
        .parent()
        .ok_or("Pasta do servidor MCP inválida.")?;
    Ok(serde_json::json!({
        "command": tela_core::backup::display_path(&executable),
        "cwd": tela_core::backup::display_path(cwd),
        "args": ["--workspace", workspace],
    }))
}

#[tauri::command]
async fn mcp_workspace_access(state: State<'_, AppState>) -> Result<bool, String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    tauri::async_runtime::spawn_blocking(move || {
        tela_core::mcp::workspace_access_allowed(&workspace)
    })
    .await
    .map_err(err)?
}

#[tauri::command]
async fn set_mcp_workspace_access(allowed: bool, state: State<'_, AppState>) -> Result<(), String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    tauri::async_runtime::spawn_blocking(move || {
        tela_core::mcp::set_workspace_access(&workspace, allowed)
    })
    .await
    .map_err(err)?
}

#[tauri::command]
async fn mcp_workspace_access_mode(
    state: State<'_, AppState>,
) -> Result<tela_core::mcp::WorkspaceAccess, String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    tauri::async_runtime::spawn_blocking(move || tela_core::mcp::workspace_access(&workspace))
        .await
        .map_err(err)?
}

#[tauri::command]
async fn set_mcp_workspace_access_mode(
    mode: tela_core::mcp::WorkspaceAccess,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    tauri::async_runtime::spawn_blocking(move || {
        tela_core::mcp::set_workspace_access_mode(&workspace, mode)
    })
    .await
    .map_err(err)?
}

#[tauri::command]
async fn fs_read_text(path: String, state: State<'_, AppState>) -> Result<String, String> {
    workspace_io(&state, move |w| w.read_text(&path)).await
}

#[tauri::command]
async fn fs_write_text(
    path: String,
    content: String,
    previous: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    workspace_mutation(&state, move |workspace| {
        if let Some(previous) = previous {
            if workspace.read_text(&path)? != previous {
                return Err(tela_core::Error::Io(std::io::Error::other(
                    "O conteúdo mudou em disco. Sua edição continua aberta.",
                )));
            }
        }
        workspace.write_text(&path, &content)
    })
    .await
}

#[tauri::command]
async fn mcp_activity(
    previous: Option<String>,
    state: State<'_, AppState>,
) -> Result<Option<serde_json::Value>, String> {
    workspace_io(&state, move |w| {
        Ok(tela_core::mcp::activity_snapshot(&w, previous.as_deref()))
    })
    .await
}

#[tauri::command]
async fn write_tab_session(content: String, state: State<'_, AppState>) -> Result<(), String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    tauri::async_runtime::spawn_blocking(move || {
        workspace.write_text(".tela-session.json", &content)
    })
    .await
    .map_err(err)?
    .map_err(err)
}

#[tauri::command]
fn fs_append_text(path: String, content: String, state: State<AppState>) -> Result<(), String> {
    with_ws(&state, |w| w.append_text(&path, &content))
}

#[tauri::command]
async fn fs_read_b64(path: String, state: State<'_, AppState>) -> Result<String, String> {
    workspace_io(&state, move |w| w.read_base64(&path)).await
}

#[tauri::command]
async fn fs_read_image(
    path: String,
    state: State<'_, AppState>,
) -> Result<tauri::ipc::Response, String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    tauri::async_runtime::spawn_blocking(move || workspace.read_display_image(&path))
        .await
        .map_err(err)?
        .map(tauri::ipc::Response::new)
        .map_err(err)
}

#[tauri::command]
async fn read_audio(reference: String, state: State<'_, AppState>) -> Result<Response, String> {
    workspace_io(&state, move |workspace| workspace.read_audio(&reference))
        .await
        .map(Response::new)
}

#[tauri::command]
async fn fs_write_b64(
    path: String,
    data: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    workspace_io(&state, move |w| w.write_base64(&path, &data)).await
}

#[tauri::command]
async fn put_media(request: Request<'_>, state: State<'_, AppState>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("O arquivo precisa ser enviado em binário.".into());
    };
    let bytes = bytes.clone();
    let extension = request
        .headers()
        .get("x-tela-extension")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .to_owned();
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    let expected = request
        .headers()
        .get("x-tela-media-ref")
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    tauri::async_runtime::spawn_blocking(move || match expected.as_deref() {
        Some(expected) => workspace.put_media_checked(&bytes, &extension, Some(expected)),
        None => workspace.put_media(&bytes, &extension),
    })
    .await
    .map_err(err)?
    .map_err(err)
}

#[tauri::command]
async fn media_poster(path: String, state: State<'_, AppState>) -> Result<Response, String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    tauri::async_runtime::spawn_blocking(move || workspace.media_poster(&path))
        .await
        .map_err(err)?
        .map(Response::new)
        .map_err(err)
}

#[tauri::command]
async fn collect_media(
    candidates: Vec<String>,
    retained: Vec<String>,
    state: State<'_, AppState>,
) -> Result<usize, String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    tauri::async_runtime::spawn_blocking(move || workspace.collect_media(&candidates, &retained))
        .await
        .map_err(err)?
        .map_err(err)
}

#[tauri::command]
fn list_media(state: State<AppState>) -> Result<Vec<String>, String> {
    with_ws(&state, |workspace| workspace.list_media())
}

#[tauri::command]
async fn fs_copy_file(from: String, to: String, state: State<'_, AppState>) -> Result<(), String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    tauri::async_runtime::spawn_blocking(move || workspace.copy_file(&from, &to))
        .await
        .map_err(err)?
        .map_err(err)
}

#[tauri::command]
async fn fs_remove_file(path: String, state: State<'_, AppState>) -> Result<(), String> {
    workspace_mutation(&state, move |workspace| workspace.remove_file(&path)).await
}

#[tauri::command]
async fn save_page_zip(
    window: WebviewWindow,
    name: String,
    entries: Vec<ExportEntry>,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    let name = name
        .strip_suffix(".zip")
        .filter(|stem| {
            !stem.is_empty()
                && stem.len() <= 100
                && stem
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        })
        .map(|_| name.as_str())
        .unwrap_or("pagina.zip");
    let picker = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Salvar página com mídias")
        .add_filter("Arquivo ZIP", &["zip"])
        .set_file_name(name);
    tauri::async_runtime::spawn_blocking(move || {
        let Some(selected) = picker.blocking_save_file() else {
            return Ok(false);
        };
        let path = selected.into_path().map_err(err)?;
        if !path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"))
        {
            return Err("Use a extensão .zip no nome do arquivo.".into());
        }
        let mut staged = tempfile::Builder::new()
            .prefix(".tela-zip-")
            .tempfile_in(path.parent().ok_or("Destino de exportação inválido.")?)
            .map_err(err)?;
        workspace.write_page_package(staged.as_file_mut(), entries)?;
        staged.as_file().sync_all().map_err(err)?;
        staged.persist(&path).map_err(|error| err(error.error))?;
        Ok(true)
    })
    .await
    .map_err(err)?
}

fn page_image_extension(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Some("png");
    }
    if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        let size = u32::from_le_bytes(bytes.get(4..8)?.try_into().ok()?) as usize;
        if size.checked_add(8) == Some(bytes.len()) {
            return Some("webp");
        }
    }
    None
}

#[tauri::command]
async fn save_page_image(window: WebviewWindow, request: Request<'_>) -> Result<bool, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("A imagem precisa ser enviada em binário.".into());
    };
    let extension = page_image_extension(bytes)
        .filter(|_| bytes.len() <= 100 * 1024 * 1024)
        .ok_or("A imagem é inválida ou excede o tamanho permitido.")?;
    let (format, default_name) = if extension == "webp" {
        ("WebP", "pagina.webp")
    } else {
        ("PNG", "pagina.png")
    };
    let suffix = format!(".{extension}");
    let name = request
        .headers()
        .get("x-tela-filename")
        .and_then(|value| value.to_str().ok())
        .filter(|name| {
            name.strip_suffix(&suffix).is_some_and(|stem| {
                !stem.is_empty()
                    && stem.len() <= 100
                    && stem.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            })
        })
        .unwrap_or(default_name);
    let graph = request
        .headers()
        .get("x-tela-image-kind")
        .and_then(|value| value.to_str().ok())
        == Some("graph");
    let title = if graph {
        "Salvar grafo"
    } else {
        "Salvar página"
    };
    let title = format!("{title} como {format}");
    let picker = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title(title)
        .add_filter(format!("Imagem {format}"), &[extension])
        .set_file_name(name);
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(selected) = picker.blocking_save_file() else {
            return Ok(false);
        };
        let path = selected.into_path().map_err(err)?;
        if !path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case(extension))
        {
            return Err(format!("Use a extensão {suffix} no nome do arquivo."));
        }
        let parent = path.parent().ok_or("Destino de exportação inválido.")?;
        let mut staged = tempfile::Builder::new()
            .prefix(".tela-image-")
            .tempfile_in(parent)
            .map_err(err)?;
        staged.write_all(&bytes).map_err(err)?;
        staged.as_file().sync_all().map_err(err)?;
        staged.persist(&path).map_err(|error| err(error.error))?;
        Ok(true)
    })
    .await
    .map_err(err)?
}

#[tauri::command]
async fn workspace_storage(
    state: State<'_, AppState>,
) -> Result<tela_core::WorkspaceStorage, String> {
    workspace_io(&state, |workspace| workspace.storage()).await
}

#[tauri::command]
async fn fs_list(path: String, state: State<'_, AppState>) -> Result<Vec<Entry>, String> {
    workspace_io(&state, move |w| w.list(&path)).await
}

#[tauri::command]
async fn fs_stat(path: String, state: State<'_, AppState>) -> Result<Option<Stat>, String> {
    workspace_io(&state, move |w| w.stat(&path)).await
}

#[tauri::command]
fn fs_mkdir(path: String, state: State<AppState>) -> Result<(), String> {
    with_ws(&state, |w| w.mkdir(&path))
}

#[tauri::command]
async fn fs_trash(path: String, state: State<'_, AppState>) -> Result<String, String> {
    workspace_mutation(&state, move |w| w.trash(&path)).await
}

#[tauri::command]
async fn fs_purge_trash(path: String, state: State<'_, AppState>) -> Result<(), String> {
    workspace_mutation(&state, move |w| w.purge_trash(&path)).await
}

#[tauri::command]
async fn fs_rename(from: String, to: String, state: State<'_, AppState>) -> Result<(), String> {
    workspace_mutation(&state, move |w| w.rename(&from, &to)).await
}

#[tauri::command]
async fn fs_search(
    query: String,
    limit: usize,
    options: Option<tela_core::SearchOptions>,
    state: State<'_, AppState>,
) -> Result<Vec<Hit>, String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    tauri::async_runtime::spawn_blocking(move || {
        workspace.search_filtered(&query, limit.min(500), &options.unwrap_or_default())
    })
    .await
    .map_err(err)?
    .map_err(err)
}

#[tauri::command]
async fn fs_link_sources(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    tauri::async_runtime::spawn_blocking(move || workspace.link_sources())
        .await
        .map_err(err)?
        .map_err(err)
}

#[tauri::command]
async fn bookmark_fetch(url: String, icon_only: Option<bool>) -> Result<BookmarkPreview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if icon_only.unwrap_or_default() {
            tela_core::fetch_bookmark_icon(&url)
        } else {
            tela_core::fetch_bookmark(&url)
        }
    })
    .await
    .map_err(err)?
}

#[tauri::command]
async fn workspace_graph(
    current: Vec<String>,
    options: GraphOptions,
    state: State<'_, AppState>,
) -> Result<WorkspaceGraph, String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    tauri::async_runtime::spawn_blocking(move || workspace.graph(&current, options))
        .await
        .map_err(err)?
        .map_err(err)
}

fn config_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(err)?;
    fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir.join("config.md"))
}

/// Configuração do app (último workspace, recentes) — também em .md.
#[tauri::command]
fn config_read(app: AppHandle) -> Result<String, String> {
    let f = config_file(&app)?;
    Ok(fs::read_to_string(f).unwrap_or_default())
}

#[tauri::command]
fn remember_workspace(
    path: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let path = authorize_workspace(&path, &app, &state)?;
    spell_ipc::remember_recent_workspace(&app, &path.to_string_lossy())
}

#[cfg(test)]
mod workspace_permission_tests {
    use super::*;

    #[test]
    fn new_workspace_name_is_a_single_folder_component() {
        assert!(validate_workspace_name("Projeto de revisão").is_ok());
        for name in [
            "",
            ".",
            "..",
            "../Outro",
            "C:Outro",
            "Pasta/Filha",
            "Fim.",
            " Nome",
            "a\nb",
        ] {
            assert!(validate_workspace_name(name).is_err(), "accepted {name:?}");
        }
    }

    #[test]
    fn only_default_native_selection_and_recents_are_authorized() {
        let temp = tempfile::tempdir().unwrap();
        let default = temp.path().join("default");
        let picked = temp.path().join("picked");
        let recent = temp.path().join("recent");
        let arbitrary = temp.path().join("arbitrary");
        let config = format!(
            "---\nlast: \"{}\"\n---\n# Workspaces recentes\n- {}\n",
            arbitrary.display(),
            recent.display()
        );
        let allowed = |path| workspace_path_is_authorized(path, &default, Some(&picked), &config);
        assert!(allowed(&default));
        assert!(allowed(&picked));
        assert!(allowed(&recent));
        assert!(!allowed(&arbitrary));
        assert!(!allowed(std::path::Path::new("recent")));
    }
}

#[cfg(target_os = "windows")]
#[link(name = "kernel32")]
extern "system" {
    fn Beep(frequency: u32, duration: u32) -> i32;
}

#[cfg(target_os = "windows")]
#[link(name = "winmm")]
extern "system" {
    fn PlaySoundW(sound: *const u8, module: *mut std::ffi::c_void, flags: u32) -> i32;
}

// Let active alarms wake a minimized WebView without depending on its JS timers.
#[tauri::command]
async fn wait_activity(delay: u32) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(std::time::Duration::from_millis(u64::from(
            delay.clamp(5, 30_000),
        )));
    })
    .await
    .map_err(err)
}

#[tauri::command]
async fn signal_activity(
    window: WebviewWindow,
    audible: bool,
    mcp: Option<bool>,
) -> Result<bool, String> {
    let short = mcp.unwrap_or(false);
    if !short && !window.is_focused().unwrap_or(true) {
        let _ = window.request_user_attention(Some(UserAttentionType::Informational));
    }
    if !audible {
        return Ok(true);
    }
    #[cfg(target_os = "windows")]
    return tauri::async_runtime::spawn_blocking(move || {
        if short {
            // Skip overlapping notifications without blocking the WebView.
            static PLAYING: std::sync::Mutex<()> = std::sync::Mutex::new(());
            let Ok(_guard) = PLAYING.try_lock() else {
                return true;
            };
            const SND_NODEFAULT: u32 = 2;
            const SND_MEMORY: u32 = 4;
            let flags = SND_NODEFAULT | SND_MEMORY;
            let clip = include_bytes!("../../ui/data/sfxmint-feedback-success-68.wav");
            // SAFETY: SND_MEMORY reads a static PCM WAV during the synchronous call.
            return unsafe { PlaySoundW(clip.as_ptr(), std::ptr::null_mut(), flags) } != 0;
        }
        let mut played = false;
        for frequency in [660, 880, 660] {
            played |= unsafe { Beep(frequency, 165) } != 0;
            std::thread::sleep(std::time::Duration::from_millis(55));
        }
        played
    })
    .await
    .map_err(err);
    #[cfg(not(target_os = "windows"))]
    Ok(false)
}

#[tauri::command]
async fn copy_image_to_clipboard(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        let InvokeBody::Raw(bytes) = request.body() else {
            return Err("A imagem precisa ser enviada em binário.".into());
        };
        if bytes.len() > 96 * 1024 * 1024 {
            return Err("A imagem excede o limite da área de transferência.".into());
        }
        let hwnd = window.hwnd().map_err(err)?.0 as isize;
        let bytes = bytes.clone();
        tauri::async_runtime::spawn_blocking(move || windows_clipboard::copy_image(hwnd, &bytes))
            .await
            .map_err(err)?
    }
    #[cfg(not(windows))]
    {
        let _ = (window, request);
        Err("A área de transferência nativa está disponível no Windows.".into())
    }
}

#[tauri::command]
async fn sample_canvas_color(window: WebviewWindow) -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        let hwnd = window.hwnd().map_err(err)?.0 as isize;
        tauri::async_runtime::spawn_blocking(move || windows_color::sample_cursor(hwnd))
            .await
            .map_err(err)
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        Ok(None)
    }
}

pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(app_updates::Pending::default());
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .manage(spell_ipc::Runtime::default())
        .invoke_handler(tauri::generate_handler![
            #[cfg(windows)]
            app_updates::app_update_check,
            #[cfg(windows)]
            app_updates::app_update_download,
            #[cfg(windows)]
            app_updates::app_update_install,
            default_workspace,
            choose_workspace,
            ws_open,
            fs_read_text,
            fs_write_text,
            write_tab_session,
            fs_append_text,
            fs_read_b64,
            fs_read_image,
            read_audio,
            fs_write_b64,
            put_media,
            media_poster,
            collect_media,
            list_media,
            fs_copy_file,
            fs_remove_file,
            save_page_zip,
            backup_ipc::backup_settings,
            backup_ipc::backup_add_destination,
            backup_ipc::backup_remove_destination,
            backup_ipc::backup_run,
            backup_ipc::backup_restore,
            mcp_configuration,
            mcp_workspace_access,
            set_mcp_workspace_access,
            mcp_workspace_access_mode,
            set_mcp_workspace_access_mode,
            mcp_activity,
            save_page_image,
            copy_image_to_clipboard,
            sample_canvas_color,
            wait_activity,
            signal_activity,
            fs_list,
            workspace_storage,
            fs_stat,
            fs_mkdir,
            fs_trash,
            fs_purge_trash,
            fs_rename,
            fs_search,
            fs_link_sources,
            bookmark_fetch,
            workspace_graph,
            config_read,
            remember_workspace,
            spell_ipc::spell_status,
            spell_ipc::spell_check_words,
            spell_ipc::spell_suggest,
            spell_ipc::spell_add_personal,
            spell_ipc::spell_catalog,
            spell_ipc::spell_installed,
            spell_ipc::spell_install,
            spell_ipc::spell_remove,
            spell_ipc::spell_set_active,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Anvil Space");
}

#[cfg(test)]
mod workspace_mutation_tests {
    use super::*;
    use serde_json::{json, Value};

    fn mcp_request(workspace: &Workspace, name: &str, arguments: Value) -> Value {
        let mut server = tela_core::mcp::Server::open(workspace.root(), true, None).unwrap();
        let initialize = json!({
            "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": {"protocolVersion": "2025-11-25"}
        });
        let call = json!({
            "jsonrpc": "2.0", "id": 2, "method": "tools/call",
            "params": {"name": name, "arguments": arguments}
        });
        let requests = format!("{initialize}\n{call}\n");
        let mut output = Vec::new();
        server
            .serve(requests.as_bytes(), &mut output, "test")
            .unwrap();
        let output = String::from_utf8(output).unwrap();
        let answer: Value = serde_json::from_str(output.lines().last().unwrap()).unwrap();
        assert_eq!(answer["id"], 2);
        answer["result"].clone()
    }

    fn check_space_move_against_mcp(desktop: impl FnOnce(&Workspace) -> tela_core::Result<String>) {
        let root = tempfile::tempdir().unwrap();
        let ws = Workspace::open(root.path()).unwrap();
        ws.write_text("workspace.md", "---\ntela: 1\n---\n")
            .unwrap();
        let board = "---\ntela: 1\nkind: board\ntitle: Fixture\n---\n\n\
                     ::: card id=c_note type=note x=0 y=0 w=120 h=72\nBefore\n:::\n";
        ws.write_text("board.md", board).unwrap();
        ws.write_text("before/board.md", board).unwrap();
        let read = mcp_request(
            &ws,
            "read_space",
            json!({"space": "before", "summary": true}),
        );
        let revision = read["structuredContent"]["revision"].as_str().unwrap();
        let edit = json!({
            "space": "before", "id": "c_note", "revision": revision, "markdown": "MCP edit",
        });

        let destination = mutate_workspace(&ws, |workspace| {
            let result = std::thread::scope(|scope| {
                scope
                    .spawn(|| mcp_request(workspace, "update_card", edit.clone()))
                    .join()
                    .unwrap()
            });
            assert_eq!(result["isError"], true);
            assert!(result["content"][0]["text"]
                .as_str()
                .unwrap()
                .contains("ocupado"));
            assert_eq!(workspace.read_text("before/board.md").unwrap(), board);
            desktop(workspace)
        })
        .unwrap();

        let result = mcp_request(&ws, "update_card", edit);
        assert_eq!(result["isError"], true);
        assert!(ws.stat("before").unwrap().is_none());
        assert_eq!(
            ws.read_text(&format!("{destination}/board.md")).unwrap(),
            board
        );
    }

    #[test]
    fn mcp_cannot_recreate_a_space_renamed_by_desktop() {
        check_space_move_against_mcp(|ws| {
            ws.rename("before", "after")?;
            Ok("after".into())
        });
    }

    #[test]
    fn mcp_cannot_recreate_a_space_trashed_by_desktop() {
        check_space_move_against_mcp(|ws| ws.trash("before"));
    }
}
