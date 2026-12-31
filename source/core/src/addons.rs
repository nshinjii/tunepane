//! Plugins other people made. Each runs in a small JavaScript engine of its own, not in the
//! music page: it has no page, no internet, no files and no account. All it can reach is the
//! `tunepane` object below, and of that only what the user allowed.
use crate::{now::Now, server::Action, theme::is_id};
use rquickjs::{CatchResultExt, Context, Ctx, Function, Object, Runtime};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{
    sync::{
        mpsc::{channel, RecvTimeoutError, Sender},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

pub const MAX_BYTES: usize = 256 * 1024;
const MEMORY: usize = 8 * 1024 * 1024;
/// How long one reaction may take before the plugin is stopped.
const TIME: Duration = Duration::from_millis(250);

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Permission {
    /// Play, pause, skip, seek and volume.
    Control,
    Notify,
    /// Change how Tunepane looks.
    Look,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Addon {
    /// Files made while the app was called Byco still work.
    #[serde(alias = "bycoPlugin")]
    pub tunepane_plugin: u32,
    pub id: String,
    pub name: String,
    pub author: String,
    pub description: String,
    pub version: String,
    pub permissions: Vec<Permission>,
    pub options: Vec<Value>,
    pub css: String,
    pub code: String,
}

impl Addon {
    /// Reads a plugin file. Says what's wrong in words its user can act on.
    pub fn parse(text: &str) -> Result<Self, String> {
        if text.len() > MAX_BYTES {
            return Err("That plugin is too big. The limit is 256 KB".into());
        }
        let mut a: Self = serde_json::from_str(text).map_err(|_| "That isn’t a Tunepane plugin file, or it asks for something this version doesn’t know")?;
        match a.tunepane_plugin {
            0 => return Err("That isn’t a Tunepane plugin file".into()),
            1 => {}
            _ => return Err("That plugin needs a newer version of Tunepane".into()),
        }
        if !is_id(&a.id) || a.id.len() > 40 {
            return Err("That plugin has no usable id".into());
        }
        for (text, most) in [(&mut a.name, 40), (&mut a.author, 40), (&mut a.description, 200)] {
            *text = text.chars().filter(|c| !c.is_control()).take(most).collect::<String>().trim().into();
        }
        if a.name.is_empty() {
            return Err("That plugin has no name".into());
        }
        let numbers: Vec<_> = a.version.split('.').collect();
        if numbers.len() > 3 || !numbers.iter().all(|n| n.len() < 6 && n.parse::<u32>().is_ok()) {
            return Err("That plugin’s version isn’t written like 1.2.0".into());
        }
        a.permissions.dedup();
        if !a.css.is_empty() && !a.permissions.contains(&Permission::Look) {
            return Err("That plugin changes how Tunepane looks without saying so".into());
        }
        if a.options.len() > 20 || !a.options.iter().all(option_ok) {
            return Err("That plugin has settings Tunepane can’t show".into());
        }
        Ok(a)
    }
}

fn option_ok(o: &Value) -> bool {
    let word = |v: &Value| v.as_str().is_some_and(|s| !s.is_empty() && s.len() <= 80);
    let key = o["key"].as_str().is_some_and(|k| k.len() <= 40 && k.bytes().all(|b| b.is_ascii_alphanumeric()) && !k.is_empty());
    key && word(&o["label"])
        && o.get("when").is_none()
        && match o["type"].as_str() {
            Some("toggle") => o["default"].is_boolean(),
            Some("text") => o["default"].is_string(),
            Some("range") => ["min", "max", "step", "default"].iter().all(|k| o[*k].is_number()) && o.get("unit").is_none_or(Value::is_string),
            Some("select") => {
                o["default"].is_string()
                    && o["choices"].as_array().is_some_and(|c| !c.is_empty() && c.len() <= 40 && c.iter().all(|c| word(&c["label"]) && c["value"].is_string()))
            }
            _ => false,
        }
}

/// What a running plugin asks Tunepane to do.
#[derive(Debug, Clone, PartialEq)]
pub enum Effect {
    Act(Action),
    Status(String),
    Notify(String, String),
    Css(String),
    /// It broke or took too long, and has been stopped.
    Failed(String),
}

/// A running plugin. Dropping it stops it.
pub struct Running(Sender<Now>);

impl Running {
    pub fn tell(&self, now: &Now) {
        let _ = self.0.send(now.clone());
    }

    pub fn start(addon: Addon, options: Map<String, Value>, now: Now, on: impl Fn(Effect) + Send + 'static) -> Self {
        let (tell, songs) = channel::<Now>();
        thread::spawn(move || {
            let on: Arc<dyn Fn(Effect)> = Arc::new(on);
            if let Err(problem) = run(addon, options, now, songs, on.clone()) {
                on(Effect::Failed(problem));
            }
        });
        Self(tell)
    }
}

const SETUP: &str = r#"(host, options) => {
  const heard = {};
  let now = {};
  const need = (name) => { if (!host.may(name)) throw new Error(`it needs the "${name}" permission`); };
  const act = (what, to = 0) => { need('control'); host.act(what, Number(to)); };
  globalThis.tunepane = globalThis.byco = Object.freeze({
    get now() { return { ...now }; },
    option: (key) => options[key],
    on(what, f) {
      if (!['song', 'play', 'pause', 'second'].includes(what)) throw new Error(`there is no "${what}" event`);
      (heard[what] ??= []).push(f);
    },
    play: () => act('play'), pause: () => act('pause'), next: () => act('next'), previous: () => act('previous'),
    seek: (seconds) => act('seek', seconds), volume: (percent) => act('volume', percent),
    status: (text) => host.status(String(text)),
    notify: (title, text = '') => { need('notify'); host.notify(String(title), String(text)); },
    css: (text) => { need('look'); host.css(String(text)); },
  });
  return (what, state) => { now = JSON.parse(state); for (const f of heard[what] ?? []) f({ ...now }); };
}"#;

fn run(addon: Addon, options: Map<String, Value>, mut now: Now, songs: std::sync::mpsc::Receiver<Now>, on: Arc<dyn Fn(Effect)>) -> Result<(), String> {
    let words = |e: rquickjs::Error| e.to_string();
    let runtime = Runtime::new().map_err(words)?;
    runtime.set_memory_limit(MEMORY);
    runtime.set_max_stack_size(256 * 1024);
    let started = Arc::new(Mutex::new(Instant::now()));
    let clock = started.clone();
    runtime.set_interrupt_handler(Some(Box::new(move || clock.lock().unwrap().elapsed() > TIME)));
    let context = Context::full(&runtime).map_err(words)?;
    // Actions in the last ten seconds, so a plugin can't skip songs endlessly.
    let recent = Arc::new(Mutex::new(Vec::<Instant>::new()));

    context.with(|ctx| -> Result<(), String> {
        let say = |ctx: &Ctx, r: rquickjs::Result<()>| {
            r.catch(ctx).map_err(|e| {
                if started.lock().unwrap().elapsed() > TIME {
                    "it took too long".to_owned()
                } else {
                    let text = match &e {
                        rquickjs::CaughtError::Exception(x) => x.message().unwrap_or_default(),
                        e => e.to_string(),
                    };
                    text.chars().take(200).collect()
                }
            })
        };
        let host = (|| -> rquickjs::Result<Object> {
            let host = Object::new(ctx.clone())?;
            let allowed = addon.permissions.clone();
            host.set("may", Function::new(ctx.clone(), move |name: String| {
                serde_json::from_value::<Permission>(name.into()).is_ok_and(|p| allowed.contains(&p))
            }))?;
            let (o, times) = (on.clone(), recent.clone());
            host.set("act", Function::new(ctx.clone(), move |what: String, to: f64| {
                let to = if to.is_finite() { to } else { return };
                let mut times = times.lock().unwrap();
                times.retain(|t| t.elapsed() < Duration::from_secs(10));
                // Volume and seeking may be smooth; skipping may not be a machine gun.
                if times.len() >= if matches!(what.as_str(), "seek" | "volume") { 100 } else { 10 } {
                    return;
                }
                times.push(Instant::now());
                o(Effect::Act(match what.as_str() {
                    "play" => Action::Play,
                    "pause" => Action::Pause,
                    "next" => Action::Next,
                    "previous" => Action::Previous,
                    "seek" => Action::Seek(to.max(0.0)),
                    _ => Action::Volume(to.clamp(0.0, 100.0)),
                }));
            }))?;
            let short = |s: String, most| s.chars().filter(|c| !c.is_control()).take(most).collect::<String>();
            let o = on.clone();
            host.set("status", Function::new(ctx.clone(), move |s: String| o(Effect::Status(short(s, 200)))))?;
            let (o, last) = (on.clone(), Mutex::new(None::<Instant>));
            host.set("notify", Function::new(ctx.clone(), move |t: String, s: String| {
                let mut last = last.lock().unwrap();
                if last.is_none_or(|l| l.elapsed() > Duration::from_secs(5)) {
                    *last = Some(Instant::now());
                    o(Effect::Notify(short(t, 100), short(s, 200)));
                }
            }))?;
            let o = on.clone();
            host.set("css", Function::new(ctx.clone(), move |s: String| {
                if s.len() <= 20_000 {
                    o(Effect::Css(s));
                }
            }))?;
            Ok(host)
        })().map_err(words)?;
        let parsed = ctx.json_parse(Value::Object(options).to_string()).map_err(words)?;
        let setup: Function = ctx.eval(SETUP).map_err(words)?;
        let send: Function = setup.call((host, parsed)).map_err(words)?;

        let tell = |what: &str, now: &Now| -> Result<(), String> {
            *started.lock().unwrap() = Instant::now();
            let state = serde_json::to_string(now).unwrap_or_else(|_| "{}".into());
            say(&ctx, send.call::<_, ()>((what, state)))?;
            // Promises the plugin made. Each may start more, so this counts towards its time.
            while ctx.execute_pending_job() {
                if started.lock().unwrap().elapsed() > TIME {
                    return Err("it took too long".into());
                }
            }
            Ok(())
        };
        tell("", &now)?;
        *started.lock().unwrap() = Instant::now();
        // Names nothing here, so an error message can't point at Tunepane's own files.
        say(&ctx, ctx.eval::<(), _>(format!("(() => {{ 'use strict';\n{}\n}})()", addon.code)))?;
        if !now.id.is_empty() {
            tell("song", &now)?;
            tell(if now.playing { "play" } else { "pause" }, &now)?;
        }
        let mut second = Instant::now();
        loop {
            let news = if now.playing {
                match songs.recv_timeout(Duration::from_secs(1).saturating_sub(second.elapsed())) {
                    Ok(n) => Some(n),
                    Err(RecvTimeoutError::Timeout) => None,
                    Err(RecvTimeoutError::Disconnected) => return Ok(()),
                }
            } else {
                match songs.recv() {
                    Ok(n) => Some(n),
                    Err(_) => return Ok(()),
                }
            };
            match news {
                Some(new) => {
                    let old = std::mem::replace(&mut now, new);
                    if now.id != old.id {
                        tell("song", &now)?;
                    }
                    if now.playing != old.playing {
                        second = Instant::now();
                        tell(if now.playing { "play" } else { "pause" }, &now)?;
                    }
                }
                None => {
                    now.position += second.elapsed().as_secs_f64();
                    second = Instant::now();
                    tell("second", &now)?;
                }
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::Receiver;

    fn file(permissions: &str, code: &str) -> String {
        format!(r#"{{"tunepanePlugin":1,"id":"t","name":"T","version":"1.0","permissions":{permissions},"code":{}}}"#, Value::from(code))
    }
    fn go(permissions: &str, code: &str, options: Value) -> (Running, Receiver<Effect>) {
        let (tx, rx) = channel();
        let now = Now { id: "a".into(), title: "One".into(), playing: true, ..Default::default() };
        let Value::Object(options) = options else { panic!() };
        (Running::start(Addon::parse(&file(permissions, code)).unwrap(), options, now, move |e| {
            let _ = tx.send(e);
        }), rx)
    }
    fn next(rx: &Receiver<Effect>) -> Effect {
        rx.recv_timeout(Duration::from_secs(3)).unwrap()
    }

    #[test]
    fn reacts_to_music_with_its_options() {
        let (run, rx) = go(r#"["control","notify"]"#, "tunepane.on('song', (s) => { tunepane.status(tunepane.option('hi') + s.title); tunepane.volume(500); tunepane.notify('New', s.title); }); tunepane.on('second', () => tunepane.next());", serde_json::json!({ "hi": "Hi " }));
        assert_eq!(next(&rx), Effect::Status("Hi One".into()));
        assert_eq!(next(&rx), Effect::Act(Action::Volume(100.0)));
        assert_eq!(next(&rx), Effect::Notify("New".into(), "One".into()));
        assert_eq!(next(&rx), Effect::Act(Action::Next));
        run.tell(&Now { id: "b".into(), title: "Two".into(), playing: false, ..Default::default() });
        assert_eq!(next(&rx), Effect::Status("Hi Two".into()));
        drop(run);
        while rx.recv_timeout(Duration::from_secs(3)).is_ok() {}
        assert_eq!(rx.try_recv(), Err(std::sync::mpsc::TryRecvError::Disconnected), "its thread has ended");
    }

    #[test]
    fn cant_do_what_it_wasnt_allowed() {
        for (code, wanted) in [("tunepane.next()", "control"), ("tunepane.notify('x')", "notify"), ("tunepane.css('x')", "look")] {
            let Effect::Failed(why) = next(&go("[]", code, serde_json::json!({})).1) else { panic!("{code}") };
            assert!(why.contains(wanted), "{why}");
        }
    }

    #[test]
    fn plugins_from_when_it_was_called_byco_still_work() {
        let old = r#"{"bycoPlugin":1,"id":"a","name":"A","version":"1","code":"byco.status('hi')"}"#;
        let a = Addon::parse(old).unwrap();
        assert_eq!(a.tunepane_plugin, 1);
        assert!(Addon::parse(&serde_json::to_string(&a).unwrap()).is_ok());
        let (_run, rx) = go("[]", "byco.status('hi')", serde_json::json!({}));
        assert_eq!(next(&rx), Effect::Status("hi".into()));
    }

    #[test]
    fn has_nothing_from_a_browser_or_computer() {
        let names = "['fetch','XMLHttpRequest','WebSocket','window','document','localStorage','process','require','os','std','Worker','navigator','setTimeout','host']";
        let (_run, rx) = go("[]", &format!("tunepane.status({names}.filter((n) => typeof globalThis[n] !== 'undefined').join() || 'none'); import('./x.js').then(() => tunepane.status('loaded'), () => tunepane.status('refused'));"), serde_json::json!({}));
        assert_eq!(next(&rx), Effect::Status("none".into()));
        assert_eq!(next(&rx), Effect::Status("refused".into()));
    }

    #[test]
    fn is_stopped_when_it_hogs_time_or_memory() {
        for code in ["for (;;) {}", "const a = []; for (;;) a.push(new Array(1000).fill(7));", "const f = () => f() + 1; f();", "const f = () => Promise.resolve().then(f); f();", "try { for (;;) {} } finally { for (;;) {} }"] {
            let from = Instant::now();
            let (_run, rx) = go("[]", code, serde_json::json!({}));
            assert!(matches!(next(&rx), Effect::Failed(_)), "{code}");
            assert!(from.elapsed() < Duration::from_secs(2), "{code}");
        }
    }

    #[test]
    fn bad_files_are_refused() {
        for (text, wanted) in [
            ("{}", "isn’t a Tunepane plugin"),
            (r#"{"tunepanePlugin":2,"id":"a","name":"A","version":"1"}"#, "newer version"),
            (r#"{"tunepanePlugin":1,"id":"../a","name":"A","version":"1"}"#, "id"),
            (r#"{"tunepanePlugin":1,"id":"a","name":"A","version":"one"}"#, "1.2.0"),
            (r#"{"tunepanePlugin":1,"id":"a","name":"A","version":"1","css":"a{}"}"#, "without saying so"),
            (r#"{"tunepanePlugin":1,"id":"a","name":"A","version":"1","permissions":["files"]}"#, "doesn’t know"),
            (r#"{"tunepanePlugin":1,"id":"a","name":"A","version":"1","options":[{"key":"x","label":"X","type":"html"}]}"#, "settings"),
        ] {
            let e = Addon::parse(text).unwrap_err();
            assert!(e.contains(wanted), "{text}: {e}");
        }
    }
}
