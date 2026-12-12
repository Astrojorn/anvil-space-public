use std::{
    ffi::OsStr,
    os::windows::ffi::OsStrExt,
    path::{Path, PathBuf},
    ptr,
    sync::Mutex,
    time::Duration,
};

use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use windows_sys::Win32::{
    Foundation::{ERROR_MORE_DATA, ERROR_SUCCESS},
    System::RestartManager::{
        RmEndSession, RmGetList, RmRegisterResources, RmStartSession, CCH_RM_SESSION_KEY,
    },
};

use crate::err;

const MAX_INSTALLER: usize = 128 * 1024 * 1024;
const MCP_BUSY: &str = "Feche os clientes que estão usando o MCP do Anvil Space e tente novamente.";

#[derive(Default)]
pub struct Pending(Mutex<Option<(Update, Vec<u8>)>>);

#[derive(Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum Check {
    Disabled,
    Current,
    Available { version: String, notes: String },
}

fn installed_directory() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let directory = exe.parent()?;
    directory
        .join("uninstall.exe")
        .is_file()
        .then(|| directory.to_owned())
}

fn update_enabled(app: &AppHandle) -> bool {
    app.config().plugins.0.get("updater").is_some_and(|config| {
        config["requireSignedVersion"] == true
            && config["pubkey"].as_str().is_some_and(|key| !key.is_empty())
            && config["endpoints"]
                .as_array()
                .is_some_and(|urls| !urls.is_empty())
    }) && installed_directory().is_some()
}

async fn find(app: &AppHandle) -> Result<Option<Update>, String> {
    app.updater_builder()
        .timeout(Duration::from_secs(12))
        .configure_client(|client| client.https_only(true))
        .build()
        .map_err(err)?
        .check()
        .await
        .map_err(err)
}

#[tauri::command]
pub async fn app_update_check(app: AppHandle) -> Result<Check, String> {
    if !update_enabled(&app) {
        return Ok(Check::Disabled);
    }
    Ok(match find(&app).await? {
        Some(update) => Check::Available {
            version: update.version,
            notes: update
                .body
                .unwrap_or_default()
                .chars()
                .take(8_000)
                .collect(),
        },
        None => Check::Current,
    })
}

#[tauri::command]
pub async fn app_update_download(
    app: AppHandle,
    version: String,
    pending: State<'_, Pending>,
) -> Result<(), String> {
    if !update_enabled(&app) {
        return Err("A atualização está indisponível nesta edição.".into());
    }
    let update = find(&app)
        .await?
        .filter(|update| update.version == version)
        .ok_or("A versão disponível mudou. Verifique novamente.")?;
    let mut response = reqwest::Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(err)?
        .get(update.download_url.clone())
        .header(reqwest::header::ACCEPT, "application/octet-stream")
        .send()
        .await
        .map_err(err)?
        .error_for_status()
        .map_err(err)?;
    if response
        .content_length()
        .is_some_and(|length| length > MAX_INSTALLER as u64)
    {
        return Err("O pacote de atualização ultrapassa 128 MiB.".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(err)? {
        if chunk.len() > MAX_INSTALLER - bytes.len() {
            return Err("O pacote de atualização ultrapassa 128 MiB.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    update.verify(&bytes).map_err(err)?;
    *pending.0.lock().map_err(|_| "Atualização ocupada.")? = Some((update, bytes));
    Ok(())
}

#[tauri::command]
pub async fn app_update_install(
    version: String,
    pending: State<'_, Pending>,
) -> Result<(), String> {
    let directory = installed_directory().ok_or("Instalação do Anvil Space indisponível.")?;
    let ready = {
        let mut prepared = pending.0.lock().map_err(|_| "Atualização ocupada.")?;
        if !prepared
            .as_ref()
            .is_some_and(|(update, _)| update.version == version)
        {
            return Err("Baixe a atualização primeiro.".into());
        }
        prepared.take().ok_or("Baixe a atualização primeiro.")?
    };
    tauri::async_runtime::spawn_blocking(move || {
        let (update, bytes) = ready;
        ensure_mcp_idle(&directory.join("anvil-space-mcp.exe"))?;
        update.install(bytes).map_err(err)
    })
    .await
    .map_err(err)?
}

struct RestartSession(u32);

impl Drop for RestartSession {
    fn drop(&mut self) {
        // The handle is owned by this session and was obtained from RmStartSession.
        unsafe { RmEndSession(self.0) };
    }
}

fn ensure_mcp_idle(path: &Path) -> Result<(), String> {
    if !path.exists() {
        return Ok(());
    }
    let file: Vec<u16> = OsStr::new(path).encode_wide().chain(Some(0)).collect();
    let mut key = [0; CCH_RM_SESSION_KEY as usize + 1];
    let mut handle = 0;
    // Windows receives writable buffers of the documented sizes and the string
    // and pointer remain live for the duration of registration.
    if unsafe { RmStartSession(&mut handle, 0, key.as_mut_ptr()) } != ERROR_SUCCESS {
        return Err("Não foi possível verificar o estado do MCP.".into());
    }
    let session = RestartSession(handle);
    if unsafe { RmRegisterResources(session.0, 1, &file.as_ptr(), 0, ptr::null(), 0, ptr::null()) }
        != ERROR_SUCCESS
    {
        return Err("Não foi possível verificar o estado do MCP.".into());
    }
    let (mut needed, mut count, mut reasons) = (0, 0, 0);
    match unsafe {
        RmGetList(
            session.0,
            &mut needed,
            &mut count,
            ptr::null_mut(),
            &mut reasons,
        )
    } {
        ERROR_SUCCESS => Ok(()),
        ERROR_MORE_DATA => Err(MCP_BUSY.into()),
        _ => Err("Não foi possível verificar o estado do MCP.".into()),
    }
}
