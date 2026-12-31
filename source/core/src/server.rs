//! A small web server for OBS, Stream Deck, scripts and a phone remote. It's off unless the
//! user switches it on, listens only on this PC unless they allow their network, and every
//! request needs the key.
use crate::now::Now;
use std::{
    collections::HashMap,
    io::{self, Read, Write},
    net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc::{channel, RecvTimeoutError, Sender},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};
use tungstenite::{handshake::derive_accept_key, protocol::Role, Message, WebSocket};

const OVERLAY: &str = include_str!("../web/overlay.html");
const REMOTE: &str = include_str!("../web/remote.html");
const MAX_CONNECTIONS: usize = 24;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Action {
    Play,
    Pause,
    Toggle,
    Next,
    Previous,
    Seek(f64),
    Volume(f64),
}

struct Shared {
    key: String,
    now: Mutex<String>,
    listeners: Mutex<Vec<Sender<String>>>,
    act: Box<dyn Fn(Action) + Send + Sync>,
    stopped: AtomicBool,
    connections: AtomicUsize,
}

pub struct Server {
    shared: Arc<Shared>,
    pub port: u16,
}

impl Server {
    pub fn start(port: u16, network: bool, key: String, act: impl Fn(Action) + Send + Sync + 'static) -> io::Result<Self> {
        let host = if network { Ipv4Addr::UNSPECIFIED } else { Ipv4Addr::LOCALHOST };
        let listener = TcpListener::bind((host, port))?;
        let port = listener.local_addr()?.port();
        let shared = Arc::new(Shared {
            key,
            now: Mutex::new(serde_json::to_string(&Now::default())?),
            listeners: Mutex::default(),
            act: Box::new(act),
            stopped: AtomicBool::new(false),
            connections: AtomicUsize::new(0),
        });
        let s = shared.clone();
        thread::spawn(move || {
            for stream in listener.incoming() {
                if s.stopped.load(Ordering::Relaxed) {
                    return;
                }
                let Ok(stream) = stream else { continue };
                if s.connections.load(Ordering::Relaxed) >= MAX_CONNECTIONS {
                    continue;
                }
                s.connections.fetch_add(1, Ordering::Relaxed);
                let s = s.clone();
                thread::spawn(move || {
                    let _ = serve(&s, stream);
                    s.connections.fetch_sub(1, Ordering::Relaxed);
                });
            }
        });
        Ok(Self { shared, port })
    }

    pub fn publish(&self, now: &Now) {
        let Ok(text) = serde_json::to_string(now) else { return };
        *self.shared.now.lock().unwrap() = text.clone();
        self.shared.listeners.lock().unwrap().retain(|l| l.send(text.clone()).is_ok());
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.shared.stopped.store(true, Ordering::Relaxed);
        self.shared.listeners.lock().unwrap().clear();
        // Wakes the thread that's waiting for a connection, so it can stop.
        let _ = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, self.port)), Duration::from_millis(500));
    }
}

struct Request {
    method: String,
    path: String,
    query: HashMap<String, String>,
    headers: HashMap<String, String>,
}

fn read_request(stream: &mut TcpStream) -> Option<Request> {
    let mut data = Vec::new();
    let mut part = [0; 1024];
    while !data.windows(4).any(|w| w == b"\r\n\r\n") {
        let n = stream.read(&mut part).ok().filter(|n| *n > 0)?;
        data.extend(&part[..n]);
        if data.len() > 8192 {
            return None;
        }
    }
    let text = String::from_utf8_lossy(&data);
    let mut lines = text.split("\r\n");
    let mut first = lines.next()?.split(' ');
    let (method, target) = (first.next()?.to_owned(), first.next()?);
    let url = url::Url::parse("http://byco").ok()?.join(target).ok()?;
    Some(Request {
        method,
        path: url.path().to_owned(),
        query: url.query_pairs().into_owned().collect(),
        headers: lines
            .filter_map(|l| l.split_once(':'))
            .map(|(k, v)| (k.trim().to_ascii_lowercase(), v.trim().to_owned()))
            .collect(),
    })
}

/// Takes the same time whether the first or last letter is wrong.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |d, (x, y)| d | (x ^ y)) == 0
}

fn serve(s: &Shared, mut stream: TcpStream) -> io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    stream.set_write_timeout(Some(Duration::from_secs(5)))?;
    let Some(r) = read_request(&mut stream) else { return Ok(()) };
    let given = r.query.get("key").map(String::as_str)
        .or(r.headers.get("authorization").and_then(|h| h.strip_prefix("Bearer ")))
        .unwrap_or("");
    if !same(given, &s.key) {
        thread::sleep(Duration::from_millis(300));
        return answer(&mut stream, "401 Unauthorized", "text/plain", "This needs the key from Tunepane. Copy the whole address again.");
    }
    if r.method != "GET" && r.method != "POST" {
        return answer(&mut stream, "405 Method Not Allowed", "text/plain", "");
    }
    let number = || r.query.get("to").and_then(|t| t.parse::<f64>().ok()).filter(|n| n.is_finite());
    let action = match r.path.as_str() {
        "/overlay" => return answer(&mut stream, "200 OK", "text/html; charset=utf-8", OVERLAY),
        "/remote" => return answer(&mut stream, "200 OK", "text/html; charset=utf-8", REMOTE),
        "/ws" => return socket(s, stream, &r),
        "/api/now" => {
            let now = s.now.lock().unwrap().clone();
            return answer(&mut stream, "200 OK", "application/json", &now);
        }
        "/api/play" => Some(Action::Play),
        "/api/pause" => Some(Action::Pause),
        "/api/toggle" => Some(Action::Toggle),
        "/api/next" => Some(Action::Next),
        "/api/previous" => Some(Action::Previous),
        "/api/seek" => number().map(|n| Action::Seek(n.max(0.0))),
        "/api/volume" => number().map(|n| Action::Volume(n.clamp(0.0, 100.0))),
        _ => return answer(&mut stream, "404 Not Found", "text/plain", "There’s nothing at this address."),
    };
    match action {
        Some(a) => {
            (s.act)(a);
            answer(&mut stream, "200 OK", "application/json", "{\"ok\":true}")
        }
        None => answer(&mut stream, "400 Bad Request", "text/plain", "Add a number, such as ?to=50"),
    }
}

fn answer(stream: &mut TcpStream, status: &str, kind: &str, body: &str) -> io::Result<()> {
    // Pages may only talk back to this server, and the key never leaves in a referrer.
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\n\
         Referrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'; \
         style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src https:; connect-src 'self' ws:; frame-ancestors 'none'\r\n\r\n{body}",
        body.len()
    )
}

/// Sends every change, and takes the same actions as the web addresses.
fn socket(s: &Shared, mut stream: TcpStream, r: &Request) -> io::Result<()> {
    let Some(key) = r.headers.get("sec-websocket-key") else {
        return answer(&mut stream, "400 Bad Request", "text/plain", "This address is for WebSocket connections.");
    };
    write!(
        stream,
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {}\r\n\r\n",
        derive_accept_key(key.as_bytes())
    )?;
    let (tell, updates) = channel();
    let _ = tell.send(s.now.lock().unwrap().clone());
    s.listeners.lock().unwrap().push(tell);
    stream.set_read_timeout(Some(Duration::from_millis(60)))?;
    let limits = tungstenite::protocol::WebSocketConfig::default().max_message_size(Some(4096)).max_frame_size(Some(4096));
    let mut ws = WebSocket::from_raw_socket(stream, Role::Server, Some(limits));
    loop {
        match updates.recv_timeout(Duration::from_millis(120)) {
            Ok(text) => {
                if ws.send(Message::text(text)).is_err() {
                    return Ok(());
                }
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => {
                let _ = ws.close(None);
                return Ok(());
            }
        }
        match ws.read() {
            Ok(Message::Text(text)) => {
                if let Some(a) = parse_action(&text) {
                    (s.act)(a);
                }
            }
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut) => {}
            Err(_) => return Ok(()),
        }
    }
}

fn parse_action(text: &str) -> Option<Action> {
    let v: serde_json::Value = serde_json::from_str(text).ok()?;
    let to = v["to"].as_f64().filter(|n| n.is_finite());
    match v["action"].as_str()? {
        "play" => Some(Action::Play),
        "pause" => Some(Action::Pause),
        "toggle" => Some(Action::Toggle),
        "next" => Some(Action::Next),
        "previous" => Some(Action::Previous),
        "seek" => to.map(|n| Action::Seek(n.max(0.0))),
        "volume" => to.map(|n| Action::Volume(n.clamp(0.0, 100.0))),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::Receiver;

    fn start() -> (Server, Receiver<Action>) {
        let (tx, rx) = channel();
        let tx = Mutex::new(tx);
        let s = Server::start(0, false, "secret".into(), move |a| {
            let _ = tx.lock().unwrap().send(a);
        }).unwrap();
        (s, rx)
    }
    fn get(s: &Server, path: &str) -> String {
        let mut c = TcpStream::connect((Ipv4Addr::LOCALHOST, s.port)).unwrap();
        write!(c, "GET {path} HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
        let mut out = String::new();
        c.read_to_string(&mut out).unwrap();
        out
    }

    #[test]
    fn needs_the_key_and_takes_actions() {
        let (s, acts) = start();
        for bad in ["/api/next", "/api/next?key=", "/api/next?key=secreT", "/overlay", "/ws"] {
            assert!(get(&s, bad).starts_with("HTTP/1.1 401"), "{bad}");
        }
        assert!(acts.try_recv().is_err());
        s.publish(&Now { title: "Song".into(), ..Default::default() });
        assert!(get(&s, "/api/now?key=secret").contains("\"title\":\"Song\""));
        get(&s, "/api/next?key=secret");
        get(&s, "/api/volume?key=secret&to=900");
        assert_eq!((acts.recv().unwrap(), acts.recv().unwrap()), (Action::Next, Action::Volume(100.0)));
        assert!(get(&s, "/api/seek?key=secret&to=NaN").starts_with("HTTP/1.1 400"));
        assert!(get(&s, "/../etc?key=secret").starts_with("HTTP/1.1 404"));
        assert!(get(&s, "/remote?key=secret").contains("<title>"));
    }

    #[test]
    fn web_sockets_follow_the_music_and_stop_with_the_server() {
        let (s, acts) = start();
        let (mut ws, _) = tungstenite::connect(format!("ws://127.0.0.1:{}/ws?key=secret", s.port)).unwrap();
        assert!(ws.read().unwrap().to_text().unwrap().contains("\"title\":\"\""));
        s.publish(&Now { title: "Next one".into(), ..Default::default() });
        assert!(ws.read().unwrap().to_text().unwrap().contains("Next one"));
        ws.send(Message::text(r#"{"action":"seek","to":12.5}"#)).unwrap();
        assert_eq!(acts.recv_timeout(Duration::from_secs(3)).unwrap(), Action::Seek(12.5));
        let port = s.port;
        drop(s);
        while ws.read().is_ok() {}
        thread::sleep(Duration::from_millis(100));
        assert!(TcpListener::bind((Ipv4Addr::LOCALHOST, port)).is_ok(), "the port is free again");
    }
}
