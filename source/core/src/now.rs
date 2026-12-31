//! What's playing, as the page reports it. Everything that shows it elsewhere starts here.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Now {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub art: String,
    /// Seconds.
    pub duration: f64,
    pub position: f64,
    pub playing: bool,
    /// 0 to 100.
    pub volume: f64,
    /// Unix time in milliseconds at which `position` was right.
    pub at: u64,
}

impl Now {
    /// It comes from the web page, so keep it to a sensible size and to real pictures.
    pub fn tidy(mut self) -> Self {
        for text in [&mut self.title, &mut self.artist, &mut self.album] {
            *text = text.chars().filter(|c| !c.is_control()).take(300).collect();
        }
        if self.id.len() > 20 || !self.id.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b)) {
            self.id.clear();
        }
        if !self.art.starts_with("https://") || self.art.len() > 1000 {
            self.art.clear();
        }
        for n in [&mut self.duration, &mut self.position, &mut self.volume] {
            *n = if n.is_finite() { n.clamp(0.0, 1e6) } else { 0.0 };
        }
        self
    }
}
