use crate::{go_home, quit, show};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Manager,
};

fn player(app: &AppHandle, action: &str) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval(format!("window.__byco?.command('{action}')"));
    }
}

pub fn create(app: &App) -> tauri::Result<()> {
    let item = |id: &str, text: &str| MenuItem::with_id(app, id, text, true, None::<&str>);
    let line = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(
        app,
        &[
            &item("toggle", "Play / Pause")?,
            &item("next", "Next")?,
            &item("previous", "Previous")?,
            &line()?,
            &item("show", "Show Tunepane")?,
            &item("mini", "Mini player")?,
            &item("home", "Back to music")?,
            &item("defaultTheme", "Use the default theme")?,
            &line()?,
            &item("quit", "Quit Tunepane")?,
        ],
    )?;
    let mut tray = TrayIconBuilder::with_id("byco")
        .tooltip("Tunepane")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id().as_ref() {
            "show" => show(app),
            "home" => {
                if let Some(w) = app.get_webview_window("main") {
                    go_home(&w);
                }
                show(app);
            }
            "mini" => {
                show(app);
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.eval("window.__byco?.mini()");
                }
            }
            "quit" => quit(app),
            action => player(app, action),
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = e
            {
                show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    // A Flatpak's own folders are out of the tray's sight. This one is shared.
    #[cfg(target_os = "linux")]
    if let (Some(id), Some(run)) = (std::env::var_os("FLATPAK_ID"), std::env::var_os("XDG_RUNTIME_DIR")) {
        tray = tray.temp_dir_path(std::path::Path::new(&run).join("app").join(id));
    }
    tray.build(app)?;
    Ok(())
}
