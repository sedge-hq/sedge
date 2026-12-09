//! `Pty`: shells in a pseudo-terminal, for the app's terminal panel. A pty (and ConPTY on Windows)
//! gives the shell a real terminal: colours, line editing, full-screen programs, a size it is told
//! of. Output comes back as text, cut only between characters, for the terminal in the web view.

use nsh_core::prelude::*;
use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, LazyLock, Mutex};

struct Term {
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
    /// The pty's output, and the start of a character a read cut in two.
    reader: Arc<Mutex<(Box<dyn Read + Send>, Vec<u8>)>>,
    child: Arc<Mutex<Box<dyn portable_pty::Child + Send + Sync>>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
}

static NEXT: AtomicU32 = AtomicU32::new(1);
static TERMS: LazyLock<Mutex<HashMap<u32, Arc<Term>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn term(id: u32) -> Result<Arc<Term>, String> {
    TERMS.lock().unwrap().get(&id).cloned().ok_or_else(|| "no such terminal".to_owned())
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { rows: rows.max(1), cols: cols.max(1), pixel_width: 0, pixel_height: 0 }
}

/// The text in `buf` up to the last whole character; what's left is the start of one still coming.
/// Bytes that aren't UTF-8 at all come out as U+FFFD, as a terminal shows them.
pub(crate) fn whole_text(buf: &mut Vec<u8>) -> String {
    match std::str::from_utf8(buf) {
        Ok(text) => {
            let text = text.to_owned();
            buf.clear();
            text
        }
        Err(e) if e.error_len().is_none() => {
            let valid = e.valid_up_to();
            let text = String::from_utf8_lossy(&buf[..valid]).into_owned();
            buf.drain(..valid);
            text
        }
        Err(_) => {
            // Something invalid before the end: keep a cut character at the end for the next read.
            let keep = incomplete_tail(buf);
            let cut = buf.len() - keep;
            let text = String::from_utf8_lossy(&buf[..cut]).into_owned();
            buf.drain(..cut);
            text
        }
    }
}

/// How many bytes at the end start a UTF-8 character that isn't finished yet.
fn incomplete_tail(buf: &[u8]) -> usize {
    for back in 1..=3.min(buf.len()) {
        let byte = buf[buf.len() - back];
        if byte & 0xC0 == 0x80 {
            continue; // a continuation byte: look further back for its lead
        }
        let wants = match byte {
            b if b & 0xE0 == 0xC0 => 2,
            b if b & 0xF0 == 0xE0 => 3,
            b if b & 0xF8 == 0xF0 => 4,
            _ => return 0,
        };
        return if wants > back { back } else { 0 };
    }
    0
}

/// Shells in a pseudo-terminal, for the terminal panel: start one, read what it prints, type into it,
/// resize it, stop it.
#[module]
pub struct Pty;

/// You, as your account says (not the app's environment, which an app started from the Finder, a
/// launcher or a test may not carry): your name, home folder and login shell, as `login` sets them
/// up for Terminal.
#[cfg(unix)]
pub(crate) fn account() -> Option<(String, String, String)> {
    use std::ffi::CStr;
    let mut pwd: libc::passwd = unsafe { std::mem::zeroed() };
    let mut buf = vec![0 as libc::c_char; 16 * 1024];
    let mut found: *mut libc::passwd = std::ptr::null_mut();
    let rc = unsafe { libc::getpwuid_r(libc::getuid(), &mut pwd, buf.as_mut_ptr(), buf.len(), &mut found) };
    if rc != 0 || found.is_null() {
        return None;
    }
    let text = |p: *const libc::c_char| if p.is_null() { String::new() } else { unsafe { CStr::from_ptr(p) }.to_string_lossy().into_owned() };
    Some((text(pwd.pw_name), text(pwd.pw_dir), text(pwd.pw_shell)))
}

/// Your shell and its arguments: your login shell (an app started from the Finder or a
/// launcher has a bare PATH; the login shell reads your profile), PowerShell on Windows.
pub(crate) fn shell_for(windows: bool, shell: Option<String>, mac: bool) -> Vec<String> {
    if windows {
        return vec!["powershell.exe".into(), "-NoLogo".into()];
    }
    let program = shell.filter(|s| !s.trim().is_empty()).unwrap_or_else(|| if mac { "/bin/zsh".into() } else { "/bin/bash".into() });
    vec![program, "-l".into()]
}

#[module]
impl Pty {
    /// The shell to start, then its arguments: your account's login shell, else `$SHELL`.
    pub fn shell() -> Vec<String> {
        #[cfg(unix)]
        let shell = account().map(|(_, _, shell)| shell).filter(|s| !s.is_empty()).or_else(|| std::env::var("SHELL").ok());
        #[cfg(not(unix))]
        let shell = None;
        shell_for(cfg!(windows), shell, cfg!(target_os = "macos"))
    }

    /// Your home folder, as your account says; else the app's HOME (USERPROFILE on Windows).
    pub fn home() -> Option<String> {
        #[cfg(unix)]
        if let Some((_, home, _)) = account().filter(|(_, home, _)| !home.is_empty()) {
            return Some(home);
        }
        std::env::var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).ok()
    }

    /// Starts `program` with `args` in `cwd` in a terminal `cols` by `rows`, its environment the
    /// app's plus `env` ("NAME=value" each). A handle for the other calls.
    pub fn open(program: String, args: Vec<String>, cwd: Option<String>, env: Vec<String>, cols: u32, rows: u32) -> Result<u32, String> {
        let pair = native_pty_system().openpty(size(cols as u16, rows as u16)).map_err(|e| e.to_string())?;
        let mut cmd = CommandBuilder::new(&program);
        cmd.args(&args);
        if let Some(dir) = cwd {
            cmd.cwd(dir);
        }
        // An app started from the Finder has no locale: without one the shell mangles what isn't ASCII.
        #[cfg(unix)]
        if std::env::var_os("LANG").is_none() && std::env::var_os("LC_ALL").is_none() {
            cmd.env("LANG", "en_US.UTF-8");
        }
        // Your home, name and shell as your account has them, so your shell reads your profile.
        #[cfg(unix)]
        if let Some((name, home, shell)) = account() {
            cmd.env("HOME", home);
            cmd.env("USER", &name);
            cmd.env("LOGNAME", name);
            if !shell.is_empty() {
                cmd.env("SHELL", shell);
            }
        }
        for (name, value) in env.iter().filter_map(|pair| pair.split_once('=')) {
            cmd.env(name, value);
        }
        let child = pair.slave.spawn_command(cmd).map_err(|e| format!("{program}: {e}"))?;
        // Only the shell holds the terminal's other end now, so its output ends when the shell does.
        drop(pair.slave);
        let reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let writer = pair.master.take_writer().map_err(|e| e.to_string())?;
        let killer = child.clone_killer();
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        TERMS.lock().unwrap().insert(
            id,
            Arc::new(Term {
                master: Mutex::new(pair.master),
                writer: Mutex::new(writer),
                reader: Arc::new(Mutex::new((reader, Vec::new()))),
                child: Arc::new(Mutex::new(child)),
                killer: Mutex::new(killer),
            }),
        );
        Ok(id)
    }

    /// What it printed since the last read, whole characters only; null once it's done.
    pub async fn read(id: u32) -> Result<Option<String>, String> {
        let reader = term(id)?.reader.clone();
        blocking(move || {
            let mut guard = reader.lock().unwrap();
            let (reader, pending) = &mut *guard;
            let mut buf = [0u8; 65536];
            loop {
                // An error is the end too: Linux reports the shell's end as one (EIO).
                let n = reader.read(&mut buf).unwrap_or(0);
                if n == 0 {
                    if pending.is_empty() {
                        return Ok(None);
                    }
                    let rest = String::from_utf8_lossy(pending).into_owned();
                    pending.clear();
                    return Ok(Some(rest));
                }
                pending.extend_from_slice(&buf[..n]);
                let text = whole_text(pending);
                if !text.is_empty() {
                    return Ok(Some(text));
                }
            }
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Types `data` (keys as the terminal encodes them, pasted text).
    pub fn write(id: u32, data: String) -> Result<(), String> {
        let t = term(id)?;
        let mut writer = t.writer.lock().unwrap();
        writer.write_all(data.as_bytes()).map_err(|e| e.to_string())?;
        writer.flush().map_err(|e| e.to_string())
    }

    /// Tells it its new size; full-screen programs redraw for it.
    pub fn resize(id: u32, cols: u32, rows: u32) -> Result<(), String> {
        term(id)?.master.lock().unwrap().resize(size(cols as u16, rows as u16)).map_err(|e| e.to_string())
    }

    /// Stops it.
    pub fn kill(id: u32) {
        if let Ok(t) = term(id) {
            let _ = t.killer.lock().unwrap().kill();
        }
    }

    /// Waits for it to end: its exit code.
    pub async fn wait(id: u32) -> Result<Option<i32>, String> {
        let child = term(id)?.child.clone();
        let status = blocking(move || child.lock().unwrap().wait()).await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())?;
        TERMS.lock().unwrap().remove(&id);
        Ok(Some(status.exit_code() as i32))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_is_cut_only_between_characters() {
        let mut buf = "héllo ✓".as_bytes().to_vec();
        let tick = buf.split_off(buf.len() - 2); // the last two bytes of ✓ arrive later
        assert_eq!(whole_text(&mut buf), "héllo ");
        assert_eq!(buf.len(), 1);
        buf.extend_from_slice(&tick);
        assert_eq!(whole_text(&mut buf), "✓");
        assert!(buf.is_empty());
    }

    #[test]
    fn bytes_that_arent_text_show_as_replacements() {
        let mut buf = vec![b'a', 0xFF, b'b', 0xE2, 0x9C];
        assert_eq!(whole_text(&mut buf), "a\u{FFFD}b");
        assert_eq!(buf, vec![0xE2, 0x9C]);
    }

    #[test]
    fn your_shell_starts_as_a_login_shell() {
        assert_eq!(shell_for(false, Some("/opt/homebrew/bin/fish".into()), true), vec!["/opt/homebrew/bin/fish", "-l"]);
        assert_eq!(shell_for(false, None, true), vec!["/bin/zsh", "-l"]);
        assert_eq!(shell_for(false, Some(" ".into()), false), vec!["/bin/bash", "-l"]);
        assert_eq!(shell_for(true, Some("/bin/zsh".into()), false), vec!["powershell.exe", "-NoLogo"]);
    }

    #[cfg(unix)]
    #[test]
    fn a_shell_is_yours_whatever_the_app_was_started_with() {
        let (name, home, shell) = account().expect("this user has an account");
        assert!(!name.is_empty() && home.starts_with('/') && shell.starts_with('/'));
        let id = Pty::open("/bin/sh".into(), vec!["-c".into(), "echo \"$HOME|$USER|$SHELL\"".into()], None, vec![], 80, 24).unwrap();
        let reader = term(id).unwrap().reader.clone();
        let mut out = String::new();
        let mut buf = [0u8; 4096];
        loop {
            let n = reader.lock().unwrap().0.read(&mut buf).unwrap_or(0);
            if n == 0 {
                break;
            }
            out.push_str(&String::from_utf8_lossy(&buf[..n]));
        }
        assert!(out.contains(&format!("{home}|{name}|{shell}")), "{out}");
    }

    #[cfg(unix)]
    #[test]
    fn a_shell_runs_in_its_folder_at_its_size_and_ends() {
        let dir = std::env::temp_dir().canonicalize().unwrap();
        let id = Pty::open(
            "/bin/sh".into(),
            vec!["-c".into(), "pwd; stty size; echo \"$GREETING\"".into()],
            Some(dir.to_string_lossy().into_owned()),
            vec!["GREETING=hi from the env".into()],
            100,
            30,
        )
        .unwrap();
        let reader = term(id).unwrap().reader.clone();
        let mut out = String::new();
        let mut buf = [0u8; 4096];
        loop {
            let n = reader.lock().unwrap().0.read(&mut buf).unwrap_or(0);
            if n == 0 {
                break;
            }
            out.push_str(&String::from_utf8_lossy(&buf[..n]));
        }
        assert!(out.contains(&*dir.to_string_lossy()), "{out}");
        assert!(out.contains("30 100"), "{out}");
        assert!(out.contains("hi from the env"), "{out}");
        let status = term(id).unwrap().child.lock().unwrap().wait().unwrap();
        assert!(status.success());
    }
}
