//! Asks WebView2 to give memory back while Tunepane is hidden or minimised, and all the
//! time in Low RAM Mode. Music keeps playing.
use tauri::WebviewWindow;

#[cfg(windows)]
pub fn update(window: &WebviewWindow) {
    use tauri::Manager;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;

    let low = window.state::<crate::AppState>().settings().low_ram
        || !window.is_visible().unwrap_or(true)
        || window.is_minimized().unwrap_or(false);
    let level = if low {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
    } else {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
    };
    let _ = window.with_webview(move |webview| unsafe {
        // Older WebView2 runtimes don't have this interface; then nothing changes.
        if let Ok(core) = webview
            .controller()
            .CoreWebView2()
            .and_then(|c| c.cast::<ICoreWebView2_19>())
        {
            let mut current = COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL;
            if core.MemoryUsageTargetLevel(&mut current).is_ok() && current != level {
                let _ = core.SetMemoryUsageTargetLevel(level);
            }
        }
    });
}

#[cfg(not(windows))]
pub fn update(_: &WebviewWindow) {}
