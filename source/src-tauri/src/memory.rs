//! Asks WebView2 to give memory back while Tunepane is hidden or minimised, and all the
//! time in Low RAM Mode, which also starts its browser engine in the setting made for
//! computers with little memory. Music keeps playing.
use std::path::Path;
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

/// Used on Windows only. The first two are what Tauri passes when it's given nothing.
pub fn browser_args(low_ram: bool) -> &'static str {
    if low_ram {
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required --enable-low-end-device-mode"
    } else {
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required"
    }
}

/// WebView2 closes a moment after Tunepane does, and won't start with other arguments while
/// the last one still has the folder open.
#[cfg(windows)]
pub fn wait_for_last_run(folder: &Path) {
    use std::time::{Duration, Instant};
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

    let folder = folder.to_string_lossy().to_lowercase();
    let end = Instant::now() + Duration::from_secs(10);
    while Instant::now() < end {
        let mut sys = System::new();
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
        let engines: Vec<Pid> = sys
            .processes()
            .iter()
            .filter(|(_, p)| p.name().eq_ignore_ascii_case("msedgewebview2.exe"))
            .map(|(pid, _)| *pid)
            .collect();
        sys.refresh_processes_specifics(
            ProcessesToUpdate::Some(&engines),
            true,
            ProcessRefreshKind::nothing().with_cmd(UpdateKind::Always),
        );
        let open = engines.iter().filter_map(|pid| sys.process(*pid)).any(|p| {
            p.cmd().iter().any(|a| a.to_string_lossy().to_lowercase().contains(&folder))
        });
        if !open {
            return;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
}

#[cfg(not(windows))]
pub fn wait_for_last_run(_: &Path) {}
