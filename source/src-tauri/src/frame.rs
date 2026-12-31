//! The window has no title bar: the interface draws the buttons (ui/src/frame.ts). Pages
//! that aren't ours can't, so Google's sign-in and a page that won't load get the normal bar.
use crate::mini::Mini;
use std::{
    sync::atomic::{AtomicBool, AtomicU32, Ordering},
    time::Duration,
};
use tauri::{Manager, Url, WebviewWindow};

#[derive(Default)]
pub struct Frame {
    /// Counts page loads, so an old wait can tell it's out of date.
    page: AtomicU32,
    drawn: AtomicBool,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    /// The interface has drawn its buttons.
    Drawn,
    Drag,
    Minimize,
    Maximize,
    Close,
    /// Changes nothing.
    Look,
}

/// Answers whether the window is maximized.
#[tauri::command]
pub fn window_act(window: WebviewWindow, action: Action) -> Result<bool, String> {
    match action {
        Action::Drawn => {
            window.state::<Frame>().drawn.store(true, Ordering::SeqCst);
            window.set_decorations(false)
        }
        Action::Drag => window.start_dragging(),
        Action::Minimize => window.minimize(),
        Action::Maximize if window.is_maximized().unwrap_or(false) => window.unmaximize(),
        Action::Maximize => window.maximize(),
        // Goes to the tray or quits, whichever the settings say.
        Action::Close => window.close(),
        Action::Look => Ok(()),
    }
    .and_then(|()| window.is_maximized())
    .map_err(|e| e.to_string())
}

pub fn page_started(window: &WebviewWindow, url: &Url) {
    let frame = window.state::<Frame>();
    let page = frame.page.fetch_add(1, Ordering::SeqCst) + 1;
    frame.drawn.store(false, Ordering::SeqCst);
    let ours = url.scheme() == "about" || url.host_str() == Some("music.youtube.com");
    let window = window.clone();
    std::thread::spawn(move || {
        if ours {
            std::thread::sleep(Duration::from_secs(8));
        }
        let frame = window.state::<Frame>();
        let waiting = frame.page.load(Ordering::SeqCst) == page && !frame.drawn.load(Ordering::SeqCst);
        if waiting && !window.state::<Mini>().is_open() {
            let _ = window.set_decorations(true);
        }
    });
}
