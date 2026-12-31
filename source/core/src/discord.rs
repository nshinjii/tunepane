//! Discord's local connection: a pipe to the Discord app on this PC. Nothing goes online
//! from here; Discord shows the activity on the user's own profile.
use crate::now::Now;
use serde_json::{json, Value};
use std::io::{self, Read, Write};

fn send(pipe: &mut impl Write, op: u32, body: &Value) -> io::Result<()> {
    let text = body.to_string();
    let mut frame = Vec::with_capacity(8 + text.len());
    frame.extend(op.to_le_bytes());
    frame.extend((text.len() as u32).to_le_bytes());
    frame.extend(text.as_bytes());
    pipe.write_all(&frame)
}

fn receive(pipe: &mut impl Read) -> io::Result<(u32, Value)> {
    let mut head = [0; 8];
    pipe.read_exact(&mut head)?;
    let op = u32::from_le_bytes(head[..4].try_into().unwrap());
    let size = u32::from_le_bytes(head[4..].try_into().unwrap()) as usize;
    if size > 64 * 1024 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut body = vec![0; size];
    pipe.read_exact(&mut body)?;
    Ok((op, serde_json::from_slice(&body).unwrap_or_default()))
}

/// An error Discord sent, in its own words.
fn check((op, reply): (u32, Value)) -> Result<(), String> {
    if op == 2 || reply["evt"] == "ERROR" {
        let message = reply["message"].as_str().or(reply["data"]["message"].as_str());
        return Err(format!("Discord said: {}", message.unwrap_or("connection closed")));
    }
    Ok(())
}

pub fn connect(pipe: &mut (impl Read + Write), app: &str) -> Result<(), String> {
    send(pipe, 0, &json!({ "v": 1, "client_id": app })).map_err(|e| e.to_string())?;
    check(receive(pipe).map_err(|e| e.to_string())?)
}

/// Shows a song, or nothing while paused.
pub fn show(pipe: &mut (impl Read + Write), now: &Now, process: u32, count: u64) -> Result<(), String> {
    let request = json!({
        "cmd": "SET_ACTIVITY",
        "nonce": count.to_string(),
        "args": { "pid": process, "activity": activity(now) },
    });
    send(pipe, 1, &request).map_err(|e| e.to_string())?;
    check(receive(pipe).map_err(|e| e.to_string())?)
}

fn activity(now: &Now) -> Value {
    if !now.playing || now.title.is_empty() {
        return Value::Null;
    }
    // Discord refuses texts under 2 or over 128 characters.
    let fit = |s: &str| format!("{:<2}", s.chars().take(120).collect::<String>());
    let start = now.at as i64 - (now.position * 1000.0) as i64;
    let mut a = json!({ "type": 2, "details": fit(&now.title), "timestamps": { "start": start } });
    if !now.artist.is_empty() {
        a["state"] = fit(&now.artist).into();
    }
    if now.duration > 0.0 {
        a["timestamps"]["end"] = (start + (now.duration * 1000.0) as i64).into();
    }
    if !now.art.is_empty() && now.art.len() <= 256 {
        a["assets"] = json!({ "large_image": now.art });
        if !now.album.is_empty() {
            a["assets"]["large_text"] = fit(&now.album).into();
        }
    }
    if !now.id.is_empty() {
        a["buttons"] = json!([{ "label": "Listen on YouTube Music", "url": format!("https://music.youtube.com/watch?v={}", now.id) }]);
    }
    a
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Answers with `replies` and remembers what it was sent.
    struct Fake {
        replies: io::Cursor<Vec<u8>>,
        sent: Vec<u8>,
    }
    impl Fake {
        fn new(replies: &[(u32, Value)]) -> Self {
            let mut all = Vec::new();
            replies.iter().for_each(|(op, v)| send(&mut all, *op, v).unwrap());
            Self { replies: io::Cursor::new(all), sent: Vec::new() }
        }
    }
    impl Read for Fake {
        fn read(&mut self, b: &mut [u8]) -> io::Result<usize> {
            self.replies.read(b)
        }
    }
    impl Write for Fake {
        fn write(&mut self, b: &[u8]) -> io::Result<usize> {
            self.sent.write(b)
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn talks_to_discord() {
        let mut pipe = Fake::new(&[(1, json!({ "evt": "READY" })), (1, json!({ "evt": null }))]);
        connect(&mut pipe, "123").unwrap();
        let now = Now { title: "A".into(), artist: "B".into(), playing: true, position: 10.0, duration: 60.0, at: 100_000, ..Default::default() };
        show(&mut pipe, &now, 7, 1).unwrap();
        let mut sent = io::Cursor::new(pipe.sent);
        assert_eq!(receive(&mut sent).unwrap(), (0, json!({ "v": 1, "client_id": "123" })));
        let a = &receive(&mut sent).unwrap().1["args"]["activity"];
        assert_eq!((a["details"].as_str(), a["state"].as_str()), (Some("A "), Some("B ")));
        assert_eq!(a["timestamps"], json!({ "start": 90_000, "end": 150_000 }));
        assert_eq!(activity(&Now { playing: false, ..now }), Value::Null);
    }

    #[test]
    fn passes_on_errors() {
        let mut pipe = Fake::new(&[(2, json!({ "code": 4000, "message": "Invalid Client ID" }))]);
        assert_eq!(connect(&mut pipe, "x").unwrap_err(), "Discord said: Invalid Client ID");
    }
}
