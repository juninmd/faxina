//! Launch at login for the routine reminder. Started with `--background` (the argument the
//! autostart entry passes), the window starts hidden and a tray icon brings it back. Closing the
//! window then hides it, so the reminder can still fire. A normal launch behaves as before.

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Manager, Runtime, Window, WindowEvent};

/// The argument the login entry starts the app with.
pub const FLAG: &str = "--background";

/// Set once the window has been shown. An update restart re-runs the same argv (`--background`
/// included) and inherits the environment, so this keeps that restart visible.
const SHOWN_ENV: &str = "FAXINA_WINDOW_SHOWN";

pub fn requested(args: impl IntoIterator<Item = String>) -> bool {
    args.into_iter().skip(1).any(|a| a == FLAG)
}

fn launched_in_background() -> bool {
    requested(std::env::args())
}

/// Brings the main window back: from the tray, or when the app is launched again while running.
pub fn show<R: Runtime>(app: &AppHandle<R>) {
    std::env::set_var(SHOWN_ENV, "1");
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// The window is created hidden (`visible: false`): show it at once unless this is a login start.
pub fn setup<R: Runtime>(app: &mut App<R>) -> tauri::Result<()> {
    if !launched_in_background() {
        show(app.handle());
        return Ok(());
    }
    let open = MenuItem::with_id(app, "open", "Abrir o Faxina", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut tray = TrayIconBuilder::with_id("faxina")
        .tooltip("Faxina: lembrete de limpeza ligado")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    if std::env::var_os(SHOWN_ENV).is_some() {
        show(app.handle());
    }
    Ok(())
}

/// In a login start the close button hides the window: quitting is in the tray menu.
pub fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        if launched_in_background() {
            api.prevent_close();
            let _ = window.hide();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| (*s).to_owned()).collect()
    }

    #[test]
    fn only_the_login_flag_starts_hidden() {
        assert!(requested(args(&["faxina", "--background"])));
        assert!(!requested(args(&["faxina"])));
        // The program path itself never counts, even if it happened to look like the flag.
        assert!(!requested(args(&["--background"])));
        assert!(!requested(args(&["faxina", "--background=1"])));
    }
}
