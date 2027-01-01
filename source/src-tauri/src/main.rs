#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod frame;
mod integrations;
mod market;
mod memory;
mod mini;
#[cfg(target_os = "linux")]
mod session;
mod tray;
mod updates;

use byco_core::{
    links::{classify, Target},
    settings::Settings,
    wallpaper,
};
use serde::Serialize;
use std::{
    io::Write,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::Duration,
};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
use tauri::{
    webview::{NewWindowResponse, WebviewWindowBuilder},
    AppHandle, Manager, State, Url, WebviewUrl, WebviewWindow, WindowEvent,
};
use tauri_plugin_opener::OpenerExt;

const HOME: &str = "https://music.youtube.com/";
const UI: &str = include_str!("../../ui/dist/byco.js");

struct AppState {
    lean: bool,
    settings: Mutex<Settings>,
    settings_path: PathBuf,
    wallpapers: PathBuf,
    hidden: AtomicBool,
    system: Mutex<System>,
}

impl AppState {
    fn settings(&self) -> Settings {
        self.settings.lock().unwrap().clone()
    }
}

#[tauri::command]
fn settings_get(state: State<AppState>) -> Settings {
    state.settings()
}

#[tauri::command]
fn settings_set(window: WebviewWindow, state: State<AppState>, settings: Settings) -> Result<(), String> {
    let settings = settings.validated()?;
    settings.save(&state.settings_path).map_err(|e| format!("Couldn't save settings: {e}"))?;
    *state.settings.lock().unwrap() = settings;
    memory::update(&window);
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PerfStats {
    memory_bytes: u64,
    cpu_percent: f32,
    processes: usize,
    /// Whether this run started in Low RAM Mode. Nothing where that makes no difference.
    lean: Option<bool>,
}

/// Totals for Tunepane and the WebView2 processes it started. Only runs while the
/// Performance page is open.
#[tauri::command(async)]
fn perf_stats(state: State<AppState>) -> PerfStats {
    let mut sys = state.system.lock().unwrap();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_memory().with_cpu(),
    );
    let me = Pid::from_u32(std::process::id());
    let ours = |mut pid: Pid| {
        for _ in 0..8 {
            if pid == me {
                return true;
            }
            match sys.process(pid).and_then(|p| p.parent()) {
                Some(parent) => pid = parent,
                None => return false,
            }
        }
        false
    };
    let cores = std::thread::available_parallelism().map_or(1, |n| n.get()) as f32;
    let mut out = PerfStats { memory_bytes: 0, cpu_percent: 0.0, processes: 0, lean: cfg!(windows).then_some(state.lean) };
    // Linux lists threads as processes; they'd be counted twice.
    for (_, p) in sys.processes().iter().filter(|(pid, p)| p.thread_kind().is_none() && ours(**pid)) {
        out.memory_bytes += p.memory();
        out.cpu_percent += p.cpu_usage() / cores;
        out.processes += 1;
    }
    out
}

/// Part of Low RAM Mode is chosen as the browser engine starts.
#[tauri::command(async)]
fn app_restart(app: AppHandle) {
    let _ = tauri_plugin_window_state::AppHandleExt::save_window_state(&app, updates::remembered());
    app.restart();
}

/// Removes the Google session from this PC, then reloads the page signed out.
#[tauri::command]
fn sign_out(window: WebviewWindow) -> Result<(), String> {
    window.clear_all_browsing_data().map_err(|e| e.to_string())?;
    #[cfg(target_os = "linux")]
    std::thread::spawn(session::forget);
    // Clearing finishes in the background; give it a moment before loading again.
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(900));
        go_home(&window);
    });
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: String,
    settings_file: String,
}

#[tauri::command]
fn app_info(app: AppHandle, state: State<AppState>) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        settings_file: state.settings_path.display().to_string(),
    }
}

#[tauri::command(async)]
fn wallpaper_save(state: State<AppState>, data: String) -> Result<String, String> {
    wallpaper::save(&state.wallpapers, &data)
}

#[tauri::command(async)]
fn wallpaper_load(state: State<AppState>, id: String) -> Result<String, String> {
    wallpaper::load(&state.wallpapers, &id)
}

/// Takes the file as plain bytes, which is quick and light even for a large video.
#[tauri::command(async)]
fn video_save(state: State<AppState>, request: tauri::ipc::Request) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("That video couldn't be read".into());
    };
    wallpaper::save_video(&state.wallpapers, bytes)
}

#[tauri::command(async)]
fn video_load(state: State<AppState>, id: String) -> Result<tauri::ipc::Response, String> {
    wallpaper::load_video(&state.wallpapers, &id).map(tauri::ipc::Response::new)
}

/// Saves a theme to Downloads and returns where.
#[tauri::command(async)]
fn theme_export(app: AppHandle, name: String, contents: String) -> Result<String, String> {
    if contents.len() > 16 * 1024 * 1024 || serde_json::from_str::<serde_json::Value>(&contents).is_err() {
        return Err("That theme couldn't be exported".into());
    }
    save_download(&app, "Tunepane theme", &name, "tunepane-theme", &contents)
}

/// Saves a playlist or listening history to Downloads as a spreadsheet file.
#[tauri::command(async)]
fn file_export(app: AppHandle, name: String, contents: String) -> Result<String, String> {
    if contents.len() > 16 * 1024 * 1024 {
        return Err("That's too large to export".into());
    }
    save_download(&app, "Tunepane", &name, "csv", &contents)
}

/// Never replaces a file. The prefix also avoids names Windows reserves, such as "con".
fn save_download(app: &AppHandle, prefix: &str, name: &str, kind: &str, contents: &str) -> Result<String, String> {
    let name: String = name.chars().filter(|c| c.is_alphanumeric() || " -_".contains(*c)).take(60).collect();
    let name = format!("{prefix} {}", name.trim());
    let dir = app.path().download_dir().map_err(|e| e.to_string())?;
    for n in 1..100 {
        let suffix = if n == 1 { String::new() } else { format!(" ({n})") };
        let path = dir.join(format!("{}{suffix}.{kind}", name.trim()));
        match std::fs::File::create_new(&path) {
            Ok(mut file) => {
                file.write_all(contents.as_bytes()).map_err(|e| format!("Couldn't save the file: {e}"))?;
                return Ok(path.display().to_string());
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("Couldn't save the file: {e}")),
        }
    }
    Err("There are already many copies of this file in Downloads".into())
}

/// Listening history, for the Listening Stats plugin. It stays on this PC.
#[tauri::command(async)]
fn history_get(state: State<AppState>) -> serde_json::Value {
    std::fs::read(state.settings_path.with_file_name("history.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

#[tauri::command(async)]
fn history_set(state: State<AppState>, history: serde_json::Value) -> Result<(), String> {
    let path = state.settings_path.with_file_name("history.json");
    if history.is_null() {
        let _ = std::fs::remove_file(path);
        return Ok(());
    }
    let bytes = serde_json::to_vec(&history).map_err(|e| e.to_string())?;
    if bytes.len() > 4 * 1024 * 1024 {
        return Err("The listening history is too large to save".into());
    }
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, bytes).and_then(|()| std::fs::rename(tmp, path)).map_err(|e| format!("Couldn't save your history: {e}"))
}

/// Your own playlists. Nothing leaves this PC.
#[tauri::command(async)]
fn playlists_get(state: State<AppState>) -> Result<serde_json::Value, String> {
    byco_core::keep::read(&state.settings_path.with_file_name("playlists.json"))
}

#[tauri::command(async)]
fn playlists_set(state: State<AppState>, playlists: serde_json::Value) -> Result<(), String> {
    byco_core::keep::write(&state.settings_path.with_file_name("playlists.json"), &playlists)
}

/// Frees memory and stops the animated background while the window can't be seen.
fn window_changed(window: &WebviewWindow) {
    memory::update(window);
    let hidden = !window.is_visible().unwrap_or(true) || window.is_minimized().unwrap_or(false);
    if window.state::<AppState>().hidden.swap(hidden, Ordering::Relaxed) != hidden {
        let _ = window.eval(format!("window.__byco?.hidden({hidden})"));
    }
}

pub fn go_home(window: &WebviewWindow) {
    let _ = window.navigate(Url::parse(HOME).unwrap());
}

pub fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        window_changed(&w);
    }
}

pub fn quit(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        mini::leave(&w, &app.state());
    }
    #[cfg(target_os = "linux")]
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
        let app = app.clone();
        std::thread::spawn(move || {
            session::finish(&w);
            updates::exit(&app);
        });
        return;
    }
    let remember = app.state::<AppState>().settings().remember_me;
    if !remember {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.hide();
            let _ = w.clear_all_browsing_data();
        }
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(900));
            updates::exit(&app);
        });
    } else {
        updates::exit(app);
    }
}

fn open_externally(app: &AppHandle, url: &Url) {
    if classify(url) == Target::Browser {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let settings_path = app.path().app_config_dir()?.join("settings.json");
    let settings = Settings::load(&settings_path);
    // The Google session lives here, in WebView2's own profile. WebView2 encrypts its
    // cookies with a key protected by the Windows account (DPAPI). For Linux, see session.rs.
    let session_dir = app.path().app_local_data_dir()?.join("session");
    if !settings.remember_me {
        // Covers a crash or power cut before the clean-up on quit could run.
        let _ = std::fs::remove_dir_all(&session_dir);
    }
    let wallpapers = app.path().app_config_dir()?.join("wallpapers");
    // With no themes the settings file may have been unreadable: keep the pictures.
    if !settings.themes.is_empty() {
        let used = settings.themes.iter().flat_map(|t| [&t.backdrop.image, &t.backdrop.video]).filter_map(|id| id.as_deref()).collect();
        wallpaper::prune(&wallpapers, &used);
    }
    app.manage(integrations::Integrations::default());
    app.manage(mini::Mini::default());
    app.manage(frame::Frame::default());
    app.manage(market::Market::new(settings_path.with_file_name("plugins")));
    let lean = settings.low_ram;
    app.manage(AppState {
        lean,
        settings: Mutex::new(settings),
        settings_path,
        wallpapers,
        hidden: AtomicBool::new(false),
        system: Mutex::new(System::new()),
    });

    let nav_app = app.handle().clone();
    let popup_app = app.handle().clone();
    memory::wait_for_last_run(&session_dir);
    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(if cfg!(target_os = "linux") { "about:blank" } else { HOME }.parse()?))
        .title("Tunepane")
        .inner_size(1200.0, 780.0)
        .min_inner_size(mini::MIN.width, mini::MIN.height)
        .decorations(false)
        // For the normal bar, where one shows.
        .theme(Some(tauri::Theme::Dark))
        .background_color(tauri::window::Color(0, 0, 0, 255))
        .data_directory(session_dir)
        .additional_browser_args(memory::browser_args(lean))
        .incognito(cfg!(target_os = "linux"))
        .initialization_script(UI)
        .on_navigation(move |url| {
            let ok = classify(url) == Target::InApp;
            if !ok {
                open_externally(&nav_app, url);
            }
            ok
        })
        .on_new_window(move |url, _| {
            // No pop-up windows: our own pages load in place, the rest in the browser.
            if classify(&url) == Target::InApp {
                if let Some(w) = popup_app.get_webview_window("main") {
                    let _ = w.navigate(url);
                }
            } else {
                open_externally(&popup_app, &url);
            }
            NewWindowResponse::Deny
        })
        .on_page_load(|w, load| {
            if load.event() == tauri::webview::PageLoadEvent::Started {
                frame::page_started(&w, load.url());
            }
        })
        .on_document_title_changed(|w, title| {
            let title = title.replace("YouTube Music", "Tunepane");
            let _ = w.set_title(if title.trim().is_empty() { "Tunepane" } else { &title });
        })
        .build()?;

    let w = window.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            if w.state::<AppState>().settings().close_to_tray {
                let _ = w.hide();
                window_changed(&w);
            } else {
                quit(w.app_handle());
            }
        }
        WindowEvent::Focused(_) | WindowEvent::Resized(_) => window_changed(&w),
        _ => {}
    });
    window_changed(&window);
    #[cfg(target_os = "linux")]
    session::start(window);
    tray::create(app)?;
    Ok(())
}

fn main() {
    // With Nvidia's driver, WebKitGTK's fast path often draws an empty window.
    #[cfg(target_os = "linux")]
    if std::path::Path::new("/proc/driver/nvidia/version").exists() && std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(updates::remembered())
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::Updates::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(setup)
        .invoke_handler(tauri::generate_handler![
            settings_get,
            settings_set,
            perf_stats,
            app_restart,
            sign_out,
            app_info,
            wallpaper_save,
            wallpaper_load,
            video_save,
            video_load,
            theme_export,
            file_export,
            history_get,
            history_set,
            playlists_get,
            playlists_set,
            integrations::now_playing,
            integrations::notify_song,
            integrations::server_start,
            integrations::server_stop,
            integrations::discord_set,
            integrations::discord_problem,
            integrations::accounts,
            integrations::listenbrainz_connect,
            integrations::lastfm_begin,
            integrations::lastfm_finish,
            integrations::account_forget,
            integrations::listened,
            integrations::shortcuts_set,
            market::addon_check,
            market::addon_list,
            market::addon_install,
            market::addon_remove,
            market::addon_start,
            market::addon_stop,
            market::market_fetch,
            frame::window_act,
            mini::mini_set,
            mini::mini_drag,
            updates::update_check,
            updates::update_install
        ])
        .run(tauri::generate_context!())
        .expect("Tunepane failed to start");
}
