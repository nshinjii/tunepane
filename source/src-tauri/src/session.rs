//! The sign-in on Linux. WebKitGTK would write its cookies to an unprotected file, so it runs
//! with nothing on disk, and the cookies are kept in the user's keyring instead. Without a
//! keyring they last until Tunepane quits. On Windows, WebView2 encrypts its own.
use std::{sync::mpsc::channel, time::Duration};
use serde::{Deserialize, Serialize};
use soup::{glib, SameSitePolicy::{Lax, None as Any, Strict}};
use tauri::{AppHandle, Manager, WebviewWindow};
use webkit2gtk::{CookieManager, CookieManagerExt, WebViewExt, WebsiteDataManagerExt};

const SITES: [&str; 5] = [
    "https://music.youtube.com/", "https://www.youtube.com/", "https://accounts.google.com/",
    "https://www.google.com/", "https://accounts.youtube.com/",
];

#[derive(Serialize, Deserialize, PartialEq, Clone)]
struct Saved { name: String, value: String, domain: String, path: String, expires: i64, secure: bool, http_only: bool, same_site: u8 }

impl Saved {
    fn new(c: &mut soup::Cookie) -> Option<Self> {
        Some(Self {
            name: c.name()?.into(),
            value: c.value()?.into(),
            domain: c.domain()?.into(),
            path: c.path()?.into(),
            // Cookies without a date end with the session, as they would in a browser.
            expires: c.expires()?.to_unix(),
            secure: c.is_secure(),
            http_only: c.is_http_only(),
            same_site: match c.same_site_policy() { Strict => 2, Lax => 1, _ => 0 },
        })
    }
    fn cookie(&self) -> Option<soup::Cookie> {
        let mut c = soup::Cookie::new(&self.name, &self.value, &self.domain, &self.path, -1);
        c.set_expires(&glib::DateTime::from_unix_utc(self.expires).ok()?);
        c.set_secure(self.secure);
        c.set_http_only(self.http_only);
        c.set_same_site_policy(match self.same_site { 2 => Strict, 1 => Lax, _ => Any });
        Some(c)
    }
}

fn entry() -> Option<keyring::Entry> {
    keyring::Entry::new("Byco", "session").ok()
}

pub fn forget() {
    if let Some(e) = entry() {
        let _ = e.delete_credential();
    }
}

fn jar(view: &webkit2gtk::WebView) -> Option<CookieManager> {
    view.website_data_manager()?.cookie_manager()
}

/// Puts the saved sign-in back, then opens YouTube Music, and keeps the saved copy fresh.
pub fn start(window: WebviewWindow) {
    std::thread::spawn(move || {
        let app = window.app_handle().clone();
        let mut last: Vec<Saved> = Vec::new();
        if remember(&app) {
            last = entry().and_then(|e| e.get_password().ok()).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        } else {
            forget();
        }
        let saved = last.clone();
        let _ = window.with_webview(move |w| {
            let view = w.inner();
            glib::MainContext::default().spawn_local(async move {
                if let Some(jar) = jar(&view) {
                    for mut c in saved.iter().filter_map(Saved::cookie) {
                        let _ = jar.add_cookie_future(&mut c).await;
                    }
                }
                view.load_uri(crate::HOME);
            });
        });
        // Google renews its cookies now and then, and a crash shouldn't sign anyone out.
        loop {
            std::thread::sleep(Duration::from_secs(60));
            if remember(&app) {
                save(&window, &mut last);
            }
        }
    });
}

fn remember(app: &AppHandle) -> bool {
    app.state::<crate::AppState>().settings().remember_me
}

/// For quitting. Not from the main thread, which has to answer.
pub fn finish(window: &WebviewWindow) {
    if remember(window.app_handle()) { save(window, &mut Vec::new()) } else { forget() }
}

fn save(window: &WebviewWindow, last: &mut Vec<Saved>) {
    let (tell, told) = channel();
    let _ = window.with_webview(move |w| {
        let Some(jar) = jar(&w.inner()) else { return };
        glib::MainContext::default().spawn_local(async move {
            let mut all: Vec<Saved> = Vec::new();
            for site in SITES {
                for mut c in jar.cookies_future(site).await.unwrap_or_default() {
                    if let Some(c) = Saved::new(&mut c).filter(|c| !all.contains(c)) {
                        all.push(c);
                    }
                }
            }
            let _ = tell.send(all);
        });
    });
    let Ok(now) = told.recv_timeout(Duration::from_secs(3)) else { return };
    if now != *last {
        if let (Some(e), Ok(text)) = (entry(), serde_json::to_string(&now)) {
            let _ = e.set_password(&text);
        }
        *last = now;
    }
}
