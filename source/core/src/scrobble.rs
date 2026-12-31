//! Requests for Last.fm and ListenBrainz. Only builds them; the app sends them.
use md5::{Digest, Md5};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Listen {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: f64,
    /// Unix time in seconds at which the song started.
    pub started: u64,
}

/// Last.fm's signature: every parameter in order, then the secret, hashed.
pub fn sign(params: &mut BTreeMap<&str, String>, secret: &str) {
    let text: String = params.iter().map(|(k, v)| format!("{k}{v}")).collect();
    let hash = Md5::digest(format!("{text}{secret}"));
    params.insert("api_sig", hash.iter().map(|b| format!("{b:02x}")).collect());
    params.insert("format", "json".into());
}

/// `done` is false for "playing now", true once it counts as listened to.
pub fn lastfm(l: &Listen, done: bool, key: &str, session: &str) -> BTreeMap<&'static str, String> {
    let mut p = BTreeMap::from([
        ("method", if done { "track.scrobble" } else { "track.updateNowPlaying" }.to_owned()),
        ("api_key", key.to_owned()),
        ("sk", session.to_owned()),
        ("artist", l.artist.clone()),
        ("track", l.title.clone()),
    ]);
    if !l.album.is_empty() {
        p.insert("album", l.album.clone());
    }
    if l.duration >= 1.0 {
        p.insert("duration", (l.duration as u64).to_string());
    }
    if done {
        p.insert("timestamp", l.started.to_string());
    }
    p
}

pub fn listenbrainz(l: &Listen, done: bool) -> Value {
    let mut info = json!({ "media_player": "Tunepane", "music_service": "music.youtube.com" });
    if l.duration >= 1.0 {
        info["duration_ms"] = ((l.duration * 1000.0) as u64).into();
    }
    let mut track = json!({ "artist_name": l.artist, "track_name": l.title, "additional_info": info });
    if !l.album.is_empty() {
        track["release_name"] = l.album.clone().into();
    }
    let mut item = json!({ "track_metadata": track });
    if done {
        item["listened_at"] = l.started.into();
    }
    json!({ "listen_type": if done { "single" } else { "playing_now" }, "payload": [item] })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_requests() {
        let l = Listen { title: "Song".into(), artist: "Band".into(), duration: 200.4, started: 1_700_000_000, ..Default::default() };
        let mut p = lastfm(&l, true, "KEY", "SESSION");
        sign(&mut p, "SECRET");
        // md5 of "api_keyKEYartistBandduration200methodtrack.scrobbleskSESSIONtimestamp1700000000trackSongSECRET"
        let expected = Md5::digest("api_keyKEYartistBandduration200methodtrack.scrobbleskSESSIONtimestamp1700000000trackSongSECRET");
        assert_eq!(p["api_sig"], expected.iter().map(|b| format!("{b:02x}")).collect::<String>());
        assert_eq!(p["format"], "json");
        let b = listenbrainz(&l, true);
        assert_eq!((b["listen_type"].as_str(), b["payload"][0]["listened_at"].as_u64()), (Some("single"), Some(1_700_000_000)));
        assert!(listenbrainz(&l, false)["payload"][0].get("listened_at").is_none());
    }
}
