// [[B13]] aiInScope, [[B18]] safeToShare, [[mcp-server#The channel]]
//! The app's end of the channel to the AI app's launcher (`crates/solenoid-channel`). A call waits for the page to be
//! ready, goes to it as an event, and is answered by the command that carries its ticket.
use serde_json::{json, Value};
use solenoid_channel::{serve, write_note, Endpoint, Handler};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::{oneshot, watch};

/// A first start restores the documents and loads the engine before the page listens.
const PAGE_WAIT: Duration = Duration::from_secs(60);

pub struct Agent {
    waiting: Mutex<HashMap<u64, oneshot::Sender<Value>>>,
    next: AtomicU64,
    ready: watch::Sender<bool>,
}

impl Default for Agent {
    fn default() -> Self {
        Agent {
            waiting: Mutex::default(),
            next: AtomicU64::new(1),
            ready: watch::Sender::new(false),
        }
    }
}

impl Agent {
    fn take(&self, ticket: u64) -> Option<oneshot::Sender<Value>> {
        self.waiting.lock().ok()?.remove(&ticket)
    }
}

/// The page listens. One that was reloaded has lost the calls it held, so those are let go.
#[tauri::command]
pub fn agent_ready(agent: tauri::State<'_, Agent>) {
    if let Ok(mut w) = agent.waiting.lock() {
        w.clear();
    }
    agent.ready.send_replace(true);
}

#[tauri::command]
pub fn agent_answer(agent: tauri::State<'_, Agent>, ticket: u64, answer: Value) {
    if let Some(to) = agent.take(ticket) {
        let _ = to.send(answer);
    }
}

/// Brings the window up for a question only the person can answer.
#[tauri::command]
pub fn agent_to_front(window: tauri::WebviewWindow) {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

/// Where a path really is, its links followed: a link in an allowed folder can lead out of it.
#[tauri::command]
pub async fn agent_real_path(path: std::path::PathBuf) -> Result<String, String> {
    tokio::fs::canonicalize(&path)
        .await
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| e.to_string())
}

/// Takes the call back from the page when its caller cancels or goes.
struct Asked {
    app: AppHandle,
    ticket: u64,
}

impl Drop for Asked {
    fn drop(&mut self) {
        if self.app.state::<Agent>().take(self.ticket).is_some() {
            let _ = self
                .app
                .emit_to("main", "solenoid://agent-cancel", self.ticket);
        }
    }
}

fn no(why: &str) -> Value {
    json!({ "ok": false, "text": why })
}

async fn ask(app: AppHandle, call: Value) -> Value {
    let mut ready = app.state::<Agent>().ready.subscribe();
    let up = tokio::time::timeout(PAGE_WAIT, async move {
        loop {
            let listens = *ready.borrow_and_update();
            if listens || ready.changed().await.is_err() {
                return listens;
            }
        }
    })
    .await
    .unwrap_or(false);
    if !up {
        return no("Solenoid is still starting. Try again in a moment.");
    }
    let (to, from) = oneshot::channel();
    let ticket = {
        let agent = app.state::<Agent>();
        let ticket = agent.next.fetch_add(1, Ordering::Relaxed);
        if let Ok(mut w) = agent.waiting.lock() {
            w.insert(ticket, to);
        }
        ticket
    };
    let _asked = Asked {
        app: app.clone(),
        ticket,
    };
    let call =
        json!({ "ticket": ticket, "call": { "tool": call["tool"], "input": call["input"] } });
    if app.emit_to("main", "solenoid://agent", call).is_err() {
        return no("Solenoid's window has closed.");
    }
    from.await
        .unwrap_or_else(|_| no("Solenoid reloaded before it answered. Try again."))
}

/// Opens the channel, and says where in a note only this user can read. Without one the app works as ever.
pub fn start(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let version = app.package_info().version.to_string();
        let made = (|| -> Result<Endpoint, Box<dyn std::error::Error + Send + Sync>> {
            let dir = app.path().app_local_data_dir()?;
            let endpoint = Endpoint::new(&dir)?;
            write_note(&dir, &endpoint, &std::env::current_exe()?, &version)?;
            Ok(endpoint)
        })();
        let endpoint = match made {
            Ok(e) => e,
            Err(e) => return eprintln!("solenoid: no channel for the AI app: {e}"),
        };
        let handle: Handler = Arc::new(move |call| Box::pin(ask(app.clone(), call)));
        if let Err(e) = serve(endpoint, version, handle).await {
            eprintln!("solenoid: the AI app's channel closed: {e}");
        }
    });
}
