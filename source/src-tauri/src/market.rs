//! Installs and runs plugins other people made. Their code goes from here straight to the
//! engine in `byco_core::addons`, never into the music page.
use byco_core::{
    addons::{Addon, Effect, Running, MAX_BYTES},
    now::Now,
    theme::is_id,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{
    collections::HashMap,
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_notification::NotificationExt;

type Result<T> = std::result::Result<T, String>;
const MAX_INSTALLED: usize = 60;

pub struct Market {
    pub dir: PathBuf,
    running: Mutex<HashMap<String, Running>>,
}

#[derive(Serialize, Deserialize)]
pub struct Installed {
    addon: Addon,
    /// The address it came from, for updates. Empty if it came from a file or with Tunepane.
    source: String,
}

impl Market {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir, running: Mutex::default() }
    }
    pub fn tell(&self, now: &Now) {
        self.running.lock().unwrap().values().for_each(|r| r.tell(now));
    }
    fn path(&self, id: &str) -> Result<PathBuf> {
        if is_id(id) { Ok(self.dir.join(format!("{id}.json"))) } else { Err("Unknown plugin".into()) }
    }
}

fn load(path: &Path) -> Option<Installed> {
    let i: Installed = serde_json::from_slice(&fs::read(path).ok()?).ok()?;
    // Checked again, in case the file was changed by hand.
    let addon = Addon::parse(&serde_json::to_string(&i.addon).ok()?).ok()?;
    (path.file_stem()?.to_str()? == addon.id).then_some(Installed { addon, ..i })
}

#[tauri::command(async)]
pub fn addon_check(text: String) -> Result<Addon> {
    Addon::parse(&text)
}

#[tauri::command(async)]
pub fn addon_list(state: State<Market>) -> Vec<Installed> {
    let Ok(files) = fs::read_dir(&state.dir) else { return Vec::new() };
    let mut all: Vec<_> = files.flatten().filter(|f| f.path().extension().is_some_and(|e| e == "json")).filter_map(|f| load(&f.path())).collect();
    all.sort_by_key(|i| i.addon.name.to_lowercase());
    // The page has no use for the code.
    all.iter_mut().for_each(|i| i.addon.code = if i.addon.code.is_empty() { String::new() } else { "yes".into() });
    all
}

#[tauri::command(async)]
pub fn addon_install(state: State<Market>, text: String, source: String) -> Result<()> {
    let addon = Addon::parse(&text)?;
    if !source.is_empty() && (!source.starts_with("https://") || source.len() > 1000) {
        return Err("Plugins can only come from https addresses".into());
    }
    let path = state.path(&addon.id)?;
    fs::create_dir_all(&state.dir).map_err(|e| e.to_string())?;
    if !path.exists() && fs::read_dir(&state.dir).map_or(0, |d| d.count()) >= MAX_INSTALLED {
        return Err(format!("You have {MAX_INSTALLED} plugins installed, which is the most Tunepane keeps. Remove one first"));
    }
    state.running.lock().unwrap().remove(&addon.id);
    let bytes = serde_json::to_vec(&Installed { addon, source }).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, bytes).and_then(|()| fs::rename(tmp, path)).map_err(|e| format!("Couldn't save the plugin: {e}"))
}

#[tauri::command(async)]
pub fn addon_remove(state: State<Market>, id: String) -> Result<()> {
    state.running.lock().unwrap().remove(&id);
    fs::remove_file(state.path(&id)?).map_err(|e| format!("Couldn't remove the plugin: {e}"))
}

#[tauri::command(async)]
pub fn addon_start(app: AppHandle, state: State<Market>, id: String, options: Map<String, Value>, now: Now) -> Result<()> {
    let addon = load(&state.path(&id)?).ok_or("That plugin’s file is missing or damaged. Install it again")?.addon;
    if addon.code.is_empty() {
        return Ok(());
    }
    let from = id.clone();
    let name = addon.name.clone();
    let running = Running::start(addon, options, now.tidy(), move |effect| match effect {
        Effect::Act(a) => crate::integrations::act(&app, a),
        Effect::Notify(title, text) => {
            // Always says which plugin it is, so it can't pose as another app.
            let _ = app.notification().builder().title(title).body(format!("{text}\n{name}, a Tunepane plugin")).silent().show();
        }
        Effect::Status(t) => page(&app, &from, "status", &t),
        Effect::Css(t) => page(&app, &from, "css", &t),
        Effect::Failed(t) => page(&app, &from, "failed", &t),
    });
    state.running.lock().unwrap().insert(id, running);
    Ok(())
}

fn page(app: &AppHandle, id: &str, kind: &str, text: &str) {
    if let Some(w) = app.get_webview_window("main") {
        // As JSON strings, so nothing in them can run in the page.
        let _ = w.eval(format!("window.__byco?.addon({},{},{})", Value::from(id), Value::from(kind), Value::from(text)));
    }
}

#[tauri::command(async)]
pub fn addon_stop(state: State<Market>, id: String) {
    state.running.lock().unwrap().remove(&id);
}

/// Gets a theme, plugin or catalogue the user asked for. Sends no cookies or account, and
/// hands back nothing that isn't one of Tunepane's own kinds of file.
#[tauri::command(async)]
pub fn market_fetch(url: String) -> Result<String> {
    const MAX: usize = 8 * 1024 * 1024;
    let address = url::Url::parse(url.trim()).ok().filter(|u| u.scheme() == "https" && u.username().is_empty()).ok_or("The address has to start with https://")?;
    let mut reply = crate::integrations::web().get(address.as_str()).call().map_err(crate::integrations::offline)?;
    if reply.status() != 200 {
        return Err(format!("That address answered with error {}", reply.status().as_u16()));
    }
    let mut bytes = Vec::new();
    reply.body_mut().as_reader().take(MAX as u64 + 1).read_to_end(&mut bytes).map_err(|e| format!("The download stopped: {e}"))?;
    let kind = serde_json::from_slice::<Value>(&bytes).ok().and_then(|v| ["tunepaneTheme", "tunepanePlugin", "tunepaneCatalogue"].into_iter().find(|k| v[*k].is_number() || v[k.replace("tunepane", "byco")].is_number()));
    match kind {
        _ if bytes.len() > MAX => Err("That file is too big".into()),
        Some("tunepanePlugin") if bytes.len() > MAX_BYTES => Err("That plugin is too big. The limit is 256 KB".into()),
        Some(_) => String::from_utf8(bytes).map_err(|_| "That file is damaged".into()),
        None => Err("There’s no Tunepane theme, plugin or catalogue at that address".into()),
    }
}
