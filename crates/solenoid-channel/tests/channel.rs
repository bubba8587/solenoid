// [[B13]] aiInScope, [[mcp-server#The channel]]
use serde_json::{json, Value};
use solenoid_channel::{note_path, serve, write_note, Endpoint, Handler, VERSION};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};

trait Stream: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Stream for T {}

#[cfg(unix)]
async fn connect(at: &str) -> Box<dyn Stream> {
    Box::new(tokio::net::UnixStream::connect(at).await.unwrap())
}
#[cfg(windows)]
async fn connect(at: &str) -> Box<dyn Stream> {
    Box::new(
        tokio::net::windows::named_pipe::ClientOptions::new()
            .open(at)
            .unwrap(),
    )
}

fn dir(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("sol-ch-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    d
}

/// Counts the calls dropped before they answered.
struct Dropped(Arc<AtomicUsize>, bool);
impl Drop for Dropped {
    fn drop(&mut self) {
        if !self.1 {
            self.0.fetch_add(1, Ordering::SeqCst);
        }
    }
}

fn start(d: &Path) -> (String, String, Arc<AtomicUsize>) {
    let e = Endpoint::new(d).unwrap();
    write_note(d, &e, Path::new("/app"), "1.2.3").unwrap();
    let (at, key, dropped) = (e.at.clone(), e.key.clone(), Arc::new(AtomicUsize::new(0)));
    let count = dropped.clone();
    let handle: Handler = Arc::new(move |call: Value| {
        let dropped = Dropped(count.clone(), false);
        Box::pin(async move {
            // The whole of it, or only its flag would move in here and be dropped as it left.
            let mut dropped = dropped;
            if call["tool"] == "slow" {
                tokio::time::sleep(Duration::from_secs(60)).await;
            }
            dropped.1 = true;
            json!({ "echo": call["tool"] })
        })
    });
    tokio::spawn(serve(e, "1.2.3".into(), handle));
    (at, key, dropped)
}

async fn send(to: &mut Box<dyn Stream>, v: Value) {
    to.write_all(format!("{v}\n").as_bytes()).await.unwrap();
}
async fn read(from: &mut BufReader<Box<dyn Stream>>) -> Option<Value> {
    let mut l = String::new();
    let n = tokio::time::timeout(Duration::from_secs(8), from.read_line(&mut l))
        .await
        .expect("an answer or an end")
        .unwrap_or(0);
    (n > 0).then(|| serde_json::from_str(&l).unwrap())
}
async fn soon(at: &str) {
    for _ in 0..100 {
        if cfg!(windows) || Path::new(at).exists() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    tokio::time::sleep(Duration::from_millis(30)).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_caller_with_the_key_is_answered_and_others_hear_nothing() {
    let d = dir("key");
    let (at, key, _) = start(&d);
    soon(&at).await;
    let note: Value = serde_json::from_slice(&std::fs::read(note_path(&d)).unwrap()).unwrap();
    assert_eq!(
        (&note["at"], &note["key"], &note["exe"]),
        (&json!(at), &json!(key), &json!("/app"))
    );

    let mut s = connect(&at).await;
    send(&mut s, json!({ "v": VERSION, "key": key })).await;
    send(&mut s, json!({ "id": 7, "tool": "read" })).await;
    let mut s = BufReader::new(s);
    assert_eq!(read(&mut s).await.unwrap()["ok"], true);
    assert_eq!(
        read(&mut s).await.unwrap(),
        json!({ "id": 7, "answer": { "echo": "read" } })
    );

    for bad in [
        json!({ "v": VERSION, "key": "0".repeat(64) }),
        json!({ "v": VERSION }),
        json!("x"),
        json!({ "v": VERSION, "key": key[1..] }),
    ] {
        let mut s = connect(&at).await;
        send(&mut s, bad).await;
        assert!(read(&mut BufReader::new(s)).await.is_none());
    }
    let mut s = connect(&at).await;
    send(&mut s, json!({ "v": VERSION + 1, "key": key })).await;
    assert_eq!(read(&mut BufReader::new(s)).await.unwrap()["ok"], false);
    let _ = std::fs::remove_dir_all(d);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_call_stops_when_it_is_cancelled_or_its_caller_goes() {
    let d = dir("stop");
    let (at, key, dropped) = start(&d);
    soon(&at).await;
    let mut s = connect(&at).await;
    send(&mut s, json!({ "v": VERSION, "key": key })).await;
    send(&mut s, json!({ "id": 1, "tool": "slow" })).await;
    send(&mut s, json!({ "id": 2, "tool": "slow" })).await;
    send(&mut s, json!({ "cancel": 1 })).await;
    send(&mut s, json!({ "id": 3, "tool": "quick" })).await;
    let mut s = BufReader::new(s);
    read(&mut s).await;
    assert_eq!(read(&mut s).await.unwrap()["id"], 3);
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(dropped.load(Ordering::SeqCst), 1);
    drop(s);
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(dropped.load(Ordering::SeqCst), 2);
    let _ = std::fs::remove_dir_all(d);
}

#[cfg(unix)]
#[tokio::test(flavor = "multi_thread")]
async fn only_this_user_can_read_the_note_or_open_the_socket() {
    use std::os::unix::fs::PermissionsExt;
    let d = dir("mode");
    let (at, _, _) = start(&d);
    soon(&at).await;
    for (p, mode) in [
        (d.clone(), 0o700),
        (note_path(&d), 0o600),
        (PathBuf::from(&at), 0o600),
    ] {
        assert_eq!(
            std::fs::metadata(&p).unwrap().permissions().mode() & 0o777,
            mode,
            "{}",
            p.display()
        );
    }
    let _ = std::fs::remove_dir_all(d);
}
