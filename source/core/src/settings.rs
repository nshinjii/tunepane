//! User settings. Holds no account data beyond the time of the last sign-in: the Google
//! session itself lives only in the WebView2 profile, never here.
use crate::theme::{is_hex_colour, is_id, Theme};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{collections::BTreeMap, fs, io, path::Path};

pub const MAX_BYTES: usize = 1024 * 1024;
pub const DEFAULT_THEME: &str = "byco";
/// What 1.0 saved for someone who never picked a colour.
const ACCENT_1_0: &str = "#7c3aed";
const MAX_THEMES: usize = 60;
/// The layout from 1.8.2. Everyone starts with it, and every part can be switched off in Plugins.
const LOOK: u8 = 2;
const LAYOUT: [&str; 6] = ["hide-recommendations", "library-sidebar", "now-playing-sidebar", "compact-player", "next-song-preview", "album-colours"];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Only in files from version 1.0, which had an accent colour and no themes.
    #[serde(skip_serializing)]
    pub accent: Option<String>,
    /// The theme in use: one of `themes`, or one built into the interface.
    pub theme: String,
    pub themes: Vec<Theme>,
    pub close_to_tray: bool,
    /// Download new versions without asking, and install them on quitting.
    pub auto_update: bool,
    pub low_ram: bool,
    pub remember_me: bool,
    /// Unix time in milliseconds.
    pub last_sign_in: Option<u64>,
    pub plugins: BTreeMap<String, PluginState>,
    /// Addresses of other people's lists of themes and plugins.
    pub catalogues: Vec<String>,
    /// Which layout this copy has been given. Missing from files older than 1.8.2.
    #[serde(default)]
    pub look: u8,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct PluginState {
    pub enabled: bool,
    pub options: Map<String, Value>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            accent: None,
            theme: DEFAULT_THEME.into(),
            themes: Vec::new(),
            close_to_tray: true,
            auto_update: true,
            low_ram: false,
            remember_me: true,
            last_sign_in: None,
            plugins: LAYOUT.map(|id| (id.into(), PluginState { enabled: true, ..Default::default() })).into(),
            catalogues: Vec::new(),
            look: LOOK,
        }
    }
}

impl Settings {
    /// Settings arrive from the web page, so nothing in them is trusted.
    pub fn validated(mut self) -> Result<Self, String> {
        if let Some(accent) = self.accent.take().filter(|a| is_hex_colour(a)) {
            if self.themes.is_empty() && accent != ACCENT_1_0 {
                let theme = Theme { accent, ..Theme::default() };
                self.theme = theme.id.clone();
                self.themes.push(theme);
            }
        }
        self.themes = self.themes.into_iter().filter_map(Theme::validated).take(MAX_THEMES).collect();
        if !is_id(&self.theme) {
            self.theme = DEFAULT_THEME.into();
        }
        self.plugins.retain(|id, _| is_id(id));
        self.catalogues.retain(|c| c.starts_with("https://") && c.len() <= 1000);
        self.catalogues.truncate(10);
        let size = serde_json::to_vec(&self).map_err(|e| e.to_string())?.len();
        if size > MAX_BYTES {
            return Err("Settings are too large to save".into());
        }
        Ok(self)
    }

    /// Missing file: defaults. Unreadable file: kept as `.bad`, then defaults.
    pub fn load(path: &Path) -> Self {
        let Ok(bytes) = fs::read(path) else {
            return Self::default();
        };
        match serde_json::from_slice::<Self>(&bytes) {
            Ok(mut s) => {
                // Switched on once, so switching a part off again lasts.
                if s.look < LOOK {
                    s.look = LOOK;
                    for id in LAYOUT {
                        s.plugins.entry(id.into()).or_default().enabled = true;
                    }
                }
                s.validated().unwrap_or_default()
            }
            Err(_) => {
                let _ = fs::rename(path, path.with_extension("json.bad"));
                Self::default()
            }
        }
    }

    /// Writes to a temporary file first, so a crash can't leave half a settings file.
    pub fn save(&self, path: &Path) -> io::Result<()> {
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(self)?)?;
        fs::rename(tmp, path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("byco-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d.join("settings.json")
    }

    #[test]
    fn round_trips() {
        let path = temp("round");
        let mut s = Settings { theme: "mine".into(), themes: vec![Theme::default()], low_ram: true, ..Default::default() };
        s.plugins.insert("sleep-timer".into(), PluginState { enabled: true, ..Default::default() });
        s.save(&path).unwrap();
        s.save(&path).unwrap(); // overwriting works too
        assert_eq!(Settings::load(&path), s);
    }

    #[test]
    fn the_new_layout_is_switched_on_once() {
        let path = temp("look");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, r#"{"plugins":{"compact-player":{"enabled":false,"options":{"width":700}},"sleep-timer":{"enabled":false}}}"#).unwrap();
        let mut s = Settings::load(&path);
        assert!(LAYOUT.iter().all(|id| s.plugins[*id].enabled) && !s.plugins["sleep-timer"].enabled);
        assert_eq!(s.plugins["compact-player"].options["width"], 700);
        s.plugins.get_mut("library-sidebar").unwrap().enabled = false;
        s.save(&path).unwrap();
        assert!(!Settings::load(&path).plugins["library-sidebar"].enabled, "stays off");
    }

    #[test]
    fn missing_fields_get_defaults() {
        let s: Settings = serde_json::from_str(r#"{"lowRam":true}"#).unwrap();
        assert!(s.low_ram && s.remember_me && s.close_to_tray);
    }

    #[test]
    fn accent_from_1_0_becomes_a_theme() {
        let path = temp("migrate");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, r##"{"accent":"#0d9488","lowRam":true}"##).unwrap();
        let s = Settings::load(&path);
        assert_eq!((s.theme.as_str(), s.themes[0].accent.as_str(), s.low_ram), ("mine", "#0d9488", true));
        s.save(&path).unwrap();
        assert_eq!(Settings::load(&path), s);
        fs::write(&path, r##"{"accent":"#7c3aed"}"##).unwrap();
        assert_eq!(Settings::load(&path), Settings::default());
    }

    #[test]
    fn corrupt_file_is_set_aside() {
        let path = temp("corrupt");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "{nope").unwrap();
        assert_eq!(Settings::load(&path), Settings::default());
        assert!(path.with_extension("json.bad").exists());
    }

    #[test]
    fn rejects_bad_input() {
        let mut s = Settings { theme: "red;} body{display:none".into(), ..Default::default() };
        s.plugins.insert("../evil".into(), PluginState::default());
        let s = s.validated().unwrap();
        assert_eq!(s.theme, DEFAULT_THEME);
        assert!(s.plugins.keys().all(|id| LAYOUT.contains(&id.as_str())));

        let mut big = Settings::default();
        let mut p = PluginState::default();
        p.options.insert("x".into(), Value::String("a".repeat(MAX_BYTES)));
        big.plugins.insert("big".into(), p);
        assert!(big.validated().is_err());
    }
}
