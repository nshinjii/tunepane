//! A saved theme. Themes can be imported from files other people made, so every value is
//! checked here before it's written. The page checks custom CSS as well.
use serde::{Deserialize, Serialize};

const MAX_CSS: usize = 20_000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Theme {
    pub id: String,
    pub name: String,
    pub accent: String,
    pub bg: String,
    pub surface: String,
    pub text: String,
    pub muted: String,
    pub font: String,
    /// Corner roundness, 0 to 32 pixels.
    pub radius: u8,
    /// Glass blur, 0 to 40 pixels.
    pub glass: u8,
    pub hover: Hover,
    pub backdrop: Backdrop,
    pub css: String,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Hover {
    None,
    #[default]
    Lift,
    Zoom,
    Glow,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Backdrop {
    pub kind: Kind,
    pub colors: [String; 3],
    /// A wallpaper saved by `wallpaper::save`.
    pub image: Option<String>,
    /// A video or GIF saved by `wallpaper::save_video`.
    pub video: Option<String>,
    /// Strength, 0 to 100.
    pub opacity: u8,
    /// 0 to 80 pixels.
    pub blur: u8,
    /// Per cent, 100 to 200.
    pub zoom: u8,
    /// 0 is still, 100 is fastest.
    pub speed: u8,
    /// How strongly it moves with the bass, 0 to 100.
    pub react: u8,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    #[default]
    None,
    Gradient,
    Aurora,
    Album,
    Image,
    Stars,
    Particles,
    Fluid,
    Video,
}

impl Default for Backdrop {
    fn default() -> Self {
        Self {
            kind: Kind::None,
            colors: ["#16301f".into(), "#0d1a13".into(), "#1b3a28".into()],
            image: None,
            video: None,
            opacity: 60,
            blur: 40,
            zoom: 100,
            speed: 30,
            react: 0,
        }
    }
}

impl Default for Theme {
    fn default() -> Self {
        Self {
            id: "mine".into(),
            name: "My theme".into(),
            accent: "#2e7d4f".into(),
            bg: "#060807".into(),
            surface: "#151716".into(),
            text: "#f4f6f5".into(),
            muted: "#a0a6a3".into(),
            font: String::new(),
            radius: 22,
            glass: 20,
            hover: Hover::Lift,
            backdrop: Backdrop::default(),
            css: String::new(),
        }
    }
}

pub fn is_hex_colour(s: &str) -> bool {
    s.len() == 7 && s.starts_with('#') && s.bytes().skip(1).all(|b| b.is_ascii_hexdigit())
}

pub fn is_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

impl Theme {
    /// Bad values fall back to the default; a theme without a usable id is dropped.
    pub fn validated(mut self) -> Option<Self> {
        if !is_id(&self.id) {
            return None;
        }
        let d = Self::default();
        let fix = |value: &mut String, default: &str| {
            if !is_hex_colour(value) {
                *value = default.into();
            }
        };
        fix(&mut self.accent, &d.accent);
        fix(&mut self.bg, &d.bg);
        fix(&mut self.surface, &d.surface);
        fix(&mut self.text, &d.text);
        fix(&mut self.muted, &d.muted);
        for (c, default) in self.backdrop.colors.iter_mut().zip(&d.backdrop.colors) {
            fix(c, default);
        }
        self.name = self.name.chars().filter(|c| !c.is_control()).take(40).collect();
        if self.name.trim().is_empty() {
            self.name = d.name;
        }
        if self.font.len() > 60 || !self.font.chars().all(|c| c.is_alphanumeric() || " -_".contains(c)) {
            self.font.clear();
        }
        if self.css.len() > MAX_CSS {
            self.css.clear();
        }
        self.radius = self.radius.min(32);
        self.glass = self.glass.min(40);
        let b = &mut self.backdrop;
        b.opacity = b.opacity.min(100);
        b.blur = b.blur.min(80);
        b.zoom = b.zoom.clamp(100, 200);
        b.speed = b.speed.min(100);
        b.react = b.react.min(100);
        b.video = b.video.take().filter(|id| crate::wallpaper::is_id(id));
        b.image = b.image.take().filter(|id| crate::wallpaper::is_id(id));
        Some(self)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bad_values_fall_back() {
        let t = Theme {
            bg: "red;}".into(),
            font: "x\"; } body { display: none".into(),
            radius: 200,
            css: "a".repeat(MAX_CSS + 1),
            backdrop: Backdrop { image: Some("../../secret".into()), zoom: 0, ..Default::default() },
            ..Default::default()
        }
        .validated()
        .unwrap();
        assert_eq!((t.bg.as_str(), t.font.as_str(), t.radius, t.css.as_str()), ("#060807", "", 32, ""));
        assert_eq!((t.backdrop.image, t.backdrop.zoom), (None, 100));
        assert!(Theme { id: "../x".into(), ..Default::default() }.validated().is_none());
    }
}
