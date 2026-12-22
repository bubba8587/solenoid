// [[B2]] webTryDesktopFull; tree/specs/platform/desktop-updates.md
//! Updating the app from the app, off its GitHub releases. The Windows build is one exe with no installer, which Tauri's
//! own updater can't replace, so this swaps the file: a running exe can be renamed, not overwritten.
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

const RELEASES: &str = "https://api.github.com/repos/bubba8587/solenoid/releases?per_page=30";
/// What this build was published as (`1.7`, `1.7-preview.5`), set by desktop-build.yml; none in a build made elsewhere.
const BUILT_AS: Option<&str> = option_env!("SOLENOID_RELEASE");
const ASSET: &str = if cfg!(windows) {
    "-windows-x64.exe"
} else {
    "-linux-amd64.deb"
};
const MAX_BYTES: u64 = 400 << 20;

/// Ordered as released: `1.7-preview.2` < `1.7-preview.10` < `1.7` = `1.7.0` < `1.7.1`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
struct Version {
    number: [u32; 3],
    /// A preview's number; a full release comes after every preview of it.
    preview: u32,
}

impl Version {
    fn parse(s: &str) -> Option<Version> {
        let s = s.trim().trim_start_matches('v');
        let (number, preview) = match s.split_once("-preview.") {
            Some((n, p)) => (n, p.parse().ok()?),
            None => (s, u32::MAX),
        };
        let mut out = [0; 3];
        let parts: Vec<&str> = number.split('.').collect();
        if parts.len() < 2 || parts.len() > 3 {
            return None;
        }
        for (slot, p) in out.iter_mut().zip(parts) {
            *slot = p.parse().ok()?;
        }
        Some(Version {
            number: out,
            preview,
        })
    }
    fn is_preview(self) -> bool {
        self.preview != u32::MAX
    }
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    html_url: String,
    assets: Vec<Asset>,
}

#[derive(Deserialize, Clone)]
struct Asset {
    name: String,
    size: u64,
    browser_download_url: String,
    digest: Option<String>,
}

/// The newest release on a track that is newer than `current`. Main takes full releases; the preview track takes
/// whichever is newest, so it lands on the full release when that comes out.
fn newest(releases: &[Release], previews: bool, current: Version) -> Option<(&Release, &Asset)> {
    releases
        .iter()
        .filter(|r| !r.draft)
        .filter_map(|r| Some((Version::parse(&r.tag_name)?, r)))
        .filter(|(v, _)| *v > current && (previews || !v.is_preview()))
        .filter_map(|(v, r)| Some((v, r, r.assets.iter().find(|a| a.name.ends_with(ASSET))?)))
        .max_by_key(|(v, ..)| *v)
        .map(|(_, r, a)| (r, a))
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("Solenoid")
        .https_only(true)
        .connect_timeout(std::time::Duration::from_secs(15))
        .read_timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())
}

async fn releases(client: &reqwest::Client) -> Result<Vec<Release>, String> {
    let reply = client
        .get(RELEASES)
        .send()
        .await
        .map_err(|_| "GitHub can't be reached".to_string())?;
    if !reply.status().is_success() {
        return Err(format!("GitHub answered {}", reply.status().as_u16()));
    }
    let text = reply.text().await.map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    version: String,
    page: String,
    /// Whether the app can put it in place itself; elsewhere the page is where to get it.
    installs: bool,
}

/// What this build was published as, or null for one made elsewhere, which never updates itself.
#[tauri::command]
pub fn built_as() -> Option<&'static str> {
    BUILT_AS.filter(|v| Version::parse(v).is_some())
}

fn current() -> Result<Version, String> {
    built_as()
        .and_then(Version::parse)
        .ok_or_else(|| "this build wasn't published as a release".to_string())
}

#[tauri::command]
pub async fn update_check(previews: bool) -> Result<Option<Found>, String> {
    let current = current()?;
    let list = releases(&client()?).await?;
    Ok(newest(&list, previews, current).map(|(r, _)| Found {
        version: r.tag_name.trim_start_matches('v').to_string(),
        page: r.html_url.clone(),
        installs: cfg!(windows),
    }))
}

/// Downloads release `version` and puts it in this exe's place; the running app is the old one until it restarts.
#[tauri::command]
pub async fn update_install(version: String) -> Result<(), String> {
    if !cfg!(windows) {
        return Err("only the Windows app replaces itself".into());
    }
    let client = client()?;
    let list = releases(&client).await?;
    // Looked up again, newer than this build and by its own number, so the page can name no other file.
    let (_, asset) = list
        .iter()
        .filter(|r| Version::parse(&r.tag_name) == Version::parse(&version))
        .find_map(|r| newest(std::slice::from_ref(r), true, current().ok()?))
        .ok_or("that release is gone")?;
    let bytes = download(&client, asset).await?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || swap(&exe, &bytes))
        .await
        .map_err(|e| e.to_string())?
}

async fn download(client: &reqwest::Client, asset: &Asset) -> Result<Vec<u8>, String> {
    let want = asset
        .digest
        .as_deref()
        .and_then(|d| d.strip_prefix("sha256:"))
        .ok_or("the release has no checksum")?;
    if asset.size > MAX_BYTES {
        return Err("the download is too large".into());
    }
    let mut reply = client
        .get(&asset.browser_download_url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| "the download failed".to_string())?;
    let mut bytes = Vec::with_capacity(asset.size as usize);
    while let Some(chunk) = reply
        .chunk()
        .await
        .map_err(|_| "the download was cut off".to_string())?
    {
        bytes.extend_from_slice(&chunk);
        if bytes.len() as u64 > asset.size {
            break;
        }
    }
    check(&bytes, asset.size, want)?;
    Ok(bytes)
}

fn check(bytes: &[u8], size: u64, sha256: &str) -> Result<(), String> {
    let got: String = Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if bytes.len() as u64 == size && got.eq_ignore_ascii_case(sha256) {
        Ok(())
    } else {
        Err("the download doesn't match the release's checksum".into())
    }
}

fn beside(exe: &Path, tail: &str) -> PathBuf {
    let mut name = exe.file_name().unwrap_or_default().to_os_string();
    name.push(tail);
    exe.with_file_name(name)
}

/// Puts `bytes` where `exe` is, under the same name so shortcuts keep working. The one it replaces waits beside it as
/// `.old` until the next start, and comes back if the new one can't take its place.
fn swap(exe: &Path, bytes: &[u8]) -> Result<(), String> {
    let (fresh, old) = (beside(exe, ".new"), beside(exe, ".old"));
    let written = std::fs::write(&fresh, bytes);
    if let Err(e) = written {
        let _ = std::fs::remove_file(&fresh);
        return Err(format!("couldn't write beside {}: {e}", exe.display()));
    }
    let _ = std::fs::remove_file(&old);
    let moved = std::fs::rename(exe, &old).and_then(|()| {
        std::fs::rename(&fresh, exe).inspect_err(|_| {
            let _ = std::fs::rename(&old, exe);
        })
    });
    moved.map_err(|e| {
        let _ = std::fs::remove_file(&fresh);
        format!("couldn't replace {}: {e}", exe.display())
    })
}

/// Drops the exe the last update replaced.
pub fn tidy() {
    if cfg!(windows)
        && let Ok(exe) = std::env::current_exe()
    {
        let _ = std::fs::remove_file(beside(&exe, ".old"));
    }
}

#[tauri::command]
pub fn update_restart(app: tauri::AppHandle) {
    app.request_restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(s: &str) -> Version {
        Version::parse(s).unwrap()
    }

    fn list(tags: &[&str]) -> Vec<Release> {
        tags.iter()
            .map(|t| Release {
                tag_name: t.to_string(),
                draft: false,
                html_url: format!("https://example.com/{t}"),
                assets: vec![Asset {
                    name: format!("solenoid{ASSET}"),
                    size: 3,
                    browser_download_url: String::new(),
                    digest: None,
                }],
            })
            .collect()
    }

    fn pick(l: &[Release], previews: bool, at: &str) -> Option<String> {
        newest(l, previews, v(at)).map(|(r, _)| r.tag_name.clone())
    }

    #[test]
    fn versions_order_as_they_were_released() {
        assert!(v("1.7-preview.2") < v("v1.7-preview.10"));
        assert!(v("1.7-preview.10") < v("1.7"));
        assert_eq!(v("v1.7"), v("1.7.0"));
        assert!(v("1.6.2") < v("1.7-preview.1") && v("1.7") < v("1.7.1"));
        for bad in [
            "",
            "1",
            "1.7-beta",
            "bleeding-edge",
            "1.7.0.1",
            "1.7-preview.",
        ] {
            assert!(Version::parse(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn main_takes_full_releases_and_preview_takes_the_newest() {
        let l = list(&[
            "v1.7-preview.5",
            "v1.7-preview.10",
            "v1.6.2",
            "v1.6.1",
            "nightly",
        ]);
        assert_eq!(pick(&l, false, "1.6.1").as_deref(), Some("v1.6.2"));
        assert_eq!(pick(&l, true, "1.6.1").as_deref(), Some("v1.7-preview.10"));
        assert_eq!(pick(&l, true, "1.7-preview.10"), None);
        // A preview on the main track waits for the full release, and never goes back to an older one.
        assert_eq!(pick(&l, false, "1.7-preview.5"), None);
        let l = list(&["v1.7.0", "v1.7-preview.10"]);
        assert_eq!(pick(&l, false, "1.7-preview.5").as_deref(), Some("v1.7.0"));
        assert_eq!(pick(&l, true, "1.7-preview.10").as_deref(), Some("v1.7.0"));
    }

    #[test]
    fn a_release_without_this_platforms_file_or_still_a_draft_is_passed_over() {
        let mut l = list(&["v1.8", "v1.9", "v1.7"]);
        l[0].assets.clear();
        l[1].draft = true;
        assert_eq!(pick(&l, false, "1.6").as_deref(), Some("v1.7"));
    }

    #[test]
    fn a_download_has_to_match_its_checksum() {
        let sum = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assert!(check(b"abc", 3, sum).is_ok());
        assert!(check(b"abd", 3, sum).is_err());
        assert!(check(b"abc", 4, sum).is_err());
    }

    #[test]
    fn a_swap_leaves_the_new_file_under_the_old_name() {
        let dir = std::env::temp_dir().join(format!("solenoid-swap-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("solenoid-1.7.exe");
        std::fs::write(&exe, "one").unwrap();
        for (next, last) in [("two", "one"), ("three", "two")] {
            swap(&exe, next.as_bytes()).unwrap();
            assert_eq!(std::fs::read_to_string(&exe).unwrap(), next);
            assert_eq!(std::fs::read_to_string(beside(&exe, ".old")).unwrap(), last);
            assert!(!beside(&exe, ".new").exists());
        }
        // Nothing to replace: refused, and no stray file is left.
        let gone = dir.join("gone.exe");
        assert!(swap(&gone, b"x").is_err());
        assert!(!gone.exists() && !beside(&gone, ".new").exists());
    }
}
