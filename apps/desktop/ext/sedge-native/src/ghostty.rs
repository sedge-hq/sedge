//! `Ghostty`: the terminal panel drawn by Ghostty itself (libghostty's embedding API, Metal) on
//! macOS, when the app was built with it (`cfg(ghostty)`, build.rs). Elsewhere `available()` says
//! no and the panel draws with ghostty-web in a web view.
//!
//! NSH has no way for a native module to put a view of its own in the layout, so each terminal is
//! an NSView of ours laid over the window's content where the panel's placeholder is: the app tells
//! us that place (`place`) whenever it moves, and whether it shows (`show`).
//!
//! libghostty's embedding API is Ghostty's own (its macOS app is the one other user), not a stable
//! one: the structs below mirror `ghostty/include/ghostty.h` of the pinned Ghostty
//! (scripts/ghostty.ts), and their sizes are checked against it in the tests. Moving to another
//! Ghostty means reading that header again.

use nsh_core::prelude::*;

#[cfg(all(target_os = "macos", ghostty))]
mod imp;

/// Terminals drawn by Ghostty (macOS, when the app has it): open one in a folder, place it over
/// the panel, type into it, close it. What happens in them comes back from `nextEvent`.
#[module]
pub struct Ghostty;

#[module]
impl Ghostty {
    /// Whether terminals draw with Ghostty here (macOS, built with libghostty).
    pub fn available() -> bool {
        cfg!(all(target_os = "macos", ghostty))
    }

    /// Opens a terminal running your login shell in `folder`, with `env` ("NAME=value" each) on
    /// top of your environment, and `config` (Ghostty's config syntax) under your own Ghostty
    /// config. Hidden until `place` and `show`. A handle for the other calls.
    pub async fn open(folder: Option<String>, env: Vec<String>, config: String, resources: Option<String>) -> Result<u32, String> {
        #[cfg(all(target_os = "macos", ghostty))]
        {
            run_on_main_thread(move || imp::open(folder, env, config, resources)).await.map_err(|e| e.to_string())?
        }
        #[cfg(not(all(target_os = "macos", ghostty)))]
        {
            let _ = (folder, env, config, resources);
            Err("this build has no Ghostty".into())
        }
    }

    /// Puts a terminal at `x`, `y` (its top left, in points from the window content's top left),
    /// `width` by `height` points.
    pub async fn place(id: u32, x: f64, y: f64, width: f64, height: f64) {
        #[cfg(all(target_os = "macos", ghostty))]
        let _ = run_on_main_thread(move || imp::place(id, x, y, width, height)).await;
        #[cfg(not(all(target_os = "macos", ghostty)))]
        let _ = (id, x, y, width, height);
    }

    /// Shows or hides a terminal (it goes on running while hidden).
    pub async fn show(id: u32, visible: bool) {
        #[cfg(all(target_os = "macos", ghostty))]
        let _ = run_on_main_thread(move || imp::show(id, visible)).await;
        #[cfg(not(all(target_os = "macos", ghostty)))]
        let _ = (id, visible);
    }

    /// Gives a terminal the keyboard.
    pub async fn focus(id: u32) {
        #[cfg(all(target_os = "macos", ghostty))]
        let _ = run_on_main_thread(move || imp::focus(id)).await;
        #[cfg(not(all(target_os = "macos", ghostty)))]
        let _ = id;
    }

    /// Ends a terminal's shell and takes its view away.
    pub async fn close(id: u32) {
        #[cfg(all(target_os = "macos", ghostty))]
        let _ = run_on_main_thread(move || imp::close(id)).await;
        #[cfg(not(all(target_os = "macos", ghostty)))]
        let _ = id;
    }

    /// Applies `config` (the app's part: colours, font size, cursor) to every terminal.
    pub async fn configure(config: String) {
        #[cfg(all(target_os = "macos", ghostty))]
        let _ = run_on_main_thread(move || imp::configure(config)).await;
        #[cfg(not(all(target_os = "macos", ghostty)))]
        let _ = config;
    }

    /// Types `text` into a terminal, as a paste would (the app's dev checks).
    pub async fn type_text(id: u32, text: String) {
        #[cfg(all(target_os = "macos", ghostty))]
        let _ = run_on_main_thread(move || imp::type_text(id, text)).await;
        #[cfg(not(all(target_os = "macos", ghostty)))]
        let _ = (id, text);
    }

    /// Presses a key in a terminal through the input method, as typing it would (the app's dev
    /// checks): its macOS key code, the characters it gives, without modifiers, and the modifiers
    /// (NSEventModifierFlags).
    pub async fn press(id: u32, key_code: u32, characters: String, unmodified: String, flags: f64) {
        #[cfg(all(target_os = "macos", ghostty))]
        let _ = run_on_main_thread(move || imp::press(id, key_code as u16, characters, unmodified, flags as u64)).await;
        #[cfg(not(all(target_os = "macos", ghostty)))]
        let _ = (id, key_code, characters, unmodified, flags);
    }

    /// What a terminal shows, as text (the app's dev checks).
    pub async fn text(id: u32) -> Option<String> {
        #[cfg(all(target_os = "macos", ghostty))]
        {
            run_on_main_thread(move || imp::text(id)).await.ok().flatten()
        }
        #[cfg(not(all(target_os = "macos", ghostty)))]
        {
            let _ = id;
            None
        }
    }

    /// The next thing that happened in a terminal, as JSON: `{"k":"title","id","title"}`,
    /// `{"k":"pwd","id","pwd"}`, `{"k":"exited","id"}`, `{"k":"focused","id","on"}`. Null once
    /// there will be none (never, while the app runs).
    pub async fn next_event() -> Option<String> {
        #[cfg(all(target_os = "macos", ghostty))]
        {
            blocking(imp::next_event).await.ok().flatten()
        }
        #[cfg(not(all(target_os = "macos", ghostty)))]
        {
            None
        }
    }
}
