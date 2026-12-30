// [[B13]] aiInScope, [[mcp-server#The channel]]
//! What differs by system: how the way in is made, and kept to this user.
#[cfg(unix)]
pub use unix::*;
#[cfg(windows)]
pub use windows::*;

#[cfg(unix)]
mod unix {
    use std::io::{self, Write};
    use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
    use std::path::Path;
    use tokio::net::{UnixListener, UnixStream};

    pub fn name(dir: &Path, id: &str) -> String {
        dir.join(format!("agent-{}.sock", &id[..12]))
            .to_string_lossy()
            .into_owned()
    }

    pub fn private_dir(dir: &Path) -> io::Result<()> {
        std::fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(dir)
    }

    pub fn write_private(path: &Path, bytes: &[u8]) -> io::Result<()> {
        let _ = std::fs::remove_file(path);
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(path)?
            .write_all(bytes)
    }

    pub struct Door {
        listener: UnixListener,
        user: u32,
    }

    /// Sockets an app that stopped short left behind: nobody answers at them.
    fn tidy(dir: &Path) {
        for f in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let name = f.file_name();
            let name = name.to_string_lossy();
            if name.starts_with("agent-")
                && name.ends_with(".sock")
                && std::os::unix::net::UnixStream::connect(f.path()).is_err()
            {
                let _ = std::fs::remove_file(f.path());
            }
        }
    }

    impl Door {
        pub fn open(at: &str) -> io::Result<Self> {
            let path = Path::new(at);
            if let Some(dir) = path.parent() {
                private_dir(dir)?;
                tidy(dir);
            }
            let listener = UnixListener::bind(path)?;
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
            let user = std::os::unix::fs::MetadataExt::uid(&std::fs::metadata(path)?);
            Ok(Door { listener, user })
        }

        /// The next caller of this user's: the system says who calls, whatever the socket's folder allows.
        pub async fn next(&mut self) -> io::Result<UnixStream> {
            loop {
                let (stream, _) = self.listener.accept().await?;
                if stream.peer_cred().is_ok_and(|c| c.uid() == self.user) {
                    return Ok(stream);
                }
            }
        }
    }
}

#[cfg(windows)]
mod windows {
    use std::ffi::c_void;
    use std::io;
    use std::path::Path;
    use tokio::net::windows::named_pipe::{NamedPipeServer, ServerOptions};
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Authorization::{
        ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
    };
    use windows_sys::Win32::Security::SECURITY_ATTRIBUTES;

    /// Full use for the pipe's owner, who is this user, and nobody else: a pipe left to its default can be read by
    /// everyone on the computer.
    const OWNER_ONLY: &str = "D:P(A;;GA;;;OW)";

    pub fn name(_dir: &Path, id: &str) -> String {
        format!(r"\\.\pipe\solenoid-{id}")
    }

    /// The app's data folder is under the user's own profile, which other users can't read.
    pub fn private_dir(dir: &Path) -> io::Result<()> {
        std::fs::create_dir_all(dir)
    }

    pub fn write_private(path: &Path, bytes: &[u8]) -> io::Result<()> {
        std::fs::write(path, bytes)
    }

    fn pipe(at: &str, first: bool) -> io::Result<NamedPipeServer> {
        let sddl: Vec<u16> = OWNER_ONLY.encode_utf16().chain([0]).collect();
        let mut descriptor: *mut c_void = std::ptr::null_mut();
        // SAFETY: the text is NUL-terminated and outlives the call; the descriptor it answers is freed below.
        let made = unsafe {
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                sddl.as_ptr(),
                SDDL_REVISION_1,
                &mut descriptor,
                std::ptr::null_mut(),
            )
        };
        if made == 0 {
            return Err(io::Error::last_os_error());
        }
        let mut attributes = SECURITY_ATTRIBUTES {
            nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: descriptor,
            bInheritHandle: 0,
        };
        // SAFETY: the attributes and the descriptor they point to outlive the call, which copies them.
        let server = unsafe {
            ServerOptions::new()
                .first_pipe_instance(first)
                .reject_remote_clients(true)
                .create_with_security_attributes_raw(at, (&raw mut attributes).cast())
        };
        // SAFETY: the conversion allocated it with LocalAlloc, and nothing holds it now.
        unsafe { LocalFree(descriptor) };
        server
    }

    pub struct Door {
        at: String,
        waiting: NamedPipeServer,
    }

    impl Door {
        /// Fails where the name is taken: a program that made it first would be handed the key.
        pub fn open(at: &str) -> io::Result<Self> {
            Ok(Door {
                at: at.into(),
                waiting: pipe(at, true)?,
            })
        }

        pub async fn next(&mut self) -> io::Result<NamedPipeServer> {
            self.waiting.connect().await?;
            // The next one waits before this one is served, so a caller always finds one.
            let next = pipe(&self.at, false)?;
            Ok(std::mem::replace(&mut self.waiting, next))
        }
    }
}
