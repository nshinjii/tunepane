//! Wallpaper files: pictures, and videos or GIFs. For pictures, the page has already shrunk and re-encoded them, which also removes
//! hidden details such as where a photo was taken.
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{collections::HashSet, fs, path::Path};

const MAX_BYTES: usize = 8 * 1024 * 1024;
const MAX_VIDEO: usize = 40 * 1024 * 1024;

/// Ids are always made by `save`, so this also keeps paths inside the folder.
pub fn is_id(s: &str) -> bool {
    s.len() == 16 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn save(dir: &Path, data: &str) -> Result<String, String> {
    if data.len() > MAX_BYTES / 3 * 4 + 4 {
        return Err("That picture is too large".into());
    }
    let bytes = STANDARD.decode(data).map_err(|_| "That picture couldn't be read")?;
    if !bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        return Err("That picture couldn't be read".into());
    }
    store(dir, &bytes, "jpg")
}

/// Accepts only MP4, WebM and GIF, whatever the file was called.
pub fn save_video(dir: &Path, bytes: &[u8]) -> Result<String, String> {
    if bytes.len() > MAX_VIDEO {
        return Err("That file is too big. The limit is 40 MB".into());
    }
    let known = bytes.starts_with(b"GIF8") || bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) || bytes.get(4..8) == Some(b"ftyp");
    if !known {
        return Err("Tunepane can use MP4, WebM and GIF files".into());
    }
    store(dir, bytes, "video")
}

pub fn load_video(dir: &Path, id: &str) -> Result<Vec<u8>, String> {
    if !is_id(id) {
        return Err("Unknown video".into());
    }
    fs::read(dir.join(format!("{id}.video"))).map_err(|_| "This backdrop's video file is missing".into())
}

fn store(dir: &Path, bytes: &[u8], kind: &str) -> Result<String, String> {
    // FNV-1a: the same file gets the same name, so it's stored once.
    let hash = bytes.iter().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| (h ^ u64::from(*b)).wrapping_mul(0x100_0000_01b3));
    let id = format!("{hash:016x}");
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    fs::write(dir.join(format!("{id}.{kind}")), bytes).map_err(|e| format!("Couldn't save the file: {e}"))?;
    Ok(id)
}

pub fn load(dir: &Path, id: &str) -> Result<String, String> {
    if !is_id(id) {
        return Err("Unknown picture".into());
    }
    fs::read(dir.join(format!("{id}.jpg")))
        .map(|b| STANDARD.encode(b))
        .map_err(|_| "This wallpaper's file is missing".into())
}

/// Removes files that no theme uses any more. Touches only files `save` could have made.
pub fn prune(dir: &Path, used: &HashSet<&str>) {
    let Ok(files) = fs::read_dir(dir) else { return };
    for path in files.flatten().map(|f| f.path()) {
        let id = path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
        if path.extension().is_some_and(|e| e == "jpg" || e == "video") && is_id(id) && !used.contains(id) {
            let _ = fs::remove_file(&path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_loads_and_prunes() {
        let dir = std::env::temp_dir().join(format!("byco-wall-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let one = STANDARD.encode([0xff, 0xd8, 0xff, 1]);
        let a = save(&dir, &one).unwrap();
        let b = save(&dir, &STANDARD.encode([0xff, 0xd8, 0xff, 2])).unwrap();
        assert_eq!(load(&dir, &a).unwrap(), one);
        fs::write(dir.join("holiday.jpg"), "mine").unwrap();
        prune(&dir, &HashSet::from([a.as_str()]));
        assert!(load(&dir, &a).is_ok() && load(&dir, &b).is_err());
        assert!(dir.join("holiday.jpg").exists());
        assert!(load(&dir, "../../settings").is_err());
        let clip = save_video(&dir, b"\0\0\0\x18ftypmp42").unwrap();
        assert_eq!(load_video(&dir, &clip).unwrap(), b"\0\0\0\x18ftypmp42");
        prune(&dir, &HashSet::from([clip.as_str()]));
        assert!(load_video(&dir, &clip).is_ok() && load(&dir, &a).is_err());
        prune(&dir, &HashSet::new());
        assert!(load_video(&dir, &clip).is_err());
        assert!(save_video(&dir, b"<html>").is_err());
        assert!(save(&dir, &STANDARD.encode("<html>")).is_err());
    }
}
