//! Files that can't be made again, such as your playlists. The one before is always kept beside the new one.
use serde_json::Value;
use std::{fs, io, path::Path};

const MOST: usize = 64 * 1024 * 1024;

/// Null if there's no file yet. An error if there is one but neither it nor the copy can be read.
pub fn read(path: &Path) -> Result<Value, String> {
    let load = |p: &Path| -> io::Result<Value> { Ok(serde_json::from_slice(&fs::read(p)?)?) };
    let old = path.with_extension("old.json");
    match load(path) {
        Ok(v) => Ok(v),
        Err(e) if e.kind() == io::ErrorKind::NotFound && !old.exists() => Ok(Value::Null),
        Err(e) => load(&old).map_err(|_| format!("Couldn’t read your playlists, so they can’t be changed: {e}")),
    }
}

pub fn write(path: &Path, value: &Value) -> Result<(), String> {
    let bytes = serde_json::to_vec(value).map_err(|e| e.to_string())?;
    if bytes.len() > MOST {
        return Err("Your playlists take up too much space to save".into());
    }
    let save = || -> io::Result<()> {
        if let Some(folder) = path.parent() {
            fs::create_dir_all(folder)?;
        }
        let new = path.with_extension("new.json");
        fs::write(&new, bytes)?;
        // Only a good one is worth keeping as the copy.
        if fs::read(path).is_ok_and(|b| serde_json::from_slice::<Value>(&b).is_ok()) {
            fs::rename(path, path.with_extension("old.json"))?;
        }
        fs::rename(new, path)
    };
    save().map_err(|e| format!("Couldn’t save your playlists: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn playlists_survive_a_damaged_file() {
        let folder = std::env::temp_dir().join(format!("tunepane-keep-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        let path = folder.join("playlists.json");
        assert_eq!(read(&path).unwrap(), Value::Null, "nothing saved yet");
        write(&path, &json!({"lists": [1]})).unwrap();
        write(&path, &json!({"lists": [1, 2]})).unwrap();
        assert_eq!(read(&path).unwrap(), json!({"lists": [1, 2]}));
        fs::write(&path, b"{\"lists\": [1,").unwrap();
        assert_eq!(read(&path).unwrap(), json!({"lists": [1]}), "the copy from before");
        write(&path, &json!({"lists": [3]})).unwrap();
        fs::write(&path, b"").unwrap();
        assert_eq!(read(&path).unwrap(), json!({"lists": [1]}), "a damaged file never replaces the copy");
        fs::write(path.with_extension("old.json"), b"x").unwrap();
        assert!(read(&path).is_err(), "never mistaken for empty");
        fs::remove_dir_all(folder).unwrap();
    }
}
