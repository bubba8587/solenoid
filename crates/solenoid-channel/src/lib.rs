// [[B18]] safeToShare, [[mcp-server#The channel]]
//! The private way into the running app for the AI app's launcher: a named pipe on Windows, a socket file elsewhere,
//! which only this user can open, with a new name and a new key each time the app starts. Both are in a note only this
//! user can read. A line of JSON each way: the key first, then calls, each answered under its `id`.
mod door;

use serde_json::{json, Value};
use std::collections::HashMap;
use std::future::Future;
use std::io;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::{Mutex, Semaphore};
use tokio::task::AbortHandle;

/// The note's format, and the calls'. A launcher that speaks another says so in place of guessing.
pub const VERSION: u64 = 1;
/// The longest line taken: a graph with a big typed table in it.
const MAX_LINE: u64 = 32 * 1024 * 1024;
const MAX_KEY_LINE: u64 = 4096;
const KEY_WAIT: Duration = Duration::from_secs(5);
const MAX_CONNECTIONS: usize = 8;

pub type Answer = Pin<Box<dyn Future<Output = Value> + Send>>;
/// Answers one call. Dropped before it ends when the caller cancels or goes.
pub type Handler = Arc<dyn Fn(Value) -> Answer + Send + Sync>;

pub struct Endpoint {
    pub at: String,
    pub key: String,
}

fn random_hex(bytes: usize) -> io::Result<String> {
    let mut buf = vec![0u8; bytes];
    getrandom::fill(&mut buf).map_err(|e| io::Error::other(e.to_string()))?;
    Ok(buf.iter().map(|b| format!("{b:02x}")).collect())
}

impl Endpoint {
    /// A name and a key nobody can guess. `dir` holds the socket where the system keeps one as a file.
    pub fn new(dir: &Path) -> io::Result<Self> {
        Ok(Endpoint {
            at: door::name(dir, &random_hex(16)?),
            key: random_hex(32)?,
        })
    }
}

/// Where a launcher finds the app: `agent.json` in the app's own data folder.
pub fn note_path(dir: &Path) -> PathBuf {
    dir.join("agent.json")
}

/// Writes the note, readable by this user alone. It stays when the app closes, since it is also where the launcher
/// learns which program to open.
pub fn write_note(dir: &Path, endpoint: &Endpoint, exe: &Path, app: &str) -> io::Result<()> {
    door::private_dir(dir)?;
    let note = json!({ "v": VERSION, "at": endpoint.at, "key": endpoint.key, "exe": exe, "app": app, "pid": std::process::id() });
    let part = dir.join(format!("agent.json.{}.tmp", std::process::id()));
    door::write_private(&part, note.to_string().as_bytes())?;
    std::fs::rename(&part, note_path(dir))
}

/// Takes a different time for no two keys of one length.
fn same_key(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

/// One line without its end, or `None` at the end of the stream. A longer one than `max` is an error.
async fn line<R: AsyncRead + Unpin>(
    from: &mut BufReader<R>,
    max: u64,
) -> io::Result<Option<Vec<u8>>> {
    let mut buf = Vec::new();
    let n = from.take(max + 1).read_until(b'\n', &mut buf).await?;
    if n == 0 {
        return Ok(None);
    }
    if buf.last() != Some(&b'\n') {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "the line is cut off or too long",
        ));
    }
    buf.pop();
    Ok(Some(buf))
}

async fn say<W: AsyncWrite + Unpin>(to: &Mutex<W>, v: &Value) -> io::Result<()> {
    let mut text = v.to_string();
    text.push('\n');
    let mut to = to.lock().await;
    to.write_all(text.as_bytes()).await?;
    to.flush().await
}

/// Calls in progress on one connection, stopped with it.
#[derive(Default)]
struct Running(HashMap<String, AbortHandle>);

impl Drop for Running {
    fn drop(&mut self) {
        for call in self.0.values() {
            call.abort();
        }
    }
}

async fn talk<S>(stream: S, key: &str, app: &str, handle: Handler) -> io::Result<()>
where
    S: AsyncRead + AsyncWrite + Send + 'static,
{
    let (r, w) = tokio::io::split(stream);
    let (mut from, to) = (BufReader::new(r), Arc::new(Mutex::new(w)));
    let hello = tokio::time::timeout(KEY_WAIT, line(&mut from, MAX_KEY_LINE))
        .await
        .map_err(|_| io::Error::from(io::ErrorKind::TimedOut))??;
    let hello: Value = hello
        .and_then(|l| serde_json::from_slice(&l).ok())
        .unwrap_or(Value::Null);
    // Nothing is said to a caller without the key, not even that it was wrong.
    if !hello["key"].as_str().is_some_and(|k| same_key(k, key)) {
        return Ok(());
    }
    say(
        &to,
        &json!({ "ok": hello["v"] == VERSION, "v": VERSION, "app": app }),
    )
    .await?;
    if hello["v"] != VERSION {
        return Ok(());
    }
    let mut running = Running::default();
    while let Some(l) = line(&mut from, MAX_LINE).await? {
        let Ok(call) = serde_json::from_slice::<Value>(&l) else {
            return Ok(());
        };
        if let Some(id) = call.get("cancel") {
            if let Some(c) = running.0.remove(&id.to_string()) {
                c.abort();
            }
            continue;
        }
        running.0.retain(|_, c| !c.is_finished());
        let (id, to, answer) = (call["id"].clone(), to.clone(), handle(call));
        let task = tokio::spawn({
            let id = id.clone();
            async move {
                let answer = answer.await;
                let _ = say(&to, &json!({ "id": id, "answer": answer })).await;
            }
        });
        running.0.insert(id.to_string(), task.abort_handle());
    }
    Ok(())
}

/// Lets callers in until it fails. A caller that breaks the rules loses its connection and nothing else.
pub async fn serve(endpoint: Endpoint, app: String, handle: Handler) -> io::Result<()> {
    let mut door = door::Door::open(&endpoint.at)?;
    let (key, app) = (Arc::new(endpoint.key), Arc::new(app));
    let room = Arc::new(Semaphore::new(MAX_CONNECTIONS));
    loop {
        let stream = door.next().await?;
        let Ok(place) = room.clone().try_acquire_owned() else {
            continue;
        };
        let (key, app, handle) = (key.clone(), app.clone(), handle.clone());
        tokio::spawn(async move {
            let _ = talk(stream, &key, &app, handle).await;
            drop(place);
        });
    }
}
