use crate::err;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use tauri::{AppHandle, Emitter, Manager, State};
use tela_core::{
    spell::{packs, SpellSet},
    Workspace,
};

const LOCAL_LANGUAGE: &str = "pt-BR";
const MAX_BATCH: usize = 4096;

#[derive(Default)]
pub struct Runtime {
    current: Mutex<Option<Arc<Session>>>,
    personal_writes: Arc<Mutex<()>>,
    package_writes: Arc<Mutex<()>>,
    catalog: Mutex<Vec<packs::Pack>>,
}

struct Session {
    source: Workspace,
    workspace: String,
    loaded: OnceLock<Result<Loaded, String>>,
}

struct Loaded {
    active: Vec<String>,
    warnings: Vec<String>,
    spell: RwLock<SpellSet>,
}

#[derive(Clone, Default, Serialize)]
pub struct Status {
    workspace: Option<String>,
    loading: bool,
    active: Vec<String>,
    warnings: Vec<String>,
    error: Option<String>,
}

impl Session {
    fn status(&self) -> Status {
        let loaded = self.loaded.get();
        let mut status = Status {
            workspace: Some(self.workspace.clone()),
            loading: loaded.is_none(),
            ..Default::default()
        };
        match loaded {
            Some(Ok(loaded)) => {
                status.active = loaded.active.clone();
                status.warnings = loaded.warnings.clone();
            }
            Some(Err(error)) => status.error = Some(error.clone()),
            None => {}
        }
        status
    }
}

impl Runtime {
    pub fn open(&self, app: AppHandle, workspace: Workspace) -> Result<(), String> {
        self.start(app, workspace, None)
    }

    fn start(
        &self,
        app: AppHandle,
        workspace: Workspace,
        expected: Option<&Arc<Session>>,
    ) -> Result<(), String> {
        let session = Arc::new(Session {
            source: workspace.clone(),
            workspace: workspace.root().to_string_lossy().into_owned(),
            loaded: OnceLock::new(),
        });
        {
            let mut current = self.current.lock().map_err(err)?;
            if expected.is_some_and(|previous| {
                !current
                    .as_ref()
                    .is_some_and(|now| Arc::ptr_eq(now, previous))
            }) {
                return Ok(());
            }
            *current = Some(Arc::clone(&session));
            let _ = app.emit("spell-loading", session.status());
        }
        tauri::async_runtime::spawn_blocking(move || {
            static LOAD: Mutex<()> = Mutex::new(());
            let Ok(_gate) = LOAD.lock() else { return };
            if !app
                .state::<Runtime>()
                .session()
                .ok()
                .flatten()
                .is_some_and(|s| Arc::ptr_eq(&s, &session))
            {
                return;
            }
            session.loaded.get_or_init(|| {
                let directory = dictionary_directory(&app)?;
                let ids = active_ids(&app)?;
                let ids: Vec<_> = ids.iter().map(String::as_str).collect();
                let (spell, warnings) =
                    SpellSet::load_resilient(workspace, &directory, &ids).map_err(err)?;
                let active = spell.active().map(str::to_owned).collect();
                Ok(Loaded {
                    active,
                    warnings,
                    spell: RwLock::new(spell),
                })
            });
            let runtime = app.state::<Runtime>();
            if let Ok(current) = runtime.current.lock() {
                if current
                    .as_ref()
                    .is_some_and(|active| Arc::ptr_eq(active, &session))
                {
                    let _ = app.emit("spell-ready", session.status());
                }
            };
        });
        Ok(())
    }

    fn session(&self) -> Result<Option<Arc<Session>>, String> {
        Ok(self.current.lock().map_err(err)?.clone())
    }

    async fn read<R: Default + Send + 'static>(
        &self,
        f: impl FnOnce(&SpellSet) -> R + Send + 'static,
    ) -> Result<R, String> {
        let Some(session) = self.session()? else {
            return Ok(R::default());
        };
        if !matches!(session.loaded.get(), Some(Ok(_))) {
            return Ok(R::default());
        }
        tauri::async_runtime::spawn_blocking(move || {
            let Some(Ok(loaded)) = session.loaded.get() else {
                return Ok(R::default());
            };
            Ok(f(&*loaded.spell.read().map_err(err)?))
        })
        .await
        .map_err(err)?
    }
}

fn dictionary_directory(app: &AppHandle) -> Result<PathBuf, String> {
    let executable = std::env::current_exe().map_err(err)?;
    if let Some(portable) = executable.parent().map(|parent| parent.join("dicionarios")) {
        if portable.is_dir() {
            return Ok(portable);
        }
    }
    Ok(app
        .path()
        .app_config_dir()
        .map_err(err)?
        .join("dicionarios"))
}

#[tauri::command]
pub fn spell_status(runtime: State<'_, Runtime>) -> Result<Status, String> {
    Ok(runtime
        .session()?
        .map_or_else(Status::default, |session| session.status()))
}

#[tauri::command]
pub async fn spell_check_words(
    words: Vec<String>,
    runtime: State<'_, Runtime>,
) -> Result<Vec<String>, String> {
    if words.len() > MAX_BATCH || words.iter().any(|w| w.len() > 512) {
        return Err("Máximo de 4096 palavras de até 512 bytes.".into());
    }
    runtime.read(move |spell| spell.check_words(&words)).await
}

#[tauri::command]
pub async fn spell_suggest(
    word: String,
    limit: Option<usize>,
    runtime: State<'_, Runtime>,
) -> Result<Vec<String>, String> {
    let limit = limit.unwrap_or(5).min(20);
    runtime.read(move |spell| spell.suggest(&word, limit)).await
}

#[tauri::command]
pub async fn spell_add_personal(word: String, runtime: State<'_, Runtime>) -> Result<bool, String> {
    let session = runtime.session()?.ok_or("Nenhum workspace aberto.")?;
    let serial = Arc::clone(&runtime.personal_writes);
    tauri::async_runtime::spawn_blocking(move || {
        let loaded = session
            .loaded
            .get()
            .ok_or("O corretor está carregando.")?
            .as_ref()
            .map_err(String::clone)?;
        let _write = serial.lock().map_err(err)?;
        loaded
            .spell
            .write()
            .map_err(err)?
            .add_personal(&word)
            .map_err(err)
    })
    .await
    .map_err(err)?
}

const ACTIVE_KEY: &str = "spell_active";

fn config_value(content: &str, key: &str) -> Option<String> {
    let mut lines = content.lines();
    if lines.next()? != "---" {
        return None;
    }
    lines.take_while(|line| *line != "---").find_map(|line| {
        let (name, value) = line.split_once(':')?;
        (name.trim() == key).then(|| value.trim().to_owned())
    })
}

fn replace_config_value(content: &str, key: &str, value: &str) -> String {
    let content = content.replace("\r\n", "\n");
    if let Some((header, body)) = content
        .strip_prefix("---\n")
        .and_then(|s| s.split_once("\n---\n"))
    {
        let mut lines: Vec<_> = header
            .lines()
            .filter(|line| {
                !line
                    .split_once(':')
                    .is_some_and(|(name, _)| name.trim() == key)
            })
            .collect();
        let setting = format!("{key}: {value}");
        lines.push(&setting);
        return format!("---\n{}\n---\n{body}", lines.join("\n"));
    }
    format!("---\ntela: 1\nkind: config\n{key}: {value}\n---\n{content}")
}

static CONFIG_GATE: Mutex<()> = Mutex::new(());

fn read_config(app: &AppHandle) -> Result<String, String> {
    match std::fs::read_to_string(crate::config_file(app)?) {
        Ok(value) => Ok(value),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(error) => Err(err(error)),
    }
}

fn write_config(app: &AppHandle, content: &str) -> Result<(), String> {
    use std::io::Write;
    let path = crate::config_file(app)?;
    let mut file =
        tempfile::NamedTempFile::new_in(path.parent().ok_or("Diretório de configuração ausente.")?)
            .map_err(err)?;
    file.write_all(content.as_bytes()).map_err(err)?;
    file.as_file().sync_all().map_err(err)?;
    file.persist(path).map_err(err)?;
    Ok(())
}

pub fn recent_workspace_paths(config: &str) -> impl Iterator<Item = &str> {
    config
        .lines()
        .skip(1)
        .skip_while(|line| *line != "---")
        .skip(1)
        .filter_map(|line| line.strip_prefix("- "))
}

pub fn remember_recent_workspace(app: &AppHandle, path: &str) -> Result<(), String> {
    let _guard = CONFIG_GATE.lock().map_err(err)?;
    let old = read_config(app)?;
    let last = serde_json::to_string(path).map_err(err)?;
    let mut content =
        format!("---\ntela: 1\nkind: config\nlast: {last}\n---\n\n# Workspaces recentes\n\n");
    for item in
        std::iter::once(path).chain(recent_workspace_paths(&old).filter(|saved| *saved != path))
    {
        content.push_str("- ");
        content.push_str(item);
        content.push('\n');
    }
    if let Some(value) = config_value(&old, ACTIVE_KEY) {
        content = replace_config_value(&content, ACTIVE_KEY, &value);
    }
    write_config(app, &content)
}

fn active_ids(app: &AppHandle) -> Result<Vec<String>, String> {
    let source = read_config(app)?;
    match config_value(&source, ACTIVE_KEY) {
        Some(value) => {
            let ids: Vec<String> = serde_json::from_str(&value).map_err(err)?;
            validate_ids(&ids)?;
            Ok(ids)
        }
        None => Ok(vec![LOCAL_LANGUAGE.into()]),
    }
}

fn validate_ids(ids: &[String]) -> Result<(), String> {
    let unique: std::collections::HashSet<_> = ids.iter().collect();
    if ids.len() > 16
        || ids.len() != unique.len()
        || ids.iter().any(|id| !tela_core::spell::valid_id(id))
    {
        return Err("Lista de idiomas ativos inválida.".into());
    }
    Ok(())
}

fn store_ids(app: &AppHandle, ids: &[String]) -> Result<(), String> {
    let _guard = CONFIG_GATE.lock().map_err(err)?;
    let old = read_config(app)?;
    let value = serde_json::to_string(ids).map_err(err)?;
    write_config(app, &replace_config_value(&old, ACTIVE_KEY, &value))
}

#[derive(Serialize)]
pub struct InstalledPacks {
    packages: Vec<packs::Installed>,
    online: bool,
    active: Vec<String>,
}

#[tauri::command]
pub async fn spell_catalog(runtime: State<'_, Runtime>) -> Result<packs::Catalog, String> {
    let catalog = tauri::async_runtime::spawn_blocking(packs::catalog)
        .await
        .map_err(err)??;
    *runtime.catalog.lock().map_err(err)? = catalog.pacotes.clone();
    Ok(catalog)
}

#[tauri::command]
pub async fn spell_installed(app: AppHandle) -> Result<InstalledPacks, String> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok(InstalledPacks {
            online: packs::catalog_configured(),
            packages: packs::installed(&dictionary_directory(&app)?)?,
            active: active_ids(&app)?,
        })
    })
    .await
    .map_err(err)?
}

#[derive(Clone, Serialize)]
struct Progress<'a> {
    id: &'a str,
    downloaded: u64,
}

#[tauri::command]
pub async fn spell_install(
    id: String,
    app: AppHandle,
    runtime: State<'_, Runtime>,
) -> Result<(), String> {
    let pack = runtime
        .catalog
        .lock()
        .map_err(err)?
        .iter()
        .find(|pack| pack.id == id)
        .cloned()
        .ok_or("Atualize o catálogo antes de baixar o pacote.")?;
    change_packages(app, &runtime, move |app, root| {
        let mut last = None;
        packs::install(root, &pack, |downloaded| {
            if last.is_none_or(|time: std::time::Instant| time.elapsed().as_millis() >= 80) {
                last = Some(std::time::Instant::now());
                let _ = app.emit(
                    "spell-progress",
                    Progress {
                        id: &pack.id,
                        downloaded,
                    },
                );
            }
        })
    })
    .await
}

#[tauri::command]
pub async fn spell_remove(
    id: String,
    app: AppHandle,
    runtime: State<'_, Runtime>,
) -> Result<(), String> {
    change_packages(app, &runtime, move |app, root| {
        packs::remove(root, &id)?;
        let mut ids = active_ids(app)?;
        ids.retain(|other| other != &id);
        store_ids(app, &ids)
    })
    .await
}

#[tauri::command]
pub async fn spell_set_active(
    ids: Vec<String>,
    app: AppHandle,
    runtime: State<'_, Runtime>,
) -> Result<(), String> {
    validate_ids(&ids)?;
    change_packages(app, &runtime, move |app, root| {
        let installed = packs::installed(root)?;
        if ids
            .iter()
            .any(|id| !installed.iter().any(|pack| &pack.id == id))
        {
            return Err("Instale o dicionário antes de ativá-lo.".into());
        }
        store_ids(app, &ids)
    })
    .await
}

async fn change_packages(
    app: AppHandle,
    runtime: &Runtime,
    operation: impl FnOnce(&AppHandle, &std::path::Path) -> Result<(), String> + Send + 'static,
) -> Result<(), String> {
    let gate = Arc::clone(&runtime.package_writes);
    let worker = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let _guard = gate
            .try_lock()
            .map_err(|_| "Outra operação com pacotes está em andamento.")?;
        operation(&worker, &dictionary_directory(&worker)?)
    })
    .await
    .map_err(err)?;
    if let Some(session) = runtime.session()? {
        runtime.start(app, session.source.clone(), Some(&session))?;
    }
    result
}
