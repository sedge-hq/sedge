//! What NSH's TSX runtime lacks for sedge, on macOS, Linux and Windows:
//! - `Lines`: a line-oriented client for the daemon's socket (a Unix domain socket, or a named
//!   pipe on Windows). `net` in TSX is TCP only. TSX speaks Effect RPC's NDJSON over it.
//! - `Proc`: child processes with their own environment (the bundled `sedge`, `git`, a shell),
//!   started directly: NSH's `process` has no environment option and no wildcard for programs
//!   that live inside the app bundle.
//! - `Paths`: where things are (the home folder, the app's data folder, the executable, the
//!   daemon's socket for a sedge home).
//! - `Dock`: the macOS Dock icon at run time.

use nsh_core::prelude::*;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, LazyLock, Mutex};

#[native_module("sedge-native")]
fn native(registry: &mut Registry) {
    registry.module::<Lines>().module::<Proc>().module::<Paths>().module::<Dock>();
}

// ---------------------------------------------------------------------------------------------
// Dock

/// The macOS Dock icon, on while a window is open and off while the app lives in the menu bar.
#[module]
pub struct Dock;

#[module]
impl Dock {
    /// Shows the Dock icon (the regular policy) or hides it (accessory: a menu bar app). Elsewhere
    /// it does nothing; resolves whether the policy changed.
    pub async fn set_visible(visible: bool) -> bool {
        #[cfg(target_os = "macos")]
        {
            run_on_main_thread(move || {
                use objc2::runtime::AnyObject;
                use objc2::{class, msg_send};
                unsafe {
                    let app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
                    let policy: isize = if visible { 0 } else { 1 };
                    let ok: bool = msg_send![app, setActivationPolicy: policy];
                    if visible {
                        let _: () = msg_send![app, activateIgnoringOtherApps: true];
                    }
                    ok
                }
            })
            .await
            .unwrap_or(false)
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = visible;
            false
        }
    }

    /// Replaces the Dock (and About panel, app switcher) icon with `png` until the app quits.
    pub async fn set_icon(png: Vec<u8>) -> bool {
        #[cfg(target_os = "macos")]
        {
            run_on_main_thread(move || {
                use objc2::runtime::AnyObject;
                use objc2::{class, msg_send};
                unsafe {
                    let data: *mut AnyObject = msg_send![class!(NSData), dataWithBytes: png.as_ptr().cast::<std::ffi::c_void>(), length: png.len()];
                    let image: *mut AnyObject = msg_send![class!(NSImage), alloc];
                    let image: *mut AnyObject = msg_send![image, initWithData: data];
                    if image.is_null() {
                        return false;
                    }
                    let app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
                    let _: () = msg_send![app, setApplicationIconImage: image];
                    true
                }
            })
            .await
            .unwrap_or(false)
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = png;
            false
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Paths

/// Where things are: home, the app's data folder, the daemon's socket, and small file reads.
#[module]
pub struct Paths;

#[module]
impl Paths {
    /// The user's home folder.
    pub fn home() -> Option<String> {
        home_dir()
    }

    /// The folder this app keeps its own data in (prefs, drafts, titles, snapshots).
    pub fn data() -> Option<String> {
        let home = home_dir()?;
        let dir = if cfg!(target_os = "macos") {
            format!("{home}/Library/Application Support/Sedge")
        } else if cfg!(windows) {
            std::env::var("APPDATA").map(|a| format!("{a}\\Sedge")).unwrap_or_else(|_| format!("{home}\\AppData\\Roaming\\Sedge"))
        } else {
            std::env::var("XDG_DATA_HOME").map(|d| format!("{d}/sedge-desktop")).unwrap_or_else(|_| format!("{home}/.local/share/sedge-desktop"))
        };
        let _ = std::fs::create_dir_all(&dir);
        Some(dir)
    }

    /// The app's own executable, to find what ships beside it (the bundled `sedge`).
    pub fn executable() -> Option<String> {
        std::env::current_exe().ok().map(|p| p.to_string_lossy().into_owned())
    }

    /// The daemon's socket for a sedge home, as `sedgePaths` in packages/core names it.
    pub fn socket(home: String) -> String {
        if cfg!(windows) {
            use sha2::{Digest, Sha256};
            let digest = Sha256::digest(home.as_bytes());
            let hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();
            format!(r"\\.\pipe\sedge-{}", &hex[..12])
        } else {
            format!("{home}/sedge.sock")
        }
    }

    /// Whether `path` is a folder.
    pub fn is_dir(path: String) -> bool {
        std::path::Path::new(&path).is_dir()
    }

    /// Whether `path` is a file.
    pub fn is_file(path: String) -> bool {
        std::path::Path::new(&path).is_file()
    }

    /// A file's size in bytes.
    pub fn size(path: String) -> Option<f64> {
        std::fs::metadata(path).ok().map(|m| m.len() as f64)
    }

    /// Up to `max` bytes of a file, anywhere the user can read: a dropped or mentioned file, a
    /// project's file. NSH's `fs` only reads the folders nsh.json lists.
    pub fn read_bytes(path: String, max: u32) -> Option<Vec<u8>> {
        let file = std::fs::File::open(path).ok()?;
        let mut buf = Vec::new();
        file.take(u64::from(max)).read_to_end(&mut buf).ok()?;
        Some(buf)
    }

    /// The names in a folder.
    pub fn list(path: String) -> Vec<String> {
        std::fs::read_dir(path)
            .map(|entries| entries.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).collect())
            .unwrap_or_default()
    }

    /// "macos", "linux" or "windows".
    pub fn os() -> String {
        std::env::consts::OS.to_owned()
    }
}

fn home_dir() -> Option<String> {
    std::env::var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).ok().filter(|h| !h.is_empty())
}

// ---------------------------------------------------------------------------------------------
// Lines: the daemon's socket

#[cfg(unix)]
type Stream = std::os::unix::net::UnixStream;
#[cfg(windows)]
type Stream = std::fs::File;

#[cfg(unix)]
fn connect(path: &str) -> std::io::Result<(Stream, Stream)> {
    let stream = Stream::connect(path)?;
    let writer = stream.try_clone()?;
    Ok((stream, writer))
}

/// A named pipe opened as a file: Windows gives byte-mode pipes the file API.
#[cfg(windows)]
fn connect(path: &str) -> std::io::Result<(Stream, Stream)> {
    let file = std::fs::OpenOptions::new().read(true).write(true).open(path)?;
    let writer = file.try_clone()?;
    Ok((file, writer))
}

struct Conn {
    reader: Arc<Mutex<BufReader<Stream>>>,
    writer: Stream,
}

static NEXT: AtomicU32 = AtomicU32::new(1);
static CONNS: LazyLock<Mutex<HashMap<u32, Conn>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn read_one<R: BufRead>(reader: &mut R) -> Result<Option<String>, String> {
    let mut line = String::new();
    let n = reader.read_line(&mut line).map_err(|e| e.to_string())?;
    if n == 0 {
        return Ok(None);
    }
    while line.ends_with('\n') || line.ends_with('\r') {
        line.pop();
    }
    Ok(Some(line))
}

/// Newline-delimited text over the daemon's socket (or named pipe).
#[module]
pub struct Lines;

#[module]
impl Lines {
    /// Connects to the socket at `path`; a handle for the other calls.
    pub async fn open(path: String) -> Result<u32, String> {
        let (stream, writer) = blocking(move || connect(&path)).await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())?;
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        CONNS.lock().unwrap().insert(id, Conn { reader: Arc::new(Mutex::new(BufReader::new(stream))), writer });
        Ok(id)
    }

    /// The next line, without its newline; null once the other end closed.
    pub async fn read_line(id: u32) -> Result<Option<String>, String> {
        let reader = CONNS.lock().unwrap().get(&id).map(|c| c.reader.clone()).ok_or_else(|| "closed".to_owned())?;
        blocking(move || read_one(&mut *reader.lock().unwrap())).await.map_err(|e| e.to_string())?
    }

    /// Writes `line` and a newline.
    pub fn write(id: u32, line: String) -> Result<(), String> {
        let mut conns = CONNS.lock().unwrap();
        let conn = conns.get_mut(&id).ok_or_else(|| "closed".to_owned())?;
        conn.writer.write_all(line.as_bytes()).map_err(|e| e.to_string())?;
        conn.writer.write_all(b"\n").map_err(|e| e.to_string())?;
        conn.writer.flush().map_err(|e| e.to_string())
    }

    /// Closes the connection; a pending `readLine` resolves null.
    pub fn close(id: u32) {
        if let Some(conn) = CONNS.lock().unwrap().remove(&id) {
            #[cfg(unix)]
            let _ = conn.writer.shutdown(std::net::Shutdown::Both);
            drop(conn);
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Proc: child processes

struct Child {
    process: Arc<Mutex<std::process::Child>>,
    stdin: Mutex<Option<std::process::ChildStdin>>,
    stdout: Arc<Mutex<BufReader<std::process::ChildStdout>>>,
    stderr: Arc<Mutex<BufReader<std::process::ChildStderr>>>,
}

static CHILDREN: LazyLock<Mutex<HashMap<u32, Arc<Child>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn command(program: &str, args: &[String], cwd: Option<&str>, env: &[String]) -> std::process::Command {
    let mut cmd = std::process::Command::new(program);
    cmd.args(args).envs(env.iter().filter_map(|pair| pair.split_once('=')));
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console window flashing up
    }
    cmd
}

fn child(id: u32) -> Result<Arc<Child>, String> {
    CHILDREN.lock().unwrap().get(&id).cloned().ok_or_else(|| "no such process".to_owned())
}

/// Child processes, each with its own arguments, folder and environment (sedge, pi, the shadow repo).
#[module]
pub struct Proc;

#[module]
impl Proc {
    /// Starts `program` with `args` in `cwd`, its environment the app's plus `env` ("NAME=value"
    /// each); pipes on all three streams. A handle for the other calls.
    pub fn spawn(program: String, args: Vec<String>, cwd: Option<String>, env: Vec<String>) -> Result<u32, String> {
        let mut process = command(&program, &args, cwd.as_deref(), &env)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .map_err(|e| format!("{program}: {e}"))?;
        let stdin = process.stdin.take();
        let stdout = BufReader::new(process.stdout.take().ok_or("no stdout")?);
        let stderr = BufReader::new(process.stderr.take().ok_or("no stderr")?);
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        CHILDREN.lock().unwrap().insert(
            id,
            Arc::new(Child { process: Arc::new(Mutex::new(process)), stdin: Mutex::new(stdin), stdout: Arc::new(Mutex::new(stdout)), stderr: Arc::new(Mutex::new(stderr)) }),
        );
        Ok(id)
    }

    /// The next line it printed; null once its output ended.
    pub async fn read_line(id: u32) -> Result<Option<String>, String> {
        let out = child(id)?.stdout.clone();
        blocking(move || read_one(&mut *out.lock().unwrap())).await.map_err(|e| e.to_string())?
    }

    /// The next line on its error stream; null once it ended.
    pub async fn read_error(id: u32) -> Result<Option<String>, String> {
        let err = child(id)?.stderr.clone();
        blocking(move || read_one(&mut *err.lock().unwrap())).await.map_err(|e| e.to_string())?
    }

    /// Writes `line` and a newline to its input.
    pub fn write(id: u32, line: String) -> Result<(), String> {
        let c = child(id)?;
        let mut stdin = c.stdin.lock().unwrap();
        let pipe = stdin.as_mut().ok_or("input closed")?;
        pipe.write_all(line.as_bytes()).map_err(|e| e.to_string())?;
        pipe.write_all(b"\n").map_err(|e| e.to_string())?;
        pipe.flush().map_err(|e| e.to_string())
    }

    /// Closes its input (it sees end of file).
    pub fn end(id: u32) {
        if let Ok(c) = child(id) {
            c.stdin.lock().unwrap().take();
        }
    }

    /// Stops it.
    pub fn kill(id: u32) {
        if let Ok(c) = child(id) {
            let _ = c.process.lock().unwrap().kill();
        }
    }

    /// Waits for it to end: its exit code (null when a signal ended it).
    pub async fn wait(id: u32) -> Result<Option<i32>, String> {
        let process = child(id)?.process.clone();
        let code = blocking(move || process.lock().unwrap().wait().map(|s| s.code())).await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())?;
        CHILDREN.lock().unwrap().remove(&id);
        Ok(code)
    }

    /// Runs `program` to the end and returns `{"code","stdout","stderr"}` as JSON; killed after
    /// `timeout_ms`.
    pub async fn run(program: String, args: Vec<String>, cwd: Option<String>, env: Vec<String>, timeout_ms: u32) -> Result<String, String> {
        blocking(move || {
            let mut process = command(&program, &args, cwd.as_deref(), &env)
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped())
                .spawn()
                .map_err(|e| format!("{program}: {e}"))?;
            let mut out = process.stdout.take().ok_or("no stdout")?;
            let mut err = process.stderr.take().ok_or("no stderr")?;
            let out_reader = std::thread::spawn(move || {
                let mut buf = Vec::new();
                let _ = out.read_to_end(&mut buf);
                buf
            });
            let err_reader = std::thread::spawn(move || {
                let mut buf = Vec::new();
                let _ = err.read_to_end(&mut buf);
                buf
            });
            let deadline = std::time::Instant::now() + std::time::Duration::from_millis(u64::from(timeout_ms.max(1)));
            let code = loop {
                if let Some(status) = process.try_wait().map_err(|e| e.to_string())? {
                    break status.code();
                }
                if std::time::Instant::now() > deadline {
                    let _ = process.kill();
                    let _ = process.wait();
                    break None;
                }
                std::thread::sleep(std::time::Duration::from_millis(20));
            };
            let stdout = String::from_utf8_lossy(&out_reader.join().unwrap_or_default()).into_owned();
            let stderr = String::from_utf8_lossy(&err_reader.join().unwrap_or_default()).into_owned();
            Ok(format!(
                "{{\"code\":{},\"stdout\":{},\"stderr\":{}}}",
                code.map(|c| c.to_string()).unwrap_or_else(|| "null".into()),
                json_string(&stdout),
                json_string(&stderr)
            ))
        })
        .await
        .map_err(|e| e.to_string())?
    }
}

fn json_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}
