//! Connections to other apps. All off until the user switches one on. Tokens and keys stay
//! on this side, in Windows Credential Manager or Linux's keyring, and are never handed to the web page.
use byco_core::{
    discord,
    now::Now,
    scrobble::{self, Listen},
    server::{Action, Server},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    net::UdpSocket,
    sync::{
        mpsc::{channel, Sender},
        Mutex,
    },
    time::Duration,
};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

type Result<T> = std::result::Result<T, String>;

#[derive(Default)]
pub struct Integrations {
    now: Mutex<Now>,
    server: Mutex<Option<Server>>,
    discord: Mutex<Option<Sender<Now>>>,
    /// Why Discord isn't showing the song, if it isn't.
    discord_problem: std::sync::Arc<Mutex<String>>,
    /// Waiting for the user to allow Tunepane on last.fm: the API key and the one-time token.
    lastfm_waiting: Mutex<Option<(String, String)>>,
}

// Secrets.

const SECRETS: [&str; 5] = ["listenbrainz", "lastfm-key", "lastfm-secret", "lastfm-session", "server-key"];

fn secret(name: &str) -> Result<keyring::Entry> {
    if !SECRETS.contains(&name) {
        return Err("Unknown secret".into());
    }
    // The app was called Byco. Saved keys stay under that name so none are lost.
    keyring::Entry::new("Byco", name).map_err(|e| e.to_string())
}

fn read(name: &str) -> Option<String> {
    secret(name).ok()?.get_password().ok().filter(|s| !s.is_empty())
}

fn write(name: &str, value: &str) -> Result<()> {
    secret(name)?.set_password(value).map_err(|e| format!("Your computer couldn’t store that securely: {e}"))
}

fn forget(name: &str) {
    if let Ok(entry) = secret(name) {
        let _ = entry.delete_credential();
    }
}

fn random() -> Result<String> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

// What's playing.

pub fn act(app: &AppHandle, action: Action) {
    let Some(w) = app.get_webview_window("main") else { return };
    // Numbers only, so nothing from outside ends up as code.
    let _ = w.eval(match action {
        Action::Play => "window.__byco?.playing(true)".into(),
        Action::Pause => "window.__byco?.playing(false)".into(),
        Action::Toggle => "window.__byco?.command('toggle')".into(),
        Action::Next => "window.__byco?.command('next')".into(),
        Action::Previous => "window.__byco?.command('previous')".into(),
        Action::Seek(to) => format!("window.__byco?.seek({to:.2})"),
        Action::Volume(to) => format!("window.__byco?.volume({to:.0})"),
    });
}

/// The page calls this when the song, position, volume or play state changes.
#[tauri::command(async)]
pub fn now_playing(state: State<Integrations>, market: State<crate::market::Market>, now: Now) {
    let now = now.tidy();
    market.tell(&now);
    if let Some(s) = &*state.server.lock().unwrap() {
        s.publish(&now);
    }
    if let Some(d) = &*state.discord.lock().unwrap() {
        let _ = d.send(now.clone());
    }
    *state.now.lock().unwrap() = now;
}

#[tauri::command(async)]
pub fn notify_song(app: AppHandle, title: String, artist: String) -> Result<()> {
    // No need to announce a song in the window you're looking at.
    if app.get_webview_window("main").is_some_and(|w| w.is_focused().unwrap_or(false)) {
        return Ok(());
    }
    let fit = |s: String| s.chars().filter(|c| !c.is_control()).take(200).collect::<String>();
    app.notification().builder().title(fit(title)).body(fit(artist)).silent().show().map_err(|e| e.to_string())
}

// The local server: OBS overlay, phone remote, Stream Deck and scripts.

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Address {
    port: u16,
    key: String,
    /// This PC's address on the network, if phones are allowed.
    network: Option<String>,
    /// A QR code of the remote's address: rows of dark and light squares.
    code: Vec<Vec<bool>>,
}

/// A QR code as rows of dark and light squares, with as few as it can so a phone reads it easily.
fn squares(text: &str) -> Option<Vec<Vec<bool>>> {
    let code = qrcode::QrCode::with_error_correction_level(text, qrcode::EcLevel::L).ok()?;
    let width = code.width();
    Some(code.to_colors().chunks(width).map(|row| row.iter().map(|c| *c == qrcode::Color::Dark).collect()).collect())
}

/// Draws the link to a shared playlist.
#[tauri::command]
pub fn qr_code(text: &str) -> Result<Vec<Vec<bool>>> {
    if text.len() > 1000 {
        return Err("That’s too long for a QR code".into());
    }
    squares(text).ok_or_else(|| "Couldn’t draw the QR code".into())
}

#[tauri::command(async)]
pub fn server_start(app: AppHandle, state: State<Integrations>, port: u16, network: bool) -> Result<Address> {
    let key = match read("server-key") {
        Some(k) => k,
        None => {
            let k = random()?;
            write("server-key", &k)?;
            k
        }
    };
    let mut slot = state.server.lock().unwrap();
    // The old one has to let go of the port first.
    if slot.take().is_some() {
        std::thread::sleep(Duration::from_millis(150));
    }
    let remote = app.clone();
    let server = Server::start(port, network, key.clone(), move |a| act(&remote, a))
        .map_err(|_| format!("Port {port} is already in use. Try another number"))?;
    server.publish(&state.now.lock().unwrap());
    *slot = Some(server);
    let network = network.then(own_address).flatten();
    let code = network.as_ref().and_then(|ip| squares(&format!("http://{ip}:{port}/remote?key={key}")));
    Ok(Address { port, key, network, code: code.unwrap_or_default() })
}

/// Which of this PC's addresses faces the network. Connecting UDP sends nothing.
fn own_address() -> Option<String> {
    let s = UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("192.0.2.1:9").ok()?;
    Some(s.local_addr().ok()?.ip().to_string())
}

#[tauri::command(async)]
pub fn server_stop(state: State<Integrations>, new_key: bool) {
    state.server.lock().unwrap().take();
    if new_key {
        forget("server-key");
    }
}

// Discord.

#[cfg(windows)]
fn open_discord() -> Option<std::fs::File> {
    (0..10).find_map(|n| {
        std::fs::OpenOptions::new().read(true).write(true).open(format!(r"\\.\pipe\discord-ipc-{n}")).ok()
    })
}
/// Discord itself, or its Flatpak or Snap.
#[cfg(unix)]
fn open_discord() -> Option<std::fs::File> {
    let run = std::path::PathBuf::from(std::env::var_os("XDG_RUNTIME_DIR")?);
    ["", "app/com.discordapp.Discord", "snap.discord"].iter().find_map(|at| {
        (0..10).find_map(|n| {
            let socket = std::os::unix::net::UnixStream::connect(run.join(at).join(format!("discord-ipc-{n}"))).ok()?;
            Some(std::os::fd::OwnedFd::from(socket).into())
        })
    })
}

/// Shows songs under the given Discord application, or stops when `app_id` is empty.
#[tauri::command(async)]
pub fn discord_set(state: State<Integrations>, app_id: String) -> Result<()> {
    let mut slot = state.discord.lock().unwrap();
    *slot = None;
    let problem = state.discord_problem.clone();
    problem.lock().unwrap().clear();
    if app_id.is_empty() {
        return Ok(());
    }
    if !(17..=20).contains(&app_id.len()) || !app_id.bytes().all(|b| b.is_ascii_digit()) {
        return Err("An Application ID is 17 to 20 digits".into());
    }
    let (tell, songs) = channel::<Now>();
    let _ = tell.send(state.now.lock().unwrap().clone());
    *slot = Some(tell);
    std::thread::spawn(move || {
        let mut pipe = None;
        let mut count = 0;
        while let Ok(mut now) = songs.recv() {
            // Discord allows five updates in 20 seconds, so skip to the newest.
            std::thread::sleep(Duration::from_millis(1200));
            while let Ok(newer) = songs.try_recv() {
                now = newer;
            }
            let result = (|| {
                if pipe.is_none() {
                    let mut p = open_discord().ok_or("Discord isn’t running on this PC")?;
                    discord::connect(&mut p, &app_id)?;
                    pipe = Some(p);
                }
                count += 1;
                discord::show(pipe.as_mut().unwrap(), &now, std::process::id(), count)
            })();
            if result.is_err() {
                pipe = None;
            }
            *problem.lock().unwrap() = result.err().unwrap_or_default();
            std::thread::sleep(Duration::from_millis(2800));
        }
        // Closing the pipe makes Discord clear the activity.
    });
    Ok(())
}

#[tauri::command]
pub fn discord_problem(state: State<Integrations>) -> String {
    state.discord_problem.lock().unwrap().clone()
}

// Last.fm and ListenBrainz.

pub fn web() -> ureq::Agent {
    ureq::Agent::config_builder()
        .https_only(true)
        .timeout_global(Some(Duration::from_secs(15)))
        .http_status_as_error(false)
        .user_agent(concat!("Tunepane/", env!("CARGO_PKG_VERSION")))
        // The computer's own certificates, so it works behind antivirus and company networks too.
        .tls_config(
            ureq::tls::TlsConfig::builder()
                .provider(ureq::tls::TlsProvider::NativeTls)
                .root_certs(ureq::tls::RootCerts::PlatformVerifier)
                .build(),
        )
        .build()
        .into()
}

pub fn offline(e: ureq::Error) -> String {
    format!("Couldn’t connect: {e}")
}

fn lastfm(mut params: BTreeMap<&str, String>, secret: &str) -> Result<serde_json::Value> {
    scrobble::sign(&mut params, secret);
    let reply: serde_json::Value = web()
        .post("https://ws.audioscrobbler.com/2.0/")
        .send_form(params.iter().map(|(k, v)| (*k, v.as_str())))
        .and_then(|mut r| r.body_mut().read_json())
        .map_err(offline)?;
    match reply["message"].as_str() {
        Some(m) if reply["error"].is_number() => Err(format!("Last.fm said: {m}")),
        _ => Ok(reply),
    }
}

#[derive(Serialize)]
pub struct Accounts {
    listenbrainz: bool,
    lastfm: bool,
}

/// Only whether they're connected. The page can't read the secrets themselves.
#[tauri::command(async)]
pub fn accounts() -> Accounts {
    Accounts { listenbrainz: read("listenbrainz").is_some(), lastfm: read("lastfm-session").is_some() }
}

/// Checks the token with ListenBrainz before keeping it. Returns the user's name there.
#[tauri::command(async)]
pub fn listenbrainz_connect(token: String) -> Result<String> {
    let token = token.trim();
    if token.is_empty() || token.len() > 100 || !token.bytes().all(|b| b.is_ascii_graphic()) {
        return Err("Paste the user token from your ListenBrainz settings".into());
    }
    let reply: serde_json::Value = web()
        .get("https://api.listenbrainz.org/1/validate-token")
        .header("Authorization", &format!("Token {token}"))
        .call()
        .and_then(|mut r| r.body_mut().read_json())
        .map_err(offline)?;
    if reply["valid"] != true {
        return Err("ListenBrainz doesn’t recognise that token".into());
    }
    write("listenbrainz", token)?;
    Ok(reply["user_name"].as_str().unwrap_or("your account").into())
}

/// Step one: opens last.fm in the browser, where the user allows Tunepane. No password is asked for here.
#[tauri::command(async)]
pub fn lastfm_begin(app: AppHandle, state: State<Integrations>, key: String, shared_secret: String) -> Result<()> {
    let ok = |s: &str| s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit());
    let (key, shared_secret) = (key.trim().to_owned(), shared_secret.trim().to_owned());
    if !ok(&key) || !ok(&shared_secret) {
        return Err("The API key and shared secret are each 32 letters and numbers".into());
    }
    let reply = lastfm(BTreeMap::from([("method", "auth.getToken".into()), ("api_key", key.clone())]), &shared_secret)?;
    let token = reply["token"].as_str().ok_or("Last.fm sent an unexpected answer")?.to_owned();
    write("lastfm-secret", &shared_secret)?;
    let address = url::Url::parse_with_params("https://www.last.fm/api/auth/", [("api_key", &key), ("token", &token)])
        .map_err(|e| e.to_string())?;
    app.opener().open_url(address.as_str(), None::<&str>).map_err(|e| e.to_string())?;
    *state.lastfm_waiting.lock().unwrap() = Some((key, token));
    Ok(())
}

/// Step two, once they've allowed it. Returns their name on Last.fm.
#[tauri::command(async)]
pub fn lastfm_finish(state: State<Integrations>) -> Result<String> {
    let (key, token) = state.lastfm_waiting.lock().unwrap().clone().ok_or("Start by opening Last.fm")?;
    let secret = read("lastfm-secret").ok_or("Start by opening Last.fm")?;
    let reply = lastfm(BTreeMap::from([("method", "auth.getSession".into()), ("api_key", key.clone()), ("token", token)]), &secret)?;
    let session = reply["session"]["key"].as_str().ok_or("Last.fm sent an unexpected answer")?;
    write("lastfm-key", &key)?;
    write("lastfm-session", session)?;
    state.lastfm_waiting.lock().unwrap().take();
    Ok(reply["session"]["name"].as_str().unwrap_or("your account").into())
}

#[tauri::command(async)]
pub fn account_forget(service: String) {
    let names: &[&str] = match service.as_str() {
        "listenbrainz" => &["listenbrainz"],
        "lastfm" => &["lastfm-key", "lastfm-secret", "lastfm-session"],
        _ => &[],
    };
    names.iter().for_each(|n| forget(n));
}

/// Sends a song to one service. `done` is false while it plays, true once it counts.
#[tauri::command(async)]
pub fn listened(service: String, listen: Listen, done: bool) -> Result<()> {
    if listen.title.is_empty() || listen.artist.is_empty() {
        return Ok(());
    }
    match service.as_str() {
        "listenbrainz" => {
            let token = read("listenbrainz").ok_or("Not connected")?;
            let status = web()
                .post("https://api.listenbrainz.org/1/submit-listens")
                .header("Authorization", &format!("Token {token}"))
                .send_json(scrobble::listenbrainz(&listen, done))
                .map_err(offline)?
                .status();
            match status.as_u16() {
                200 => Ok(()),
                401 => Err("ListenBrainz no longer accepts your token. Connect again".into()),
                n => Err(format!("ListenBrainz answered with error {n}")),
            }
        }
        "lastfm" => {
            let (Some(key), Some(secret), Some(session)) = (read("lastfm-key"), read("lastfm-secret"), read("lastfm-session")) else {
                return Err("Not connected".into());
            };
            lastfm(scrobble::lastfm(&listen, done, &key, &session), &secret).map(drop)
        }
        _ => Err("Unknown service".into()),
    }
}

// Shortcuts that work in every app.

#[derive(Deserialize)]
pub struct Shortcut {
    keys: String,
    action: String,
}

/// Replaces all shortcuts. Returns the ones another app already uses, or that aren't valid.
#[tauri::command(async)]
pub fn shortcuts_set(app: AppHandle, shortcuts: Vec<Shortcut>) -> Vec<String> {
    let all = app.global_shortcut();
    let _ = all.unregister_all();
    let mut refused = Vec::new();
    for s in shortcuts.into_iter().take(12).filter(|s| !s.keys.trim().is_empty()) {
        // A bare letter would stop it from being typed anywhere.
        let safe = s.keys.contains('+');
        let action = s.action;
        let done = safe
            && all
                .on_shortcut(s.keys.as_str(), move |app, _, e| {
                    if e.state != ShortcutState::Pressed {
                        return;
                    }
                    match action.as_str() {
                        "toggle" => act(app, Action::Toggle),
                        "next" => act(app, Action::Next),
                        "previous" => act(app, Action::Previous),
                        "show" => crate::show(app),
                        "mini" => {
                            if let Some(w) = app.get_webview_window("main") {
                                let _ = w.eval("window.__byco?.mini()");
                            }
                        }
                        _ => {}
                    }
                })
                .is_ok();
        if !done {
            refused.push(s.keys);
        }
    }
    refused
}
