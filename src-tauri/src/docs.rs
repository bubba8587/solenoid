// [[D103]] folderOnDisk; tree/specs/documents/workspace-tree.md
//! The Documents folder's folders, and the files the system's Open with hands the app.
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// `rel` below `root`, refused unless every part is a plain, unhidden name.
fn below(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let plain = !rel.is_empty()
        && Path::new(rel).components().all(|c| match c {
            Component::Normal(n) => !n.to_string_lossy().starts_with('.'),
            _ => false,
        });
    if plain {
        Ok(root.join(rel))
    } else {
        Err(format!("\"{rel}\" isn't a folder name"))
    }
}

/// Moves the folder `from` to `to`, both below `root`, with everything in it; never onto a folder already there.
fn move_dir(root: &Path, from: &str, to: &str) -> Result<(), String> {
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    let source = below(&root, from)?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if !source.is_dir() || source == root || !source.starts_with(&root) {
        return Err(format!("{from} isn't a folder in the Documents folder"));
    }
    let target = below(&root, to)?;
    let parent = target.parent().unwrap_or(&root);
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let parent = parent.canonicalize().map_err(|e| e.to_string())?;
    if !parent.starts_with(&root) || parent.starts_with(&source) {
        return Err(format!("{to} isn't a place in the Documents folder"));
    }
    // Where names compare without case, a change of case alone finds the folder itself there.
    if let Ok(there) = target.canonicalize()
        && there != source
    {
        return Err("a folder with that name is already there".into());
    }
    std::fs::rename(&source, &target).map_err(|e| e.to_string())
}

/// The Navigator's folder rename and move. The Documents folder has to be one the app may write: in the home folder and
/// not hidden, or picked by the user in a dialog.
#[tauri::command]
pub async fn move_folder(
    app: AppHandle,
    root: String,
    from: String,
    to: String,
) -> Result<(), String> {
    use tauri_plugin_fs::FsExt;
    let root = PathBuf::from(root);
    let real = root.canonicalize().map_err(|e| e.to_string())?;
    let at_home = app
        .path()
        .home_dir()
        .ok()
        .and_then(|h| h.canonicalize().ok())
        .and_then(|h| {
            real.strip_prefix(h)
                .ok()
                .map(|r| below(Path::new(""), &r.to_string_lossy()).is_ok())
        })
        .unwrap_or(false);
    if !at_home && !app.fs_scope().is_allowed(&root) {
        return Err("Solenoid can't move folders there".into());
    }
    move_dir(&real, &from, &to)
}

/// Files handed over by Open with, until the page takes them.
#[derive(Default)]
pub struct Opened(Mutex<Vec<PathBuf>>);

/// What Open with can hand over: a document, or a table that opens as a new one.
const OPENS: [&str; 5] = ["json", "xlsx", "xlsm", "csv", "parquet"];

/// The files of those kinds named in a launch's arguments (the program itself left out), each as a full path.
fn files_in(args: &[String], cwd: &Path) -> Vec<PathBuf> {
    args.iter()
        .skip(1)
        .map(|a| cwd.join(a))
        .filter(|p| {
            p.extension()
                .is_some_and(|e| OPENS.iter().any(|k| e.eq_ignore_ascii_case(k)))
                && p.is_file()
        })
        .collect()
}

/// Queues the files a launch named, letting the page read and write each: naming one is the user's pick of it, as in
/// the Open dialog. True when there were any.
pub fn receive(app: &AppHandle, args: &[String], cwd: &Path) -> bool {
    use tauri_plugin_fs::FsExt;
    let files = files_in(args, cwd);
    for f in &files {
        let _ = app.fs_scope().allow_file(f);
    }
    let any = !files.is_empty();
    if let Ok(mut q) = app.state::<Opened>().0.lock() {
        q.extend(files);
    }
    any
}

#[tauri::command]
pub fn take_opened_files(opened: tauri::State<'_, Opened>) -> Vec<PathBuf> {
    opened
        .0
        .lock()
        .map(|mut q| std::mem::take(&mut *q))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("solenoid-docs-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("Finance/2026")).unwrap();
        std::fs::write(dir.join("Finance/2026/Q3.json"), "{}").unwrap();
        dir
    }

    #[test]
    fn a_folder_moves_whole_and_makes_its_new_parents() {
        let root = scratch("move");
        move_dir(&root, "Finance", "Work/Money").unwrap();
        assert!(root.join("Work/Money/2026/Q3.json").is_file());
        assert!(!root.join("Finance").exists());
    }

    #[test]
    fn a_folder_never_lands_on_another_or_inside_itself() {
        let root = scratch("clash");
        std::fs::create_dir_all(root.join("Money")).unwrap();
        assert!(move_dir(&root, "Finance", "Money").is_err());
        assert!(move_dir(&root, "Finance", "Finance/Inner").is_err());
        assert!(root.join("Finance/2026/Q3.json").is_file());
    }

    #[test]
    fn a_path_out_of_the_folder_is_refused() {
        let root = scratch("escape");
        for bad in ["..", "../x", "/etc", "", ".git", "Finance/../.."] {
            assert!(move_dir(&root, bad, "Taken").is_err(), "from {bad}");
            assert!(move_dir(&root, "Finance", bad).is_err(), "to {bad}");
        }
        assert!(root.join("Finance/2026/Q3.json").is_file());
    }

    #[test]
    fn a_launch_hands_over_the_files_it_names() {
        let root = scratch("args");
        std::fs::write(root.join("Plan.JSON"), "{}").unwrap();
        std::fs::write(root.join("sales.xlsx"), "").unwrap();
        std::fs::write(root.join("notes.txt"), "").unwrap();
        let args = [
            "solenoid.json",
            "--flag",
            "Plan.JSON",
            "notes.txt",
            "sales.xlsx",
            "gone.json",
        ]
        .map(String::from);
        assert_eq!(
            files_in(&args, &root),
            vec![root.join("Plan.JSON"), root.join("sales.xlsx")]
        );
    }
}
