// [[C130]] rustCore
use tauri::Manager;
#[cfg(all(desktop, not(target_os = "linux")))]
use tauri_plugin_decorum::WebviewWindowExt;

#[cfg(desktop)]
mod agent;
mod docs;
mod ipc;
#[cfg(target_os = "linux")]
mod linux_webview;
mod net;
#[cfg(all(windows, not(debug_assertions)))]
mod open_with;
mod page_window;
mod saf;
#[cfg(desktop)]
mod update;

/// Needs the `tauri` crate's `devtools` feature (always on in debug, explicit for release).
/// Desktop only: on Android the webview is inspected from a computer's chrome://inspect.
#[tauri::command]
fn open_devtools(window: tauri::WebviewWindow) {
    #[cfg(desktop)]
    window.open_devtools();
    #[cfg(mobile)]
    let _ = window;
}

/// Paints the Windows 11 window border with the app accent (appTheme's apply() calls it on every accent, mode or palette change); a no-op off Windows 11.
#[cfg(windows)]
fn set_border_color(window: &tauri::WebviewWindow, r: u8, g: u8, b: u8) {
    use windows_sys::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_BORDER_COLOR};
    if let Ok(hwnd) = window.hwnd() {
        // COLORREF is 0x00BBGGRR.
        let colorref: u32 = (r as u32) | ((g as u32) << 8) | ((b as u32) << 16);
        unsafe {
            DwmSetWindowAttribute(
                hwnd.0 as _,
                DWMWA_BORDER_COLOR as u32,
                &colorref as *const u32 as *const core::ffi::c_void,
                core::mem::size_of::<u32>() as u32,
            );
        }
    }
}

#[tauri::command]
fn set_window_border(window: tauri::WebviewWindow, r: u8, g: u8, b: u8) {
    #[cfg(windows)]
    set_border_color(&window, r, g, b);
    #[cfg(not(windows))]
    let _ = (window, r, g, b);
}

/// Bound to F11 in the web layer, because the WebView2 shell has no native F11.
#[tauri::command]
fn toggle_fullscreen(window: tauri::WebviewWindow) {
    #[cfg(desktop)]
    {
        let is = window.is_fullscreen().unwrap_or(false);
        let _ = window.set_fullscreen(!is);
    }
    #[cfg(mobile)]
    let _ = window;
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // First, as the plugin asks, so a second launch hands over and stops before anything else starts. A debug build
    // runs beside the installed app.
    #[cfg(all(desktop, not(debug_assertions)))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
        use tauri::Emitter;
        if docs::receive(app, &args, std::path::Path::new(&cwd)) {
            let _ = app.emit_to("main", "solenoid://opened-files", ());
        }
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }));
    let builder = builder
        .manage(docs::Opened::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        // After fs, whose grants it keeps: a file or folder picked outside the home folder stays writable next launch.
        .plugin(tauri_plugin_persisted_scope::init())
        .plugin(saf::init());
    // The window frame is a desktop thing; a phone shows the app edge to edge (docs/android.md).
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_decorum::init());
    #[cfg(desktop)]
    let builder = builder
        .manage(agent::Agent::default())
        .manage(page_window::Pages::default())
        .register_asynchronous_uri_scheme_protocol(page_window::SCHEME, page_window::serve)
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                page_window::on_destroyed(window.app_handle(), window.label());
            }
        });
    let commands: Box<dyn Fn(tauri::ipc::Invoke) -> bool + Send + Sync> =
        Box::new(tauri::generate_handler![
            open_devtools,
            set_window_border,
            toggle_fullscreen,
            ipc::read_parquet,
            ipc::net_fetch,
            docs::move_folder,
            docs::take_opened_files,
            saf::saf,
            #[cfg(desktop)]
            agent::agent_ready,
            #[cfg(desktop)]
            agent::agent_answer,
            #[cfg(desktop)]
            agent::agent_to_front,
            #[cfg(desktop)]
            agent::agent_real_path,
            #[cfg(desktop)]
            update::built_as,
            #[cfg(desktop)]
            update::update_check,
            #[cfg(desktop)]
            update::update_install,
            #[cfg(desktop)]
            update::update_restart,
            page_window::page_window_open,
            page_window::page_window_push,
            page_window::page_window_close,
        ]);
    builder
        .setup(|app| {
            #[cfg(desktop)]
            {
                desktop_window(app)?;
                let args: Vec<String> = std::env::args_os()
                    .map(|a| a.to_string_lossy().into_owned())
                    .collect();
                docs::receive(
                    app.handle(),
                    &args,
                    &std::env::current_dir().unwrap_or_default(),
                );
            }
            #[cfg(desktop)]
            agent::start(app.handle());
            #[cfg(desktop)]
            update::tidy();
            #[cfg(all(windows, not(debug_assertions)))]
            open_with::register();
            #[cfg(mobile)]
            let _ = app;
            Ok(())
        })
        // The app's own commands answer the app's window alone: a page window, local origin or not, gets none
        // (page_window.rs).
        .invoke_handler(move |invoke: tauri::ipc::Invoke| {
            if invoke.message.webview_ref().label() != "main" {
                invoke
                    .resolver
                    .reject("Only the Solenoid window may call the app");
                return true;
            }
            commands(invoke)
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

/// The desktop window's own frame: the overlay title bar, the Linux shims, the debug icon.
#[cfg(desktop)]
fn desktop_window(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    // A transparent overlay title bar (custom controls, Windows Snap kept), styled in the web layer.
    let main_window = app.get_webview_window("main").unwrap();
    #[cfg(not(target_os = "linux"))]
    main_window.create_overlay_titlebar().unwrap();
    // linux shim for window controls (tree/specs/canvas/layout-chrome.md)
    #[cfg(target_os = "linux")]
    main_window.set_decorations(false)?;
    #[cfg(target_os = "linux")]
    main_window.with_webview(|wv| linux_webview::keep_nodes_off_gpu_layers(&wv.inner()))?;
    // debug builds wear the bug icon
    #[cfg(debug_assertions)]
    main_window.set_icon(tauri::image::Image::new(
        include_bytes!("../icons/debug/icon.rgba"),
        256,
        256,
    ))?;
    Ok(())
}
