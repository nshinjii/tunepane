//! The mini player: the same window, small and always on top. A second window would
//! need a second copy of the page, and the memory that goes with it.
use std::sync::Mutex;
use tauri::{LogicalSize, PhysicalPosition, PhysicalSize, State, WebviewWindow};

pub const MIN: LogicalSize<f64> = LogicalSize::new(980.0, 600.0);

/// Where the full window was, while the mini player shows.
#[derive(Default)]
pub struct Mini(Mutex<Option<Full>>);
struct Full {
    size: PhysicalSize<u32>,
    position: Option<PhysicalPosition<i32>>,
    maximized: bool,
}

impl Mini {
    pub fn is_open(&self) -> bool {
        self.0.lock().unwrap().is_some()
    }
}

#[tauri::command(async)]
pub fn mini_set(window: WebviewWindow, state: State<Mini>, on: bool) -> Result<(), String> {
    if on {
        enter(&window, &state).map_err(|e| e.to_string())
    } else {
        leave(&window, &state);
        Ok(())
    }
}

/// Lets the mini player be moved by its artwork and text, since it has no title bar.
#[tauri::command]
pub fn mini_drag(window: WebviewWindow, state: State<Mini>) {
    if state.0.lock().unwrap().is_some() {
        let _ = window.start_dragging();
    }
}

fn enter(w: &WebviewWindow, state: &Mini) -> tauri::Result<()> {
    let mut slot = state.0.lock().unwrap();
    if slot.is_some() {
        return Ok(());
    }
    let maximized = w.is_maximized()?;
    if maximized {
        w.unmaximize()?;
    }
    *slot = Some(Full { size: w.inner_size()?, position: w.outer_position().ok(), maximized });
    w.set_min_size(Some(LogicalSize::new(300.0, 108.0)))?;
    // Already without one, unless the interface was slow to start.
    w.set_decorations(false)?;
    w.set_always_on_top(true)?;
    w.set_size(LogicalSize::new(400.0, 320.0))
}

/// Also runs before quitting, so the next start isn't tiny.
pub fn leave(w: &WebviewWindow, state: &Mini) {
    let Some(full) = state.0.lock().unwrap().take() else { return };
    let _ = w.set_always_on_top(false);
    let _ = w.set_size(full.size);
    let _ = w.set_min_size(Some(MIN));
    if let Some(p) = full.position {
        let _ = w.set_position(p);
    }
    if full.maximized {
        let _ = w.maximize();
    }
}
