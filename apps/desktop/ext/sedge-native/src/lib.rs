//! What NSH's TSX runtime lacks for sedge, on macOS, Linux and Windows:
//! - `Lines`: a line-oriented client for the daemon's socket (a Unix domain socket, or a named
//!   pipe on Windows). `net` in TSX is TCP only. TSX speaks Effect RPC's NDJSON over it.
//! - `Proc`: child processes with their own environment (the bundled `sedge`, `git`, a shell),
//!   started directly: NSH's `process` has no environment option and no wildcard for programs
//!   that live inside the app bundle.
//! - `Paths`: where things are (the home folder, the app's data folder, the executable, the
//!   daemon's socket for a sedge home).
//! - `Dock`: the macOS Dock icon at run time.
//! - `Display`: Windows' DPI awareness, DPIs and window sizes, for the log.
//! - `Pty`: shells in a pseudo-terminal, for the terminal panel (`pty.rs`).
//! - `Ghostty`: on macOS, the terminal panel drawn by Ghostty itself (`ghostty.rs`).

use nsh_core::prelude::*;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, LazyLock, Mutex};

mod pty;
use pty::Pty;
mod ghostty;
use ghostty::Ghostty;

#[native_module("sedge-native")]
fn native(registry: &mut Registry) {
    registry.module::<Lines>().module::<Proc>().module::<Paths>().module::<Dock>().module::<Display>().module::<Pty>().module::<Ghostty>();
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

// ---------------------------------------------------------------------------------------------
// Display: what Windows says about DPI, for the log

/// The display as Windows reports it, for the log: the process's DPI awareness, the system DPI
/// two ways, the screen, and each of the app's visible windows (its DPI and client size in
/// pixels). Null elsewhere.
#[module]
pub struct Display;

#[module]
impl Display {
    /// JSON: `awareness`, `systemDpi`, `deviceCapsDpi`, `screen` [w, h] and `windows` [{ dpi,
    /// client: [w, h] }] in pixels; null off Windows.
    pub fn report() -> Option<String> {
        #[cfg(windows)]
        {
            Some(display::report())
        }
        #[cfg(not(windows))]
        {
            None
        }
    }
}

#[cfg(windows)]
mod display {
    use windows_sys::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Gdi::{GetDC, GetDeviceCaps, LOGPIXELSX, ReleaseDC};
    use windows_sys::Win32::System::Threading::GetCurrentProcessId;
    use windows_sys::Win32::UI::HiDpi::{
        AreDpiAwarenessContextsEqual, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, GetAwarenessFromDpiAwarenessContext,
        GetDpiForSystem, GetDpiForWindow, GetThreadDpiAwarenessContext,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClientRect, GetSystemMetrics, GetWindowThreadProcessId, IsWindowVisible, SM_CXSCREEN,
        SM_CYSCREEN,
    };

    unsafe extern "system" fn each(hwnd: HWND, found: LPARAM) -> i32 {
        let found = unsafe { &mut *(found as *mut Vec<String>) };
        let mut pid = 0u32;
        // SAFETY: plain queries on a window handle EnumWindows gave.
        unsafe {
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == GetCurrentProcessId() && IsWindowVisible(hwnd) != 0 {
                let mut rect: RECT = std::mem::zeroed();
                GetClientRect(hwnd, &mut rect);
                found.push(format!(
                    r#"{{"dpi":{},"client":[{},{}]}}"#,
                    GetDpiForWindow(hwnd),
                    rect.right - rect.left,
                    rect.bottom - rect.top
                ));
            }
        }
        1
    }

    pub fn report() -> String {
        // SAFETY: plain queries; the screen DC is released.
        unsafe {
            let context = GetThreadDpiAwarenessContext();
            let awareness = if AreDpiAwarenessContextsEqual(context, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) != 0 {
                "per-monitor-v2"
            } else {
                match GetAwarenessFromDpiAwarenessContext(context) {
                    0 => "unaware",
                    1 => "system",
                    2 => "per-monitor",
                    _ => "unknown",
                }
            };
            let dc = GetDC(0 as _);
            let caps = GetDeviceCaps(dc, LOGPIXELSX as _);
            ReleaseDC(0 as _, dc);
            let mut windows: Vec<String> = Vec::new();
            EnumWindows(Some(each), &mut windows as *mut Vec<String> as LPARAM);
            format!(
                r#"{{"awareness":"{awareness}","systemDpi":{},"deviceCapsDpi":{caps},"screen":[{},{}],"windows":[{}]}}"#,
                GetDpiForSystem(),
                GetSystemMetrics(SM_CXSCREEN),
                GetSystemMetrics(SM_CYSCREEN),
                windows.join(",")
            )
        }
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
type Stream = pipe::Pipe;

#[cfg(unix)]
fn connect(path: &str) -> std::io::Result<(Stream, Stream)> {
    let stream = Stream::connect(path)?;
    let writer = stream.try_clone()?;
    Ok((stream, writer))
}

#[cfg(windows)]
fn connect(path: &str) -> std::io::Result<(Stream, Stream)> {
    let pipe = pipe::Pipe::open(path)?;
    Ok((pipe.clone(), pipe))
}

/// The daemon's named pipe, opened for overlapped I/O. Windows serializes synchronous I/O on one
/// file object (and a cloned handle is the same object), so with the pipe opened as a plain file
/// a `readLine` waiting for the daemon held up every write: the first request after connecting
/// never went out, and the TSX thread that called `write` waited forever (0.17.4 on Windows: no
/// clicks, no tray, no second launch). Overlapped, a read and a write go on at once.
#[cfg(windows)]
mod pipe {
    use std::io;
    use std::sync::Arc;
    use windows_sys::Win32::Foundation::{
        CloseHandle, ERROR_BROKEN_PIPE, ERROR_HANDLE_EOF, ERROR_IO_PENDING, ERROR_OPERATION_ABORTED,
        ERROR_PIPE_NOT_CONNECTED, GetLastError, HANDLE, INVALID_HANDLE_VALUE,
    };
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, FILE_FLAG_OVERLAPPED, FILE_GENERIC_READ, FILE_GENERIC_WRITE, OPEN_EXISTING, ReadFile, WriteFile,
    };
    use windows_sys::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};
    use windows_sys::Win32::System::Threading::CreateEventW;

    /// A handle, closed when dropped.
    struct Owned(isize);

    impl Owned {
        fn raw(&self) -> HANDLE {
            self.0 as HANDLE
        }
    }

    impl Drop for Owned {
        fn drop(&mut self) {
            // SAFETY: the handle is ours, and closed once.
            unsafe { CloseHandle(self.raw()) };
        }
    }

    /// Both ends of the client's connection share the handle: reads and writes go on at once.
    #[derive(Clone)]
    pub struct Pipe(Arc<Owned>);

    impl Pipe {
        pub fn open(path: &str) -> io::Result<Pipe> {
            let wide: Vec<u16> = path.encode_utf16().chain(Some(0)).collect();
            // SAFETY: a NUL-terminated path; no security attributes or template.
            let handle = unsafe {
                CreateFileW(
                    wide.as_ptr(),
                    FILE_GENERIC_READ | FILE_GENERIC_WRITE,
                    0,
                    std::ptr::null(),
                    OPEN_EXISTING,
                    FILE_FLAG_OVERLAPPED,
                    0 as _,
                )
            };
            if handle == INVALID_HANDLE_VALUE {
                return Err(io::Error::last_os_error());
            }
            Ok(Pipe(Arc::new(Owned(handle as isize))))
        }

        /// One read or write, waited for on an event of its own.
        fn transfer(&self, read: bool, buffer: *mut u8, len: usize) -> io::Result<usize> {
            // SAFETY: a manual-reset event, unnamed.
            let event = unsafe { CreateEventW(std::ptr::null(), 1, 0, std::ptr::null()) };
            if event as isize == 0 {
                return Err(io::Error::last_os_error());
            }
            let event = Owned(event as isize);
            // SAFETY: OVERLAPPED is plain data; zeroed is its start state.
            let mut overlapped: OVERLAPPED = unsafe { std::mem::zeroed() };
            overlapped.hEvent = event.raw();
            let len = len.min(u32::MAX as usize) as u32;
            let handle = self.0.raw();
            // SAFETY: `buffer` holds `len` bytes and outlives the call, which is waited for below.
            let started = unsafe {
                if read {
                    ReadFile(handle, buffer, len, std::ptr::null_mut(), &mut overlapped)
                } else {
                    WriteFile(handle, buffer as *const u8, len, std::ptr::null_mut(), &mut overlapped)
                }
            };
            if started == 0 {
                // SAFETY: plain call.
                let error = unsafe { GetLastError() };
                if error != ERROR_IO_PENDING {
                    return ended(read, error);
                }
            }
            let mut done = 0u32;
            // SAFETY: the operation started above, on this handle and OVERLAPPED; waits for it.
            if unsafe { GetOverlappedResult(handle, &overlapped, &mut done, 1) } == 0 {
                // SAFETY: plain call.
                return ended(read, unsafe { GetLastError() });
            }
            Ok(done as usize)
        }

        /// Ends what is pending on the pipe (a read waiting for the daemon): it reads the end.
        pub fn cancel(&self) {
            // SAFETY: plain call on our handle; null cancels all of its I/O.
            unsafe { CancelIoEx(self.0.raw(), std::ptr::null()) };
        }
    }

    /// A closed or cancelled pipe is the end of a read; anything else is an error.
    fn ended(read: bool, error: u32) -> io::Result<usize> {
        let end = matches!(
            error,
            ERROR_BROKEN_PIPE | ERROR_PIPE_NOT_CONNECTED | ERROR_OPERATION_ABORTED | ERROR_HANDLE_EOF
        );
        if read && end { Ok(0) } else { Err(io::Error::from_raw_os_error(error as i32)) }
    }

    impl io::Read for Pipe {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            if buf.is_empty() {
                return Ok(0);
            }
            self.transfer(true, buf.as_mut_ptr(), buf.len())
        }
    }

    impl io::Write for Pipe {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            if buf.is_empty() {
                return Ok(0);
            }
            self.transfer(false, buf.as_ptr() as *mut u8, buf.len())
        }

        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    #[cfg(test)]
    mod tests {
        use super::Pipe;
        use std::io::{BufRead, BufReader, Read, Write};
        use std::os::windows::io::FromRawHandle;
        use std::sync::mpsc;
        use std::time::Duration;
        use windows_sys::Win32::Foundation::{ERROR_PIPE_CONNECTED, GetLastError, INVALID_HANDLE_VALUE};
        use windows_sys::Win32::Storage::FileSystem::PIPE_ACCESS_DUPLEX;
        use windows_sys::Win32::System::Pipes::{
            ConnectNamedPipe, CreateNamedPipeW, PIPE_READMODE_BYTE, PIPE_TYPE_BYTE, PIPE_WAIT,
        };

        /// A one-client server like the daemon's: it answers each line with `ok <line>`.
        fn server(name: &str) -> std::thread::JoinHandle<()> {
            let wide: Vec<u16> = name.encode_utf16().chain(Some(0)).collect();
            // SAFETY: a NUL-terminated name; default security.
            let handle = unsafe {
                CreateNamedPipeW(
                    wide.as_ptr(),
                    PIPE_ACCESS_DUPLEX,
                    PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT,
                    1,
                    4096,
                    4096,
                    0,
                    std::ptr::null(),
                )
            };
            assert!(handle != INVALID_HANDLE_VALUE, "the test's pipe server didn't start");
            let handle = handle as isize;
            std::thread::spawn(move || {
                // SAFETY: the pipe made above; a client that connected first is connected too.
                let connected = unsafe { ConnectNamedPipe(handle as _, std::ptr::null_mut()) } != 0
                    || unsafe { GetLastError() } == ERROR_PIPE_CONNECTED;
                assert!(connected);
                // SAFETY: the handle is ours from here on.
                let file = unsafe { std::fs::File::from_raw_handle(handle as _) };
                let mut writer = file.try_clone().unwrap();
                for line in BufReader::new(file).lines() {
                    let Ok(line) = line else { break };
                    writer.write_all(format!("ok {line}\n").as_bytes()).unwrap();
                }
            })
        }

        #[test]
        fn writes_while_a_read_waits() {
            let name = format!(r"\\.\pipe\sedge-native-test-{}", std::process::id());
            let _server = server(&name);
            let pipe = Pipe::open(&name).unwrap();
            // The client's reader waits for a line, as `readLine` does right after connecting.
            let (lines, got) = mpsc::channel();
            let reader = pipe.clone();
            std::thread::spawn(move || {
                let mut reader = BufReader::new(reader);
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                lines.send(line).unwrap();
            });
            std::thread::sleep(Duration::from_millis(200));
            // A write with that read pending: it used to wait for the read, which waited for it.
            let (wrote, written) = mpsc::channel();
            let mut writer = pipe.clone();
            std::thread::spawn(move || {
                writer.write_all(b"hello\n").unwrap();
                wrote.send(()).unwrap();
            });
            written.recv_timeout(Duration::from_secs(5)).expect("the write waited for the read");
            assert_eq!(got.recv_timeout(Duration::from_secs(5)).unwrap(), "ok hello\n");
        }

        #[test]
        fn a_cancelled_read_is_the_end() {
            let name = format!(r"\\.\pipe\sedge-native-test-cancel-{}", std::process::id());
            let _server = server(&name);
            let pipe = Pipe::open(&name).unwrap();
            let (ended, end) = mpsc::channel();
            let mut reader = pipe.clone();
            std::thread::spawn(move || {
                let mut buf = [0u8; 16];
                ended.send(reader.read(&mut buf).unwrap()).unwrap();
            });
            std::thread::sleep(Duration::from_millis(200));
            pipe.cancel();
            assert_eq!(end.recv_timeout(Duration::from_secs(5)).unwrap(), 0);
        }
    }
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
            #[cfg(windows)]
            conn.writer.cancel();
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
