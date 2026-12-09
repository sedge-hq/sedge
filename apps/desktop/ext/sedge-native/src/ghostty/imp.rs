//! Ghostty's surfaces in views of ours, on the main thread (see ../ghostty.rs).

use std::cell::{Cell, RefCell};
use std::collections::{HashMap, VecDeque};
use std::ffi::{CStr, CString, c_char, c_void};
use std::sync::{Condvar, LazyLock, Mutex};

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Sel};
use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send};
use objc2_app_kit::{NSApplication, NSEvent, NSEventModifierFlags, NSEventType, NSPasteboard, NSResponder, NSTextInputClient, NSView};
use objc2_foundation::{NSArray, NSObject, NSPoint, NSRange, NSRect, NSSize, NSString};

// ---------------------------------------------------------------------------------------------
// ghostty.h, as far as we use it (sizes checked in the tests below)

type App = *mut c_void;
type Config = *mut c_void;
type Surface = *mut c_void;

const PLATFORM_MACOS: i32 = 1;
const ACTION_RELEASE: i32 = 0;
const ACTION_PRESS: i32 = 1;
const ACTION_REPEAT: i32 = 2;
const MOUSE_RELEASE: i32 = 0;
const MOUSE_PRESS: i32 = 1;
const MOUSE_LEFT: i32 = 1;
const MOUSE_RIGHT: i32 = 2;
const MOUSE_MIDDLE: i32 = 3;

const MODS_SHIFT: i32 = 1 << 0;
const MODS_CTRL: i32 = 1 << 1;
const MODS_ALT: i32 = 1 << 2;
const MODS_SUPER: i32 = 1 << 3;
const MODS_CAPS: i32 = 1 << 4;
const MODS_SHIFT_RIGHT: i32 = 1 << 6;
const MODS_CTRL_RIGHT: i32 = 1 << 7;
const MODS_ALT_RIGHT: i32 = 1 << 8;
const MODS_SUPER_RIGHT: i32 = 1 << 9;

// apprt.Action.Key: the ones we act on.
const TAG_SET_TITLE: i32 = 33;
const TAG_PWD: i32 = 37;
const TAG_OPEN_URL: i32 = 57;
const TAG_SHOW_CHILD_EXITED: i32 = 58;
const TAG_COMMAND_FINISHED: i32 = 61;

const TARGET_SURFACE: i32 = 1;
const CLIPBOARD_READ_STARTED: i32 = 0;
const CLIPBOARD_READ_UNAVAILABLE: i32 = 1;
const CLIPBOARD_REQUEST_PASTE: i32 = 0;

#[repr(C)]
#[derive(Clone, Copy)]
pub(super) struct InputKey {
    action: i32,
    mods: i32,
    consumed_mods: i32,
    keycode: u32,
    text: *const c_char,
    unshifted_codepoint: u32,
    composing: bool,
}

#[repr(C)]
struct EnvVar {
    key: *const c_char,
    value: *const c_char,
}

#[repr(C)]
pub(super) struct SurfaceConfig {
    platform_tag: i32,
    nsview: *mut c_void,
    userdata: *mut c_void,
    scale_factor: f64,
    font_size: f32,
    working_directory: *const c_char,
    command: *const c_char,
    env_vars: *mut EnvVar,
    env_var_count: usize,
    initial_input: *const c_char,
    wait_after_command: bool,
    context: i32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub(super) struct Target {
    tag: i32,
    surface: Surface,
}

/// ghostty_action_s: a tag and a union of 24 bytes, of which we read pointers.
#[repr(C)]
#[derive(Clone, Copy)]
pub(super) struct Action {
    tag: i32,
    payload: [usize; 3],
}

#[repr(C)]
struct ClipboardContent {
    mime: *const c_char,
    data: *const c_char,
    len: usize,
}

#[repr(C)]
struct ClipboardComplete {
    contents: *const ClipboardContent,
    contents_len: usize,
    available: *const *const c_char,
    available_len: usize,
    confirmed: bool,
    remember: bool,
}

#[repr(C)]
struct ClipboardConfirm {
    contents: *const ClipboardContent,
    contents_len: usize,
    available: *const *const c_char,
    available_len: usize,
    name: *const c_char,
    can_remember: bool,
}

#[repr(C)]
pub(super) struct RuntimeConfig {
    userdata: *mut c_void,
    supports_selection_clipboard: bool,
    wakeup_cb: extern "C" fn(*mut c_void),
    action_cb: extern "C" fn(App, Target, Action) -> bool,
    read_clipboard_cb: extern "C" fn(*mut c_void, i32, *mut c_void, *const *const c_char, usize, bool) -> i32,
    confirm_read_clipboard_cb: extern "C" fn(*mut c_void, *const ClipboardConfirm, *mut c_void, i32),
    write_clipboard_cb: extern "C" fn(*mut c_void, i32, *const ClipboardContent, usize, bool),
    close_surface_cb: extern "C" fn(*mut c_void, bool),
}

#[repr(C)]
struct Text {
    tl_px_x: f64,
    tl_px_y: f64,
    offset_start: u32,
    offset_len: u32,
    text: *const c_char,
    text_len: usize,
}

#[repr(C)]
struct Point {
    tag: i32,
    coord: i32,
    x: u32,
    y: u32,
}

#[repr(C)]
struct Selection {
    top_left: Point,
    bottom_right: Point,
    rectangle: bool,
}

unsafe extern "C" {
    fn ghostty_init(argc: usize, argv: *mut *mut c_char) -> i32;
    fn ghostty_config_new() -> Config;
    fn ghostty_config_free(config: Config);
    fn ghostty_config_load_file(config: Config, path: *const c_char);
    fn ghostty_config_load_default_files(config: Config);
    fn ghostty_config_load_recursive_files(config: Config);
    fn ghostty_config_finalize(config: Config);
    fn ghostty_app_new(runtime: *const RuntimeConfig, config: Config) -> App;
    fn ghostty_app_tick(app: App);
    fn ghostty_app_set_focus(app: App, focused: bool);
    fn ghostty_app_update_config(app: App, config: Config);
    fn ghostty_surface_config_new() -> SurfaceConfig;
    fn ghostty_surface_new(app: App, config: *const SurfaceConfig) -> Surface;
    fn ghostty_surface_free(surface: Surface);
    fn ghostty_surface_update_config(surface: Surface, config: Config);
    fn ghostty_surface_set_content_scale(surface: Surface, x: f64, y: f64);
    fn ghostty_surface_set_focus(surface: Surface, focused: bool);
    fn ghostty_surface_set_occlusion(surface: Surface, visible: bool);
    fn ghostty_surface_set_size(surface: Surface, width: u32, height: u32);
    fn ghostty_surface_foreground_pid(surface: Surface) -> u64;
    fn ghostty_surface_refresh(surface: Surface);
    fn ghostty_surface_key(surface: Surface, key: InputKey) -> bool;
    fn ghostty_surface_text(surface: Surface, text: *const c_char, len: usize);
    fn ghostty_surface_preedit(surface: Surface, text: *const c_char, len: usize);
    fn ghostty_surface_ime_point(surface: Surface, x: *mut f64, y: *mut f64, width: *mut f64, height: *mut f64);
    fn ghostty_surface_mouse_button(surface: Surface, state: i32, button: i32, mods: i32) -> bool;
    fn ghostty_surface_mouse_pos(surface: Surface, x: f64, y: f64, mods: i32);
    fn ghostty_surface_mouse_scroll(surface: Surface, x: f64, y: f64, mods: i32);
    fn ghostty_surface_binding_action(surface: Surface, action: *const c_char, len: usize) -> bool;
    fn ghostty_surface_complete_clipboard_request(surface: Surface, complete: *const ClipboardComplete, state: *mut c_void);
    fn ghostty_surface_deny_clipboard_request(surface: Surface, state: *mut c_void);
    fn ghostty_surface_read_text(surface: Surface, selection: Selection, text: *mut Text) -> bool;
    fn ghostty_surface_free_text(surface: Surface, text: *mut Text);
}

// GCD's main queue: Ghostty calls us back from threads of its own.
unsafe extern "C" {
    static _dispatch_main_q: c_void;
    fn dispatch_async_f(queue: *const c_void, context: *mut c_void, work: extern "C" fn(*mut c_void));
}

fn on_main(f: impl FnOnce() + Send + 'static) {
    extern "C" fn run(context: *mut c_void) {
        let f = unsafe { Box::from_raw(context as *mut Box<dyn FnOnce() + Send>) };
        f();
    }
    let boxed: Box<Box<dyn FnOnce() + Send>> = Box::new(Box::new(f));
    unsafe { dispatch_async_f(&raw const _dispatch_main_q, Box::into_raw(boxed) as *mut c_void, run) };
}

// ---------------------------------------------------------------------------------------------
// State: the app (one), each terminal's surface (by id) and view (main thread only)

struct Ghost {
    app: usize,
    /// The app's config file, written from `configure`.
    config_path: std::path::PathBuf,
}

static GHOST: Mutex<Option<Ghost>> = Mutex::new(None);
static SURFACES: LazyLock<Mutex<HashMap<u32, usize>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static NEXT_ID: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(1);
static EVENTS: LazyLock<(Mutex<VecDeque<String>>, Condvar)> = LazyLock::new(|| (Mutex::new(VecDeque::new()), Condvar::new()));

thread_local! {
    static VIEWS: RefCell<HashMap<u32, Retained<TermView>>> = RefCell::new(HashMap::new());
}

fn surface(id: u32) -> Option<Surface> {
    SURFACES.lock().unwrap().get(&id).map(|s| *s as Surface)
}

fn id_of(surface: Surface) -> Option<u32> {
    SURFACES.lock().unwrap().iter().find(|(_, s)| **s == surface as usize).map(|(id, _)| *id)
}

fn emit(event: String) {
    let (queue, ready) = &*EVENTS;
    queue.lock().unwrap().push_back(event);
    ready.notify_one();
}

pub(super) fn next_event() -> Option<String> {
    let (queue, ready) = &*EVENTS;
    let mut q = queue.lock().unwrap();
    loop {
        if let Some(event) = q.pop_front() {
            return Some(event);
        }
        q = ready.wait(q).unwrap();
    }
}

fn json(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

// ---------------------------------------------------------------------------------------------
// The runtime's callbacks

extern "C" fn wakeup(_userdata: *mut c_void) {
    on_main(|| {
        if let Some(app) = GHOST.lock().unwrap().as_ref().map(|g| g.app) {
            unsafe { ghostty_app_tick(app as App) };
        }
    });
}

fn c_str(ptr: *const c_char) -> String {
    if ptr.is_null() { String::new() } else { unsafe { CStr::from_ptr(ptr) }.to_string_lossy().into_owned() }
}

/// Shells, by the name their process has: with one in front, nothing else is running.
const SHELLS: &[&str] = &["zsh", "bash", "fish", "sh", "dash", "ksh", "tcsh", "csh", "nu", "xonsh", "elvish", "pwsh", "login"];

/// The program in front in a terminal, when it isn't the shell (`claude`, `vim`): its name.
fn program_in_front(surface: Surface) -> Option<String> {
    let pid = unsafe { ghostty_surface_foreground_pid(surface) };
    if pid == 0 {
        return None;
    }
    let mut name = [0u8; 256];
    let n = unsafe { libc::proc_name(pid as i32, name.as_mut_ptr() as *mut c_void, name.len() as u32) };
    if n <= 0 {
        return None;
    }
    let name = String::from_utf8_lossy(&name[..n as usize]).into_owned();
    let bare = name.trim_start_matches('-');
    (!SHELLS.contains(&bare)).then_some(name)
}

extern "C" fn action(_app: App, target: Target, action: Action) -> bool {
    let id = if target.tag == TARGET_SURFACE { id_of(target.surface) } else { None };
    match (action.tag, id) {
        (TAG_SET_TITLE, Some(id)) => {
            let title = c_str(action.payload[0] as *const c_char);
            // Who set it: a program running in it (its title names it), or the shell at its prompt.
            let program = program_in_front(target.surface).map_or("null".to_string(), |p| json(&p));
            emit(format!("{{\"k\":\"title\",\"id\":{id},\"title\":{},\"program\":{program}}}", json(&title)));
            true
        }
        (TAG_COMMAND_FINISHED, Some(id)) => {
            emit(format!("{{\"k\":\"idle\",\"id\":{id}}}"));
            false
        }
        (TAG_PWD, Some(id)) => {
            let pwd = c_str(action.payload[0] as *const c_char);
            emit(format!("{{\"k\":\"pwd\",\"id\":{id},\"pwd\":{}}}", json(&pwd)));
            true
        }
        (TAG_OPEN_URL, _) => {
            // ghostty_action_open_url_s: kind (i32, padded), url, len.
            let (url, len) = (action.payload[1] as *const u8, action.payload[2]);
            if url.is_null() {
                return false;
            }
            let url = String::from_utf8_lossy(unsafe { std::slice::from_raw_parts(url, len) }).into_owned();
            let _ = std::process::Command::new("/usr/bin/open").arg(url).spawn();
            true
        }
        (TAG_SHOW_CHILD_EXITED, Some(id)) => {
            emit(format!("{{\"k\":\"exited\",\"id\":{id}}}"));
            true
        }
        _ => false,
    }
}

fn pasteboard_string() -> Option<String> {
    let board = NSPasteboard::generalPasteboard();
    let kind = NSString::from_str("public.utf8-plain-text");
    board.stringForType(&kind).map(|s| s.to_string())
}

extern "C" fn read_clipboard(userdata: *mut c_void, _location: i32, state: *mut c_void, mimes: *const *const c_char, mimes_len: usize, _list: bool) -> i32 {
    let Some(surface) = surface(userdata as usize as u32) else { return CLIPBOARD_READ_UNAVAILABLE };
    let wants_text = (0..mimes_len).any(|i| c_str(unsafe { *mimes.add(i) }).starts_with("text/plain"));
    let Some(text) = pasteboard_string().filter(|_| wants_text || mimes_len == 0) else {
        unsafe { ghostty_surface_deny_clipboard_request(surface, state) };
        return CLIPBOARD_READ_STARTED;
    };
    let mime = CString::new("text/plain").unwrap();
    let content = ClipboardContent { mime: mime.as_ptr(), data: text.as_ptr() as *const c_char, len: text.len() };
    let complete = ClipboardComplete { contents: &content, contents_len: 1, available: std::ptr::null(), available_len: 0, confirmed: false, remember: false };
    unsafe { ghostty_surface_complete_clipboard_request(surface, &complete, state) };
    CLIPBOARD_READ_STARTED
}

extern "C" fn confirm_read_clipboard(userdata: *mut c_void, confirm: *const ClipboardConfirm, state: *mut c_void, request: i32) {
    let Some(surface) = surface(userdata as usize as u32) else { return };
    // A paste you asked for (⌘V) goes ahead; a program asking to read the clipboard doesn't.
    if request != CLIPBOARD_REQUEST_PASTE || confirm.is_null() {
        unsafe { ghostty_surface_deny_clipboard_request(surface, state) };
        return;
    }
    let c = unsafe { &*confirm };
    let complete = ClipboardComplete { contents: c.contents, contents_len: c.contents_len, available: c.available, available_len: c.available_len, confirmed: true, remember: false };
    unsafe { ghostty_surface_complete_clipboard_request(surface, &complete, state) };
}

extern "C" fn write_clipboard(_userdata: *mut c_void, _location: i32, contents: *const ClipboardContent, len: usize, _confirm: bool) {
    let items = unsafe { std::slice::from_raw_parts(contents, len) };
    let Some(text) = items.iter().find(|c| c_str(c.mime).starts_with("text/plain") || c.mime.is_null()) else { return };
    let text = String::from_utf8_lossy(unsafe { std::slice::from_raw_parts(text.data as *const u8, text.len) }).into_owned();
    on_main(move || {
        let board = NSPasteboard::generalPasteboard();
        board.clearContents();
        let kind = NSString::from_str("public.utf8-plain-text");
        board.setString_forType(&NSString::from_str(&text), &kind);
    });
}

extern "C" fn close_surface(userdata: *mut c_void, _process_alive: bool) {
    emit(format!("{{\"k\":\"exited\",\"id\":{}}}", userdata as usize as u32));
}

// ---------------------------------------------------------------------------------------------
// The view each terminal draws in, and its input

pub(super) struct Ivars {
    id: Cell<u32>,
    /// Text an input method is composing (a dead key's accent, Japanese before it's converted):
    /// Ghostty shows it at the cursor until it's committed.
    marked: RefCell<String>,
    /// While a key is being interpreted: the text the input method committed for it.
    committed: RefCell<Option<Vec<String>>>,
}

fn mods_of(flags: NSEventModifierFlags) -> i32 {
    let mut mods = 0;
    if flags.contains(NSEventModifierFlags::Shift) {
        mods |= MODS_SHIFT;
    }
    if flags.contains(NSEventModifierFlags::Control) {
        mods |= MODS_CTRL;
    }
    if flags.contains(NSEventModifierFlags::Option) {
        mods |= MODS_ALT;
    }
    if flags.contains(NSEventModifierFlags::Command) {
        mods |= MODS_SUPER;
    }
    if flags.contains(NSEventModifierFlags::CapsLock) {
        mods |= MODS_CAPS;
    }
    // NX_DEVICERSHIFTKEYMASK and friends: which side was pressed.
    let raw = flags.bits();
    if raw & 0x04 != 0 {
        mods |= MODS_SHIFT_RIGHT;
    }
    if raw & 0x2000 != 0 {
        mods |= MODS_CTRL_RIGHT;
    }
    if raw & 0x40 != 0 {
        mods |= MODS_ALT_RIGHT;
    }
    if raw & 0x10 != 0 {
        mods |= MODS_SUPER_RIGHT;
    }
    mods
}

/// The text a key types, for Ghostty: none for a control character (Ghostty encodes those itself
/// from the key) or a function key (the private-use area AppKit gives them).
fn key_text(event: &NSEvent) -> Option<String> {
    let chars = event.characters()?.to_string();
    let mut scalars = chars.chars();
    if let (Some(c), None) = (scalars.next(), scalars.next()) {
        let v = c as u32;
        if v < 0x20 {
            let without_ctrl = event.modifierFlags().difference(NSEventModifierFlags::Control);
            return event.charactersByApplyingModifiers(without_ctrl).map(|s| s.to_string()).filter(|s| s.chars().next().is_some_and(|c| c as u32 >= 0x20));
        }
        if (0xF700..=0xF8FF).contains(&v) {
            return None;
        }
    }
    Some(chars).filter(|s| !s.is_empty())
}

fn key_event(event: &NSEvent, action: i32) -> InputKey {
    let flags = event.modifierFlags();
    let unshifted = if matches!(event.r#type(), NSEventType::KeyDown | NSEventType::KeyUp) {
        event.charactersByApplyingModifiers(NSEventModifierFlags::empty()).and_then(|s| s.to_string().chars().next()).map_or(0, |c| c as u32)
    } else {
        0
    };
    InputKey {
        action,
        mods: mods_of(flags),
        consumed_mods: mods_of(flags.difference(NSEventModifierFlags::Control | NSEventModifierFlags::Command)),
        keycode: event.keyCode() as u32,
        text: std::ptr::null(),
        unshifted_codepoint: unshifted,
        composing: false,
    }
}

define_class!(
    #[unsafe(super(NSView, NSResponder, NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "SedgeGhosttyView"]
    #[ivars = Ivars]
    pub(super) struct TermView;

    impl TermView {
        #[unsafe(method(acceptsFirstResponder))]
        fn accepts_first_responder(&self) -> bool {
            true
        }

        #[unsafe(method(acceptsFirstMouse:))]
        fn accepts_first_mouse(&self, _event: Option<&NSEvent>) -> bool {
            true
        }

        #[unsafe(method(becomeFirstResponder))]
        fn become_first_responder(&self) -> bool {
            self.set_focused(true);
            true
        }

        #[unsafe(method(resignFirstResponder))]
        fn resign_first_responder(&self) -> bool {
            self.set_focused(false);
            true
        }

        /// A key goes through the input method first (dead keys, Japanese, Chinese, emoji), as
        /// Ghostty's own view does: what it commits is the key's text; while it composes, Ghostty
        /// shows the text being composed.
        #[unsafe(method(keyDown:))]
        fn key_down(&self, event: &NSEvent) {
            if self.surface().is_none() {
                return;
            }
            let action = if event.isARepeat() { ACTION_REPEAT } else { ACTION_PRESS };
            let composing_before = !self.ivars().marked.borrow().is_empty();
            *self.ivars().committed.borrow_mut() = Some(Vec::new());
            let events = NSArray::from_slice(&[event]);
            self.interpretKeyEvents(&events);
            let committed = self.ivars().committed.borrow_mut().take().unwrap_or_default();
            self.sync_preedit(composing_before);
            let composing = !self.ivars().marked.borrow().is_empty() || composing_before;
            if composing_before && !committed.is_empty() {
                // The key ended a composition (Return on Japanese, a letter after a dead key):
                // the text it made, as typed text.
                for text in committed.iter().filter(|t| !control_while_composing(t, composing)) {
                    self.commit_text(action, text);
                }
                return;
            }
            if !committed.is_empty() {
                for text in committed.iter().filter(|t| !control_while_composing(t, composing)) {
                    self.key(event, action, Some(text.as_str()), false);
                }
                return;
            }
            let chars = event.characters().map(|c| c.to_string()).unwrap_or_default();
            if control_while_composing(&chars, composing) {
                return;
            }
            self.key(event, action, key_text(event).as_deref(), composing);
        }

        #[unsafe(method(keyUp:))]
        fn key_up(&self, event: &NSEvent) {
            let Some(s) = self.surface() else { return };
            unsafe { ghostty_surface_key(s, key_event(event, ACTION_RELEASE)) };
        }

        #[unsafe(method(flagsChanged:))]
        fn flags_changed(&self, event: &NSEvent) {
            let Some(s) = self.surface() else { return };
            if !self.ivars().marked.borrow().is_empty() {
                return;
            }
            let bit = match event.keyCode() {
                0x39 => MODS_CAPS,
                0x38 | 0x3C => MODS_SHIFT,
                0x3B | 0x3E => MODS_CTRL,
                0x3A | 0x3D => MODS_ALT,
                0x37 | 0x36 => MODS_SUPER,
                _ => return,
            };
            let action = if mods_of(event.modifierFlags()) & bit != 0 { ACTION_PRESS } else { ACTION_RELEASE };
            unsafe { ghostty_surface_key(s, key_event(event, action)) };
        }

        #[unsafe(method(mouseDown:))]
        fn mouse_down(&self, event: &NSEvent) {
            self.take_keyboard();
            self.button(event, MOUSE_PRESS, MOUSE_LEFT);
        }

        #[unsafe(method(mouseUp:))]
        fn mouse_up(&self, event: &NSEvent) {
            self.button(event, MOUSE_RELEASE, MOUSE_LEFT);
        }

        #[unsafe(method(rightMouseDown:))]
        fn right_mouse_down(&self, event: &NSEvent) {
            self.button(event, MOUSE_PRESS, MOUSE_RIGHT);
        }

        #[unsafe(method(rightMouseUp:))]
        fn right_mouse_up(&self, event: &NSEvent) {
            self.button(event, MOUSE_RELEASE, MOUSE_RIGHT);
        }

        #[unsafe(method(otherMouseDown:))]
        fn other_mouse_down(&self, event: &NSEvent) {
            self.button(event, MOUSE_PRESS, MOUSE_MIDDLE);
        }

        #[unsafe(method(otherMouseUp:))]
        fn other_mouse_up(&self, event: &NSEvent) {
            self.button(event, MOUSE_RELEASE, MOUSE_MIDDLE);
        }

        #[unsafe(method(mouseMoved:))]
        fn mouse_moved(&self, event: &NSEvent) {
            self.position(event);
        }

        #[unsafe(method(mouseDragged:))]
        fn mouse_dragged(&self, event: &NSEvent) {
            self.position(event);
        }

        #[unsafe(method(rightMouseDragged:))]
        fn right_mouse_dragged(&self, event: &NSEvent) {
            self.position(event);
        }

        #[unsafe(method(scrollWheel:))]
        fn scroll_wheel(&self, event: &NSEvent) {
            let Some(s) = self.surface() else { return };
            let precise = event.hasPreciseScrollingDeltas();
            let (mut x, mut y) = (event.scrollingDeltaX(), event.scrollingDeltaY());
            if precise {
                x *= 2.0;
                y *= 2.0;
            }
            // NSEventPhase bits → Ghostty's momentum (none, began, stationary, changed, ended,
            // cancelled, may begin), above the precision bit.
            let phase = event.momentumPhase().0;
            let momentum = match phase {
                0x1 => 1,
                0x2 => 2,
                0x4 => 3,
                0x8 => 4,
                0x10 => 5,
                0x20 => 6,
                _ => 0,
            };
            unsafe { ghostty_surface_mouse_scroll(s, x, y, i32::from(precise) | (momentum << 1)) };
        }

        #[unsafe(method(copy:))]
        fn copy(&self, _sender: Option<&AnyObject>) {
            self.binding("copy_to_clipboard");
        }

        #[unsafe(method(paste:))]
        fn paste(&self, _sender: Option<&AnyObject>) {
            self.binding("paste_from_clipboard");
        }

        #[unsafe(method(selectAll:))]
        fn select_all(&self, _sender: Option<&AnyObject>) {
            self.binding("select_all");
        }

        #[unsafe(method(viewDidChangeBackingProperties))]
        fn backing_changed(&self) {
            self.resize();
        }
    }

    unsafe impl NSTextInputClient for TermView {
        #[unsafe(method(hasMarkedText))]
        fn has_marked_text(&self) -> bool {
            !self.ivars().marked.borrow().is_empty()
        }

        #[unsafe(method(markedRange))]
        fn marked_range(&self) -> NSRange {
            let len = self.ivars().marked.borrow().encode_utf16().count();
            if len == 0 { NSRange::new(NOT_FOUND, 0) } else { NSRange::new(0, len) }
        }

        #[unsafe(method(selectedRange))]
        fn selected_range(&self) -> NSRange {
            NSRange::new(NOT_FOUND, 0)
        }

        #[unsafe(method(setMarkedText:selectedRange:replacementRange:))]
        fn set_marked_text(&self, string: &AnyObject, _selected: NSRange, _replacement: NSRange) {
            *self.ivars().marked.borrow_mut() = text_of(string);
            // Inside a key, keyDown sends it once the key is done.
            if self.ivars().committed.borrow().is_none() {
                self.sync_preedit(true);
            }
        }

        #[unsafe(method(unmarkText))]
        fn unmark_text(&self) {
            self.clear_marked();
        }

        #[unsafe(method(validAttributesForMarkedText))]
        fn valid_attributes(&self) -> *mut NSArray<NSString> {
            Retained::autorelease_return(NSArray::new())
        }

        #[unsafe(method(attributedSubstringForProposedRange:actualRange:))]
        fn attributed_substring(&self, _range: NSRange, _actual: *mut NSRange) -> *mut AnyObject {
            std::ptr::null_mut()
        }

        #[unsafe(method(characterIndexForPoint:))]
        fn character_index(&self, _point: NSPoint) -> usize {
            0
        }

        /// Where the input method puts its candidates: at the terminal's cursor.
        #[unsafe(method(firstRectForCharacterRange:actualRange:))]
        fn first_rect(&self, _range: NSRange, _actual: *mut NSRange) -> NSRect {
            let (mut x, mut y, mut w, mut h) = (0.0, 0.0, 0.0, 0.0);
            if let Some(s) = self.surface() {
                unsafe { ghostty_surface_ime_point(s, &mut x, &mut y, &mut w, &mut h) };
            }
            let frame = self.frame();
            let in_view = NSRect::new(NSPoint::new(x, frame.size.height - y), NSSize::new(w, h));
            let in_window = self.convertRect_toView(in_view, None);
            match self.window() {
                Some(window) => window.convertRectToScreen(in_window),
                None => in_window,
            }
        }

        #[unsafe(method(insertText:replacementRange:))]
        fn insert_text(&self, string: &AnyObject, _replacement: NSRange) {
            let text = text_of(string);
            self.clear_marked();
            if let Some(list) = self.ivars().committed.borrow_mut().as_mut() {
                list.push(text);
                return;
            }
            // Committed outside a key (the emoji picker, dictation): as typed text.
            if !text.is_empty() {
                self.commit_text(ACTION_PRESS, &text);
            }
        }

        #[unsafe(method(doCommandBySelector:))]
        fn do_command(&self, _selector: Sel) {
            // Return, arrows, ⌃-keys: Ghostty encodes them itself from the key (keyDown).
        }
    }
);

/// NSNotFound.
const NOT_FOUND: usize = isize::MAX as usize;

/// The text of what an input method hands over: an NSString or an NSAttributedString.
fn text_of(string: &AnyObject) -> String {
    let attributed: bool = unsafe { msg_send![string, isKindOfClass: objc2::class!(NSAttributedString)] };
    let plain: *mut NSString = if attributed { unsafe { msg_send![string, string] } } else { string as *const AnyObject as *mut NSString };
    if plain.is_null() { String::new() } else { unsafe { &*plain }.to_string() }
}

/// A control character while text is being composed: the input method's own (Return to commit,
/// Escape to cancel), not something to type.
fn control_while_composing(text: &str, composing: bool) -> bool {
    let mut chars = text.chars();
    composing && matches!((chars.next(), chars.next()), (Some(c), None) if (c as u32) < 0x20)
}

impl TermView {
    fn new(mtm: MainThreadMarker, id: u32) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(Ivars { id: Cell::new(id), marked: RefCell::new(String::new()), committed: RefCell::new(None) });
        unsafe { msg_send![super(this), initWithFrame: NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(10.0, 10.0))] }
    }

    fn surface(&self) -> Option<Surface> {
        surface(self.ivars().id.get())
    }

    fn set_focused(&self, on: bool) {
        if let Some(s) = self.surface() {
            unsafe { ghostty_surface_set_focus(s, on) };
        }
        emit(format!("{{\"k\":\"focused\",\"id\":{},\"on\":{on}}}", self.ivars().id.get()));
    }

    fn take_keyboard(&self) {
        if let Some(window) = self.window() {
            window.makeFirstResponder(Some(self));
        }
    }

    fn button(&self, event: &NSEvent, state: i32, button: i32) {
        let Some(s) = self.surface() else { return };
        self.position(event);
        unsafe { ghostty_surface_mouse_button(s, state, button, mods_of(event.modifierFlags())) };
    }

    fn position(&self, event: &NSEvent) {
        let Some(s) = self.surface() else { return };
        let at = self.convertPoint_fromView(event.locationInWindow(), None);
        let height = self.frame().size.height;
        unsafe { ghostty_surface_mouse_pos(s, at.x, height - at.y, mods_of(event.modifierFlags())) };
    }

    /// A key, with `text` as what it typed.
    fn key(&self, event: &NSEvent, action: i32, text: Option<&str>, composing: bool) {
        let Some(s) = self.surface() else { return };
        let mut key = key_event(event, action);
        key.composing = composing;
        // A control character isn't text: Ghostty encodes the key itself.
        let text = text.filter(|t| !t.starts_with(|c: char| (c as u32) < 0x20)).and_then(|t| CString::new(t).ok());
        if let Some(t) = &text {
            key.text = t.as_ptr();
        }
        unsafe { ghostty_surface_key(s, key) };
    }

    /// Text an input method committed, as typed text with no key behind it.
    fn commit_text(&self, action: i32, text: &str) {
        let Some(s) = self.surface() else { return };
        let Ok(text) = CString::new(text) else { return };
        let key = InputKey { action, mods: 0, consumed_mods: 0, keycode: 0, text: text.as_ptr(), unshifted_codepoint: 0, composing: false };
        unsafe { ghostty_surface_key(s, key) };
    }

    /// Ends a composition: nothing is being composed any more.
    fn clear_marked(&self) {
        if !self.ivars().marked.borrow().is_empty() {
            self.ivars().marked.borrow_mut().clear();
            self.sync_preedit(true);
        }
    }

    /// Shows what's being composed at the cursor, or takes it away (when `clear` and there's none).
    fn sync_preedit(&self, clear: bool) {
        let Some(s) = self.surface() else { return };
        let marked = self.ivars().marked.borrow().clone();
        if !marked.is_empty() {
            unsafe { ghostty_surface_preedit(s, marked.as_ptr() as *const c_char, marked.len()) };
        } else if clear {
            unsafe { ghostty_surface_preedit(s, std::ptr::null(), 0) };
        }
    }

    fn binding(&self, action: &str) {
        if let Some(s) = self.surface() {
            unsafe { ghostty_surface_binding_action(s, action.as_ptr() as *const c_char, action.len()) };
        }
    }

    /// Tells Ghostty the view's size in pixels and the screen's scale.
    fn resize(&self) {
        let Some(s) = self.surface() else { return };
        let scale = self.window().map_or(2.0, |w| w.backingScaleFactor());
        let size = self.frame().size;
        unsafe {
            ghostty_surface_set_content_scale(s, scale, scale);
            ghostty_surface_set_size(s, (size.width * scale).round() as u32, (size.height * scale).round() as u32);
        }
    }
}

// ---------------------------------------------------------------------------------------------
// What the module asks for

fn load_config(path: &std::path::Path) -> Config {
    unsafe {
        let config = ghostty_config_new();
        // Ours first, then yours (~/.config/ghostty/config): what you set wins.
        if let Ok(p) = CString::new(path.to_string_lossy().as_bytes()) {
            ghostty_config_load_file(config, p.as_ptr());
        }
        ghostty_config_load_default_files(config);
        ghostty_config_load_recursive_files(config);
        ghostty_config_finalize(config);
        config
    }
}

fn app(config: &str, resources: Option<String>) -> Result<App, String> {
    let mut ghost = GHOST.lock().unwrap();
    if let Some(g) = ghost.as_ref() {
        return Ok(g.app as App);
    }
    // Where Ghostty finds its shell integration (and its terminfo beside it): what the app says,
    // else inside the app (Contents/Resources/ghostty), else this build's (a dev build).
    let bundled = std::env::current_exe().ok().and_then(|exe| Some(exe.parent()?.parent()?.join("Resources").join("ghostty")));
    let built = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("ghostty").join("share").join("ghostty");
    let dir = resources.map(std::path::PathBuf::from).or_else(|| bundled.filter(|d| d.is_dir())).or_else(|| Some(built).filter(|d| d.is_dir()));
    if let Some(dir) = dir {
        unsafe { std::env::set_var("GHOSTTY_RESOURCES_DIR", dir) };
    }
    if unsafe { ghostty_init(0, std::ptr::null_mut()) } != 0 {
        return Err("Ghostty didn't start".into());
    }
    let config_path = std::env::temp_dir().join(format!("sedge-ghostty-{}.conf", std::process::id()));
    std::fs::write(&config_path, config).map_err(|e| e.to_string())?;
    let cfg = load_config(&config_path);
    let runtime = RuntimeConfig {
        userdata: std::ptr::null_mut(),
        supports_selection_clipboard: false,
        wakeup_cb: wakeup,
        action_cb: action,
        read_clipboard_cb: read_clipboard,
        confirm_read_clipboard_cb: confirm_read_clipboard,
        write_clipboard_cb: write_clipboard,
        close_surface_cb: close_surface,
    };
    let app = unsafe { ghostty_app_new(&runtime, cfg) };
    unsafe { ghostty_config_free(cfg) };
    if app.is_null() {
        return Err("Ghostty didn't start".into());
    }
    unsafe { ghostty_app_set_focus(app, true) };
    *ghost = Some(Ghost { app: app as usize, config_path });
    Ok(app)
}

/// Whether `window` is one NSH draws the app in: its content holds an `NshView`.
fn draws_app(window: &objc2_app_kit::NSWindow) -> bool {
    let Some(content) = window.contentView() else { return false };
    let subviews = content.subviews();
    (0..subviews.count()).any(|i| subviews.objectAtIndex(i).class().name().to_bytes() == b"NshView")
}

/// The window the app draws in: the main one if it is one, else a visible one that is (NSH keeps
/// windows of its own besides, and with the app in the background there is no main window).
fn window(mtm: MainThreadMarker) -> Option<Retained<objc2_app_kit::NSWindow>> {
    let ns_app = NSApplication::sharedApplication(mtm);
    if let Some(main) = ns_app.mainWindow().filter(|w| draws_app(w)) {
        return Some(main);
    }
    let windows = ns_app.windows();
    let all: Vec<_> = (0..windows.count()).map(|i| windows.objectAtIndex(i)).collect();
    all.iter().find(|w| w.isVisible() && draws_app(w)).or_else(|| all.iter().find(|w| draws_app(w))).cloned()
}

pub(super) fn open(folder: Option<String>, env: Vec<String>, config: String, resources: Option<String>) -> Result<u32, String> {
    let mtm = MainThreadMarker::new().ok_or("not on the main thread")?;
    let app = app(&config, resources)?;
    let window = window(mtm).ok_or("no window")?;
    let content = window.contentView().ok_or("no window content")?;
    let id = NEXT_ID.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let view = TermView::new(mtm, id);
    view.setHidden(true);
    content.addSubview(&view);

    let folder = folder.and_then(|f| CString::new(f).ok());
    let pairs: Vec<(CString, CString)> = env
        .iter()
        .filter_map(|p| p.split_once('='))
        .filter_map(|(k, v)| Some((CString::new(k).ok()?, CString::new(v).ok()?)))
        .collect();
    let mut vars: Vec<EnvVar> = pairs.iter().map(|(k, v)| EnvVar { key: k.as_ptr(), value: v.as_ptr() }).collect();
    let mut cfg = unsafe { ghostty_surface_config_new() };
    cfg.platform_tag = PLATFORM_MACOS;
    cfg.nsview = Retained::as_ptr(&view) as *mut c_void;
    cfg.userdata = id as usize as *mut c_void;
    cfg.scale_factor = window.backingScaleFactor();
    cfg.working_directory = folder.as_ref().map_or(std::ptr::null(), |f| f.as_ptr());
    cfg.env_vars = vars.as_mut_ptr();
    cfg.env_var_count = vars.len();
    let surface = unsafe { ghostty_surface_new(app, &cfg) };
    if surface.is_null() {
        view.removeFromSuperview();
        return Err("Ghostty couldn't open a terminal".into());
    }
    SURFACES.lock().unwrap().insert(id, surface as usize);
    VIEWS.with(|v| v.borrow_mut().insert(id, view));
    Ok(id)
}

fn with_view(id: u32, f: impl FnOnce(&TermView)) {
    VIEWS.with(|v| {
        if let Some(view) = v.borrow().get(&id) {
            f(view);
        }
    });
}

pub(super) fn place(id: u32, x: f64, y: f64, width: f64, height: f64) {
    with_view(id, |view| {
        let Some(parent) = (unsafe { view.superview() }) else { return };
        // AppKit's y grows upwards unless the content view says it's flipped.
        let flipped = parent.isFlipped();
        let top = if flipped { y } else { parent.bounds().size.height - y - height };
        view.setFrame(NSRect::new(NSPoint::new(x, top), NSSize::new(width.max(1.0), height.max(1.0))));
        view.resize();
    });
}

pub(super) fn show(id: u32, visible: bool) {
    with_view(id, |view| {
        view.setHidden(!visible);
        if let Some(s) = view.surface() {
            unsafe {
                ghostty_surface_set_occlusion(s, visible);
                if visible {
                    ghostty_surface_refresh(s);
                }
            }
        }
        if !visible && view.window().is_some_and(|w| w.firstResponder().is_some_and(|r| std::ptr::eq(Retained::as_ptr(&r) as *const c_void, view as *const TermView as *const c_void))) {
            if let Some(w) = view.window() {
                w.makeFirstResponder(None);
            }
        }
    });
}

pub(super) fn focus(id: u32) {
    with_view(id, |view| view.take_keyboard());
}

pub(super) fn close(id: u32) {
    let surface = SURFACES.lock().unwrap().remove(&id);
    VIEWS.with(|v| {
        if let Some(view) = v.borrow_mut().remove(&id) {
            view.removeFromSuperview();
        }
    });
    if let Some(s) = surface {
        unsafe { ghostty_surface_free(s as Surface) };
    }
}

pub(super) fn configure(config: String) {
    let Some((app, path)) = GHOST.lock().unwrap().as_ref().map(|g| (g.app, g.config_path.clone())) else { return };
    if std::fs::write(&path, config).is_err() {
        return;
    }
    let cfg = load_config(&path);
    unsafe {
        ghostty_app_update_config(app as App, cfg);
        for s in SURFACES.lock().unwrap().values() {
            ghostty_surface_update_config(*s as Surface, cfg);
        }
        ghostty_config_free(cfg);
    }
}

/// A key press made into an event and handed to the view as a typed one would be: through the
/// input method and the keyboard layout (the app's dev checks of composed text).
pub(super) fn press(id: u32, key_code: u16, characters: String, unmodified: String, flags: u64) {
    with_view(id, |view| {
        let Some(window) = view.window() else { return };
        window.makeFirstResponder(Some(view));
        let chars = NSString::from_str(&characters);
        let raw = NSString::from_str(&unmodified);
        let number = window.windowNumber();
        for kind in [NSEventType::KeyDown, NSEventType::KeyUp] {
            let event: Option<Retained<NSEvent>> = unsafe {
                msg_send![
                    objc2::class!(NSEvent),
                    keyEventWithType: kind,
                    location: NSPoint::new(0.0, 0.0),
                    modifierFlags: NSEventModifierFlags(flags as usize),
                    timestamp: 0.0f64,
                    windowNumber: number,
                    context: std::ptr::null_mut::<AnyObject>(),
                    characters: &*chars,
                    charactersIgnoringModifiers: &*raw,
                    isARepeat: false,
                    keyCode: key_code
                ]
            };
            let Some(event) = event else { return };
            if kind == NSEventType::KeyDown {
                let _: () = unsafe { msg_send![view, keyDown: &*event] };
            } else {
                let _: () = unsafe { msg_send![view, keyUp: &*event] };
            }
        }
    });
}

pub(super) fn type_text(id: u32, text: String) {
    let Some(s) = surface(id) else { return };
    // Text goes in as typed text; each \r as the Return key (keycode 0x24), so a command runs.
    for (i, part) in text.split('\r').enumerate() {
        if i > 0 {
            for action in [ACTION_PRESS, ACTION_RELEASE] {
                let key = InputKey { action, mods: 0, consumed_mods: 0, keycode: 0x24, text: std::ptr::null(), unshifted_codepoint: 0, composing: false };
                unsafe { ghostty_surface_key(s, key) };
            }
        }
        if !part.is_empty() {
            unsafe { ghostty_surface_text(s, part.as_ptr() as *const c_char, part.len()) };
        }
    }
}

pub(super) fn text(id: u32) -> Option<String> {
    let s = surface(id)?;
    // The whole screen: from the top left of the active area to its bottom right.
    let selection = Selection {
        top_left: Point { tag: 0, coord: 1, x: 0, y: 0 },
        bottom_right: Point { tag: 0, coord: 2, x: 0, y: 0 },
        rectangle: false,
    };
    let mut out = Text { tl_px_x: 0.0, tl_px_y: 0.0, offset_start: 0, offset_len: 0, text: std::ptr::null(), text_len: 0 };
    if !unsafe { ghostty_surface_read_text(s, selection, &mut out) } {
        return None;
    }
    let text = String::from_utf8_lossy(unsafe { std::slice::from_raw_parts(out.text as *const u8, out.text_len) }).into_owned();
    unsafe { ghostty_surface_free_text(s, &mut out) };
    Some(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The sizes ghostty.h gives these (a C program compiled against the pinned header).
    #[test]
    fn structs_match_the_pinned_header() {
        assert_eq!(std::mem::size_of::<Action>(), 32);
        assert_eq!(std::mem::size_of::<SurfaceConfig>(), 88);
        assert_eq!(std::mem::offset_of!(SurfaceConfig, context), 84);
        assert_eq!(std::mem::offset_of!(SurfaceConfig, env_var_count), 64);
        assert_eq!(std::mem::size_of::<InputKey>(), 32);
        assert_eq!(std::mem::offset_of!(InputKey, text), 16);
        assert_eq!(std::mem::offset_of!(InputKey, composing), 28);
        assert_eq!(std::mem::size_of::<RuntimeConfig>(), 64);
        assert_eq!(std::mem::size_of::<Target>(), 16);
    }

    #[test]
    fn event_text_is_json() {
        assert_eq!(json("a \"b\"\n\\"), "\"a \\\"b\\\"\\u000a\\\\\"");
    }
}
