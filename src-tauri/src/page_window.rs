// [[B18]] safeToShare, [[dashboards-and-html-pages#Page windows]]
//! An HTML Page in a window of its own, the one place a page's scripts run. The window is sealed: it is in no
//! capability (no plugin or core command answers it), `lib.rs` refuses it the app's own commands, it loads from its
//! own origin (`solpage://`, so it shares no storage with the app), its CSP allows no network unless the document's
//! is, and it never navigates: a link it follows is handed to the main window, which applies the page's link rules.
//! The app writes values in (`page_window_push`); nothing comes back but the links.

pub const PREFIX: &str = "page-";
pub const SCHEME: &str = "solpage";

/// The page's content policy: its own scripts and styles, inline ones included (the page's scripts are injected
/// inline), pictures and fonts inline, and the network (a library from a CDN, a web font, a fetch) only when the
/// document may reach it.
pub fn csp(net: bool) -> String {
    let web = if net { " https:" } else { "" };
    format!(
        "default-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'{web}; \
         style-src 'self' 'unsafe-inline'{web}; img-src 'self' data: blob:{web}; font-src 'self' data:{web}; \
         media-src 'self' data: blob:{web}; connect-src 'self'{web}; worker-src 'self' blob:; \
         frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
    )
}

/// Run in every frame before a page's own scripts: no content policy covers WebRTC, whose STUN requests carry data out,
/// and a blank `<iframe>` made by the page would hand back a fresh one, so each frame loses it.
#[cfg(desktop)]
const NO_WEBRTC: &str = "delete window.RTCPeerConnection; delete window.webkitRTCPeerConnection;";

/// Whether a `solpage` request asks for the network (`page.html?net=1`).
fn wants_net(query: Option<&str>) -> bool {
    query.is_some_and(|q| q.split('&').any(|p| p == "net=1"))
}

/// A window label the app may make: the prefix and then letters, digits or dashes.
pub fn valid_label(label: &str) -> bool {
    label.strip_prefix(PREFIX).is_some_and(|rest| {
        !rest.is_empty()
            && rest.len() <= 64
            && rest.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    })
}

/// The built files the page loads, never the app's own page.
fn servable(path: &str) -> bool {
    !path.is_empty() && path != "index.html" && !path.split('/').any(|p| p == "..")
}

#[cfg(desktop)]
mod desktop {
    use super::*;
    use serde::Serialize;
    use std::collections::{HashMap, HashSet};
    use std::sync::Mutex;
    use tauri::http::{header, Request, Response, StatusCode};
    use tauri::webview::{NewWindowResponse, PageLoadEvent};
    use tauri::{
        AppHandle, Emitter, Manager, Runtime, UriSchemeContext, UriSchemeResponder, Url,
        WebviewUrl, WebviewWindowBuilder,
    };

    /// The last values each window was sent, sent again when its page (re)loads, and the windows whose document may
    /// reach the network: a page's own script can load `?net=1`, so the address alone never grants it.
    #[derive(Default)]
    pub struct Pages(Mutex<HashMap<String, String>>, Mutex<HashSet<String>>);

    fn granted<R: Runtime>(app: &AppHandle<R>, label: &str) -> bool {
        app.state::<Pages>()
            .1
            .lock()
            .is_ok_and(|s| s.contains(label))
    }

    #[derive(Clone, Serialize)]
    struct Nav {
        label: String,
        url: String,
    }

    #[derive(Clone, Serialize)]
    struct Closed {
        label: String,
    }

    /// The `solpage` scheme: the built page and its assets, with the page's policy as a header. In development the
    /// files come from the dev server, so the window has the same origin and policy as in a built app.
    pub fn serve<R: Runtime>(
        ctx: UriSchemeContext<'_, R>,
        req: Request<Vec<u8>>,
        responder: UriSchemeResponder,
    ) {
        let path = req.uri().path().trim_start_matches('/').to_string();
        let path = if path.is_empty() {
            "page.html".to_string()
        } else {
            path
        };
        let net = wants_net(req.uri().query()) && granted(ctx.app_handle(), ctx.webview_label());
        let policy = csp(net);
        if !servable(&path) {
            return responder.respond(missing());
        }
        if !tauri::is_dev() {
            let asset = ctx.app_handle().asset_resolver().get(path);
            return responder.respond(match asset {
                Some(a) => found(a.mime_type, a.bytes, &policy),
                None => missing(),
            });
        }
        let url = format!(
            "{DEV_SERVER}/{path}{}",
            req.uri()
                .query()
                .map(|q| format!("?{q}"))
                .unwrap_or_default()
        );
        tauri::async_runtime::spawn(async move {
            let reply = async {
                let r = reqwest::get(&url).await.ok()?;
                if !r.status().is_success() {
                    return None;
                }
                let mime = r
                    .headers()
                    .get(header::CONTENT_TYPE)
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("application/octet-stream")
                    .to_string();
                Some((mime, r.bytes().await.ok()?.to_vec()))
            };
            responder.respond(match reply.await {
                Some((mime, bytes)) => found(mime, bytes, &policy),
                None => missing(),
            });
        });
    }

    const DEV_SERVER: &str = "http://localhost:1420";

    fn found(mime: String, bytes: Vec<u8>, policy: &str) -> Response<Vec<u8>> {
        Response::builder()
            .header(header::CONTENT_TYPE, mime)
            .header("Content-Security-Policy", policy)
            .body(bytes)
            .unwrap_or_default()
    }

    fn missing() -> Response<Vec<u8>> {
        Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Vec::new())
            .unwrap_or_default()
    }

    /// Where the page loads from: its own scheme, another origin than the app's, so it shares none of its storage.
    fn entry(net: bool) -> Result<Url, String> {
        let q = if net { "?net=1" } else { "" };
        let url = if cfg!(windows) {
            format!("http://{SCHEME}.localhost/page.html{q}")
        } else {
            format!("{SCHEME}://localhost/page.html{q}")
        };
        url.parse().map_err(|e| format!("{e}"))
    }

    fn is_entry(url: &Url, home: &Url) -> bool {
        url.scheme() == home.scheme()
            && url.host_str() == home.host_str()
            && url.port() == home.port()
            && url.path() == home.path()
    }

    fn eval_push<R: Runtime>(w: &tauri::WebviewWindow<R>, payload: &str) {
        let literal = serde_json::to_string(payload).unwrap_or_else(|_| "\"\"".into());
        let _ = w.eval(format!(
            "window.__solenoidPush && window.__solenoidPush({literal})"
        ));
    }

    pub fn open<R: Runtime>(
        app: &AppHandle<R>,
        label: &str,
        title: &str,
        net: bool,
        focus: bool,
    ) -> Result<(), String> {
        if !valid_label(label) {
            return Err(format!("Not a page window: {label}"));
        }
        if let Ok(mut s) = app.state::<Pages>().1.lock() {
            if net {
                s.insert(label.to_string());
            } else {
                s.remove(label);
            }
        }
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.set_title(title);
            // A grant given or taken since it opened: the page loads again under the policy it now has.
            if w.url().is_ok_and(|u| wants_net(u.query()) != net) {
                w.navigate(entry(net)?).map_err(|e| e.to_string())?;
            }
            if !focus {
                return Ok(());
            }
            let _ = w.unminimize();
            return w.set_focus().map_err(|e| e.to_string());
        }
        let home = entry(net)?;
        let (nav_app, nav_label, nav_home) = (app.clone(), label.to_string(), home.clone());
        let (win_app, win_label) = (app.clone(), label.to_string());
        WebviewWindowBuilder::new(app, label, WebviewUrl::CustomProtocol(home.clone()))
            .title(title)
            .inner_size(1100.0, 820.0)
            .min_inner_size(360.0, 280.0)
            .initialization_script_for_all_frames(NO_WEBRTC)
            .on_navigation(move |url| {
                if is_entry(url, &nav_home) {
                    return true;
                }
                let _ = nav_app.emit_to(
                    "main",
                    "page-window-nav",
                    Nav {
                        label: nav_label.clone(),
                        url: url.to_string(),
                    },
                );
                false
            })
            .on_new_window(move |url, _| {
                let _ = win_app.emit_to(
                    "main",
                    "page-window-nav",
                    Nav {
                        label: win_label.clone(),
                        url: url.to_string(),
                    },
                );
                NewWindowResponse::Deny
            })
            .on_download(|_, _| false)
            .on_page_load(|w, p| {
                if p.event() != PageLoadEvent::Finished {
                    return;
                }
                let latest = w
                    .app_handle()
                    .state::<Pages>()
                    .0
                    .lock()
                    .ok()
                    .and_then(|m| m.get(w.label()).cloned());
                if let Some(payload) = latest {
                    eval_push(&w, &payload);
                }
            })
            .build()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    /// Sends a window its page's values; false when the window has gone.
    pub fn push<R: Runtime>(app: &AppHandle<R>, label: &str, payload: String) -> bool {
        if !valid_label(label) {
            return false;
        }
        let Some(w) = app.get_webview_window(label) else {
            return false;
        };
        eval_push(&w, &payload);
        if let Ok(mut m) = app.state::<Pages>().0.lock() {
            m.insert(label.to_string(), payload);
        }
        true
    }

    pub fn close<R: Runtime>(app: &AppHandle<R>, label: &str) {
        if let Some(w) = app.get_webview_window(label).filter(|_| valid_label(label)) {
            let _ = w.close();
        }
    }

    /// A page window gone forgets its values and tells the main window; the main window gone takes the pages with it.
    pub fn on_destroyed<R: Runtime>(app: &AppHandle<R>, label: &str) {
        if label == "main" {
            for (l, w) in app.webview_windows() {
                if l.starts_with(PREFIX) {
                    let _ = w.close();
                }
            }
        } else if label.starts_with(PREFIX) {
            if let Ok(mut m) = app.state::<Pages>().0.lock() {
                m.remove(label);
            }
            if let Ok(mut s) = app.state::<Pages>().1.lock() {
                s.remove(label);
            }
            let _ = app.emit_to(
                "main",
                "page-window-closed",
                Closed {
                    label: label.to_string(),
                },
            );
        }
    }
}

#[cfg(desktop)]
pub use desktop::{on_destroyed, serve, Pages};

// Every page-window command is async: one that makes a window on the main thread deadlocks WebView2 on Windows (the
// window stays blank and the whole app stops answering), and the others touch windows the same way.
#[tauri::command]
pub async fn page_window_open(
    app: tauri::AppHandle,
    label: String,
    title: String,
    net: bool,
    focus: bool,
) -> Result<(), String> {
    #[cfg(desktop)]
    return desktop::open(&app, &label, &title, net, focus);
    #[cfg(mobile)]
    {
        let _ = (app, label, title, net, focus);
        Err("Page windows are a desktop feature".into())
    }
}

#[tauri::command]
pub async fn page_window_push(app: tauri::AppHandle, label: String, payload: String) -> bool {
    #[cfg(desktop)]
    return desktop::push(&app, &label, payload);
    #[cfg(mobile)]
    {
        let _ = (app, label, payload);
        false
    }
}

#[tauri::command]
pub async fn page_window_close(app: tauri::AppHandle, label: String) {
    #[cfg(desktop)]
    desktop::close(&app, &label);
    #[cfg(mobile)]
    let _ = (app, label);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_are_the_prefix_and_a_plain_name() {
        assert!(valid_label("page-1"));
        assert!(valid_label("page-a-b2"));
        assert!(!valid_label("main"));
        assert!(!valid_label("page-"));
        assert!(!valid_label("page-a/b"));
        assert!(!valid_label("page-a:b"));
    }

    #[test]
    fn the_policy_opens_the_network_only_when_asked() {
        assert!(!csp(false).contains("https:"));
        assert!(csp(true).contains("connect-src 'self' https:"));
        for d in [
            "default-src 'none'",
            "frame-src 'none'",
            "form-action 'none'",
            "base-uri 'none'",
            "object-src 'none'",
        ] {
            assert!(csp(false).contains(d) && csp(true).contains(d), "{d}");
        }
        assert!(wants_net(Some("net=1")) && wants_net(Some("x=2&net=1")));
        assert!(!wants_net(None) && !wants_net(Some("net=0")) && !wants_net(Some("net=10")));
    }

    #[test]
    fn the_scheme_never_serves_the_app_page() {
        assert!(servable("page.html") && servable("assets/page-abc.js"));
        assert!(!servable("index.html") && !servable("") && !servable("assets/../index.html"));
    }
}
