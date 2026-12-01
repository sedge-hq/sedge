#!/bin/sh
# Installs sedge: curl -fsSL sedge.sh | sh
#
# Downloads this machine's binary from the latest GitHub release into ~/.sedge/bin (or
# $SEDGE_HOME/bin). `sedge update` and the daemon's auto-update replace it there. Set
# SEDGE_VERSION=0.0.1 to install a particular version.
set -eu

repo="sedge-hq/sedge"

case "$(uname -s)" in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    *) echo "sedge: no build for $(uname -s) yet; on Windows use: npm i -g @sedge-hq/sedge" >&2; exit 1 ;;
esac
case "$(uname -m)" in
    arm64 | aarch64) cpu=arm64 ;;
    x86_64 | amd64) cpu=x64 ;;
    *) echo "sedge: no build for $(uname -m) yet" >&2; exit 1 ;;
esac

asset="sedge-$os-$cpu.tar.gz"
if [ -n "${SEDGE_VERSION:-}" ]; then
    url="https://github.com/$repo/releases/download/v$SEDGE_VERSION/$asset"
else
    url="https://github.com/$repo/releases/latest/download/$asset"
fi

home="${SEDGE_HOME:-$HOME/.sedge}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

echo "Downloading ${asset}..."
curl -fsSL "$url" -o "$tmp/$asset"
tar -xzf "$tmp/$asset" -C "$tmp"
mkdir -p "$home/bin"
# The binary goes in as a new file, renamed over the old one: written over in place, macOS keeps
# the old binary's code signature for the file and kills the new one when it starts. A daemon
# still running the old one keeps it until it restarts.
mv "$tmp/bin/sedge" "$tmp/sedge"
cp -R "$tmp/bin/." "$home/bin/"
cp "$tmp/sedge" "$home/bin/.sedge.new"
chmod +x "$home/bin/.sedge.new"
mv -f "$home/bin/.sedge.new" "$home/bin/sedge"

echo "Installed $("$home/bin/sedge" --version) to $home/bin/sedge"

# Tab completion: sedge writes its own scripts, so they match this version (it rewrites them after
# an update). Fish loads its completions by itself; zsh and bash load them from their startup file.
mkdir -p "$home/completions"
"$home/bin/sedge" completions zsh >"$home/completions/sedge.zsh" 2>/dev/null || true
"$home/bin/sedge" completions bash >"$home/completions/sedge.bash" 2>/dev/null || true
if command -v fish >/dev/null 2>&1; then
    mkdir -p "$HOME/.config/fish/completions"
    "$home/bin/sedge" completions fish >"$HOME/.config/fish/completions/sedge.fish" 2>/dev/null || true
fi

# The man page, which sedge writes from the docs it carries (and rewrites after an update). man
# looks in ../share/man beside each folder on PATH, so `man sedge` finds it once ~/.sedge/bin is
# there; only a MANPATH set by hand stops that search.
mkdir -p "$home/share/man/man1"
if ! "$home/bin/sedge" manual --roff >"$home/share/man/man1/sedge.1" 2>/dev/null; then
    rm -f "$home/share/man/man1/sedge.1"
fi

# The lines your startup file needs, written with $HOME so they stay readable.
case "$home" in
    "$HOME"/*) shown="\$HOME${home#"$HOME"}" ;;
    *) shown="$home" ;;
esac
case "${SHELL:-}" in
    */zsh)
        rc="$HOME/.zshrc"
        # compdef exists once compinit has run (Oh My Zsh and most setups do that).
        completion="if (( \$+functions[compdef] )) && [ -f \"$shown/completions/sedge.zsh\" ]; then source \"$shown/completions/sedge.zsh\"; fi"
        ;;
    */bash)
        rc="$HOME/.bashrc"
        completion="if [ -f \"$shown/completions/sedge.bash\" ]; then . \"$shown/completions/sedge.bash\"; fi"
        ;;
    *) rc="" ;;
esac
lines=""
# Only what isn't there yet: running the installer again adds nothing twice.
case ":$PATH:" in
    *":$home/bin:"*) ;;
    *)
        # Written as $HOME/…, as the full path, or as ~/…: any of them is already there.
        if [ -z "$rc" ] || ! { grep -qF "$shown/bin" "$rc" || grep -qF "$home/bin" "$rc" ||
            grep -qF "~${home#"$HOME"}/bin" "$rc"; } 2>/dev/null; then
            lines="export PATH=\"$shown/bin:\$PATH\""
        fi
        ;;
esac
# Completion set up already: this installer's line, or one loading `sedge completions` directly.
if [ -n "$rc" ] && ! grep -qE "completions/sedge|sedge (--)?completions" "$rc" 2>/dev/null; then
    lines="${lines:+$lines
}$completion"
fi
# A MANPATH without an empty entry replaces man's own search: add the man page's folder to it.
# Unset, or with an empty entry (a leading, trailing or double colon), man finds it by itself.
if [ -n "$rc" ] && [ -f "$home/share/man/man1/sedge.1" ] && [ -n "${MANPATH:-}" ]; then
    case ":$MANPATH:" in
        *":$home/share/man:"* | *"::"*) ;;
        *)
            if ! { grep -qF "$shown/share/man" "$rc" || grep -qF "$home/share/man" "$rc"; } 2>/dev/null; then
                lines="${lines:+$lines
}export MANPATH=\"$shown/share/man:\$MANPATH\""
            fi
            ;;
    esac
fi

if [ -z "$lines" ]; then
    echo "Run: sedge"
elif [ -z "$rc" ]; then
    echo "Add sedge to your PATH: $home/bin"
else
    # Piped into sh, the script's input is the download: ask on the terminal instead. Without one
    # (a script, CI), say what to add and change nothing.
    answer=n
    if (exec </dev/tty) 2>/dev/null; then
        printf "Add sedge to %s (PATH, tab completion, man page)? [Y/n] " "$rc" >/dev/tty
        read -r answer </dev/tty || answer=n
        [ -z "$answer" ] && answer=y
    fi
    case "$answer" in
        [yY]*)
            printf '\n# sedge\n%s\n' "$lines" >>"$rc"
            echo "Added to $rc. Open a new terminal, then run: sedge"
            ;;
        *)
            echo "To finish, add this to $rc:"
            echo "$lines" | sed 's/^/  /'
            ;;
    esac
fi
