// [[C132]] workspaceTree; tree/specs/documents/workspace-tree.md
//! Lists Solenoid under Explorer's Open with for the files it opens (`docs.rs`). The Windows build is one exe with no installer, so the
//! app writes this itself at each start, which also follows an exe that moved. For this user alone, and never the
//! default: `OpenWithProgids` only adds a choice.
use std::os::windows::ffi::OsStrExt;
use windows_sys::Win32::Foundation::ERROR_SUCCESS;
use windows_sys::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};
use windows_sys::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};

/// Each kind's id, the name Explorer shows for it, and its extensions.
const KINDS: [(&str, &str, &[&str]); 2] = [
    ("Solenoid.Graph", "Solenoid graph", &["json"]),
    (
        "Solenoid.Table",
        "Table",
        &["xlsx", "xlsm", "csv", "parquet"],
    ),
];

fn wide(s: impl AsRef<std::ffi::OsStr>) -> Vec<u16> {
    s.as_ref().encode_wide().chain([0]).collect()
}

/// Sets a text value under `HKEY_CURRENT_USER\Software\Classes`, making its key.
fn set(key: &str, name: Option<&str>, value: &std::ffi::OsStr) -> bool {
    let key = wide(format!("Software\\Classes\\{key}"));
    let name = name.map(wide);
    let value = wide(value);
    // SAFETY: every pointer is to a NUL-terminated buffer that outlives the call, and the size is the value's own.
    let r = unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            key.as_ptr(),
            name.as_ref().map_or(std::ptr::null(), |n| n.as_ptr()),
            REG_SZ,
            value.as_ptr().cast(),
            (value.len() * 2) as u32,
        )
    };
    r == ERROR_SUCCESS
}

pub fn register() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let quoted = |tail: &str| {
        let mut s = std::ffi::OsString::from("\"");
        s.push(&exe);
        s.push(tail);
        s
    };
    let mut done = false;
    for (id, name, extensions) in KINDS {
        done |= set(id, None, name.as_ref())
            && set(
                &format!("{id}\\Application"),
                Some("ApplicationName"),
                "Solenoid".as_ref(),
            )
            && set(&format!("{id}\\DefaultIcon"), None, &quoted("\",0"))
            && set(
                &format!("{id}\\shell\\open\\command"),
                None,
                &quoted("\" \"%1\""),
            )
            && extensions
                .iter()
                .all(|e| set(&format!(".{e}\\OpenWithProgids"), Some(id), "".as_ref()));
    }
    if done {
        // SAFETY: SHCNF_IDLIST with null items is the documented call for a changed association.
        unsafe {
            SHChangeNotify(
                SHCNE_ASSOCCHANGED as i32,
                SHCNF_IDLIST,
                std::ptr::null(),
                std::ptr::null(),
            )
        };
    }
}
