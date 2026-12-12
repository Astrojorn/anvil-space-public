use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tela_core::backup::{self, BackupResult};

use crate::{err, with_ws, AppState};

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSettings {
    destinations: Vec<String>,
    history: Vec<BackupRecord>,
}
#[derive(Clone, Deserialize, Serialize)]
struct BackupRecord {
    time: u64,
    results: Vec<BackupResult>,
}
#[derive(Deserialize)]
pub struct CloudRequest {
    url: String,
    password: String,
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(err)?
        .join("backup.json"))
}
fn load(path: &Path) -> Result<BTreeMap<String, BackupSettings>, String> {
    match fs::read(path) {
        Ok(data) => serde_json::from_slice(&data).map_err(err),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(BTreeMap::new()),
        Err(error) => Err(err(error)),
    }
}
fn save(path: &Path, value: &BTreeMap<String, BackupSettings>) -> Result<(), String> {
    let parent = path.parent().ok_or("Configuração inválida.")?;
    fs::create_dir_all(parent).map_err(err)?;
    let mut temp = tempfile::NamedTempFile::new_in(parent).map_err(err)?;
    serde_json::to_writer(&mut temp, value).map_err(err)?;
    temp.flush().map_err(err)?;
    temp.as_file().sync_all().map_err(err)?;
    temp.persist(path).map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn backup_settings(app: AppHandle, state: State<AppState>) -> Result<BackupSettings, String> {
    let root = with_ws(&state, |w| Ok(backup::display_path(w.root())))?;
    let _guard = state.backup_registry.lock().map_err(err)?;
    Ok(load(&settings_path(&app)?)?
        .remove(&root)
        .unwrap_or_default())
}

#[tauri::command]
pub async fn backup_add_destination(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<BackupSettings, String> {
    let root = with_ws(&state, |w| Ok(w.root().to_owned()))?;
    let picker = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Escolha um destino de backup");
    let selected = tauri::async_runtime::spawn_blocking(move || picker.blocking_pick_folder())
        .await
        .map_err(err)?;
    let Some(selected) = selected else {
        return backup_settings(app, state);
    };
    let path = selected
        .into_path()
        .map_err(err)?
        .canonicalize()
        .map_err(err)?;
    if path.starts_with(&root) {
        return Err("Escolha uma pasta fora do workspace.".into());
    }
    let _guard = state.backup_registry.lock().map_err(err)?;
    let config = settings_path(&app)?;
    let mut all = load(&config)?;
    let profile = all.entry(backup::display_path(&root)).or_default();
    let name = backup::display_path(&path);
    if !profile.destinations.contains(&name) {
        if profile.destinations.len() >= 16 {
            return Err("Limite de 16 destinos de backup.".into());
        }
        profile.destinations.push(name);
    }
    let profile = profile.clone();
    save(&config, &all)?;
    Ok(profile)
}

#[tauri::command]
pub fn backup_remove_destination(
    path: String,
    app: AppHandle,
    state: State<AppState>,
) -> Result<BackupSettings, String> {
    let root = with_ws(&state, |w| Ok(backup::display_path(w.root())))?;
    let _guard = state.backup_registry.lock().map_err(err)?;
    let config = settings_path(&app)?;
    let mut all = load(&config)?;
    let profile = all.entry(root).or_default();
    profile
        .destinations
        .retain(|destination| destination != &path);
    let profile = profile.clone();
    save(&config, &all)?;
    Ok(profile)
}

#[tauri::command]
pub async fn backup_run(
    local: bool,
    cloud: Option<CloudRequest>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<BackupResult>, String> {
    let workspace = with_ws(&state, |workspace| Ok(workspace.clone()))?;
    let root = backup::display_path(workspace.root());
    let job = Job::reserve(&state)?;
    let config = settings_path(&app)?;
    let destinations = {
        let _guard = state.backup_registry.lock().map_err(err)?;
        if local {
            load(&config)?
                .remove(&root)
                .unwrap_or_default()
                .destinations
                .into_iter()
                .map(PathBuf::from)
                .collect::<Vec<_>>()
        } else {
            Vec::new()
        }
    };
    let results = tauri::async_runtime::spawn_blocking(move || {
        let _job = job;
        backup::backup(
            &workspace,
            &destinations,
            cloud
                .as_ref()
                .map(|item| (item.url.as_str(), item.password.as_str())),
        )
    })
    .await
    .map_err(err)?
    .map_err(err)?;
    let _guard = state.backup_registry.lock().map_err(err)?;
    let mut all = load(&config)?;
    let history = &mut all.entry(root).or_default().history;
    history.insert(
        0,
        BackupRecord {
            time: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs(),
            results: results.clone(),
        },
    );
    history.truncate(20);
    save(&config, &all)?;
    Ok(results)
}

struct Job(std::sync::Arc<std::sync::atomic::AtomicBool>);
impl Job {
    fn reserve(state: &AppState) -> Result<Self, String> {
        if state
            .backup_job
            .swap(true, std::sync::atomic::Ordering::AcqRel)
        {
            Err("Já há um backup ou restauração em andamento.".into())
        } else {
            Ok(Self(state.backup_job.clone()))
        }
    }
}
impl Drop for Job {
    fn drop(&mut self) {
        self.0.store(false, std::sync::atomic::Ordering::Release);
    }
}

#[tauri::command]
pub async fn backup_restore(
    cloud: Option<CloudRequest>,
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let root = with_ws(&state, |w| Ok(w.root().to_owned()))?;
    let job = Job::reserve(&state)?;
    let result =
        tauri::async_runtime::spawn_blocking(move || -> Result<Option<PathBuf>, String> {
            let _job = job;
            let source = if cloud.is_none() {
                let Some(source) = window
                    .dialog()
                    .file()
                    .set_parent(&window)
                    .set_title("Escolha o backup")
                    .add_filter("Backup ZIP", &["zip"])
                    .blocking_pick_file()
                else {
                    return Ok(None);
                };
                Some(source.into_path().map_err(err)?)
            } else {
                None
            };
            let Some(parent) = window
                .dialog()
                .file()
                .set_parent(&window)
                .set_title("Escolha onde criar o workspace restaurado")
                .blocking_pick_folder()
            else {
                return Ok(None);
            };
            let parent = parent
                .into_path()
                .map_err(err)?
                .canonicalize()
                .map_err(err)?;
            if parent.starts_with(&root) {
                return Err("Restaure em uma pasta fora do workspace.".into());
            }
            let target = match (source, cloud) {
                (Some(source), None) => backup::restore(File::open(source).map_err(err)?, &parent),
                (None, Some(cloud)) => {
                    backup::download_and_restore(&cloud.url, &cloud.password, &parent)
                }
                _ => return Err("Origem do backup inválida.".into()),
            }
            .map_err(err)?;
            Ok(Some(target))
        })
        .await
        .map_err(err)??;
    if let Some(path) = &result {
        *state.picked_workspace.lock().map_err(err)? = Some(path.clone());
    }
    Ok(result.as_deref().map(backup::display_path))
}
