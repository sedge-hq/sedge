// Links libghostty (Ghostty's embedding library) into the app on macOS, when it has been built
// (`bun scripts/ghostty.ts` puts it in ./ghostty). Without it, or elsewhere, the crate builds as
// before and the terminal panel draws with ghostty-web: `cfg(ghostty)` says which.
use std::path::PathBuf;

fn main() {
    println!("cargo:rustc-check-cfg=cfg(ghostty)");
    println!("cargo:rerun-if-env-changed=SEDGE_GHOSTTY_DIR");
    let dir = std::env::var("SEDGE_GHOSTTY_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("ghostty"));
    let lib = dir.join("lib").join("libghostty-internal.a");
    println!("cargo:rerun-if-changed={}", lib.display());
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("macos") || !lib.exists() {
        return;
    }
    println!("cargo:rustc-cfg=ghostty");
    println!("cargo:rustc-link-search=native={}", dir.join("lib").display());
    println!("cargo:rustc-link-lib=static=ghostty-internal");
    println!("cargo:rustc-link-lib=c++");
    for framework in [
        "AppKit",
        "Carbon",
        "CoreFoundation",
        "CoreGraphics",
        "CoreText",
        "CoreVideo",
        "Foundation",
        "IOSurface",
        "Metal",
        "QuartzCore",
        "UniformTypeIdentifiers",
    ] {
        println!("cargo:rustc-link-lib=framework={framework}");
    }
}
