//! New versions, from the public nshinjii/tunepane repository. Tunepane only installs a file
//! signed with its own key (`plugins.updater.pubkey` in tauri.conf.json), so not even someone
//! who gets into that repository can put another program on people's computers.
use serde::Serialize;
use std::time::Duration;
#[cfg(windows)]
use tauri::Manager;
use tauri::{async_runtime::Mutex, AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use tauri_plugin_window_state::StateFlags;

/// A checked download, waiting to be installed.
#[derive(Default)]
pub struct Updates(Mutex<Option<(Update, Vec<u8>)>>);

#[derive(Serialize)]
pub struct Ready {
    version: String,
}

/// Looks for a new version and downloads it. Nothing is installed yet.
#[tauri::command]
pub async fn update_check(app: AppHandle, updates: State<'_, Updates>) -> Result<Option<Ready>, String> {
    if !updates_itself() {
        return Err("Update Tunepane where you got it from. This copy can’t replace itself.".into());
    }
    // Held throughout, so two checks can't download the same file twice.
    let mut waiting = updates.0.lock().await;
    let found = app
        .updater_builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| format!("Couldn’t check for updates: {e}"))?;
    if let Some(mut update) = found {
        if waiting.as_ref().is_none_or(|(w, _)| w.version != update.version) {
            update.timeout = Some(Duration::from_secs(600));
            let file = update
                .download(|_, _| {}, || {})
                .await
                .map_err(|e| format!("Couldn’t download the update: {e}"))?;
            // An AppImage is one big file that can be swapped while it's open. Doing that now
            // beats keeping it in memory; the new one opens next time.
            #[cfg(not(windows))]
            let file = {
                update.install(file).map_err(|e| format!("Couldn’t install the update: {e}"))?;
                Vec::new()
            };
            *waiting = Some((update, file));
        }
    }
    Ok(waiting.as_ref().map(|(u, _)| Ready { version: u.version.clone() }))
}

/// A Flatpak or a distribution's package is updated by whatever installed it.
fn updates_itself() -> bool {
    cfg!(windows) || std::env::var_os("APPIMAGE").is_some()
}

/// Installs the waiting update now and opens Tunepane again.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    install(&app, true)
}

/// What the window comes back with. Not VISIBLE: closing to the tray must not make the next
/// start invisible. Not DECORATIONS: frame.rs decides those.
pub fn remembered() -> StateFlags {
    StateFlags::all() & !StateFlags::VISIBLE & !StateFlags::DECORATIONS
}

/// The end of quitting: installs the waiting update, if there is one, and closes.
pub fn exit(app: &AppHandle) {
    let _ = install(app, false);
    app.exit(0);
}

#[cfg(not(windows))]
fn install(app: &AppHandle, reopen: bool) -> Result<(), String> {
    if reopen {
        app.restart();
    }
    Ok(())
}

/// Only returns if it didn't work: the installer needs Tunepane closed.
#[cfg(windows)]
fn install(app: &AppHandle, reopen: bool) -> Result<(), String> {
    let updates = app.state::<Updates>();
    // Taken only while a check is running. Quitting mustn't wait for that.
    let waiting = updates.0.try_lock().map_err(|_| "Still checking for updates. Try again in a moment.")?;
    let (update, file) = waiting.as_ref().ok_or("There’s no update to install")?;
    // The installer closes Tunepane before the window's place would be saved.
    let _ = tauri_plugin_window_state::AppHandleExt::save_window_state(app, remembered());
    update
        .clone()
        .restart_after_install(reopen)
        .install(file)
        .map_err(|e| format!("Couldn’t install the update: {e}"))
}
