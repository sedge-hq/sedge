#!/bin/sh
# Install from the unpacked folder. Default to a personal installation.
#   ./install.sh                     install or update for this user
#   ./install.sh --uninstall          remove it and its launcher, keeping ~/.sedge
#   sudo ./install.sh --system        install or update in /opt for everyone
#   sudo ./install.sh --system --uninstall
set -eu
usage() { echo "Usage: ./install.sh [--system] [--uninstall]" >&2; exit 2; }
system=false
if [ "${1:-}" = --system ]; then
    shift
    system=true
    export PATH=/usr/sbin:/usr/bin:/sbin:/bin
    umask 022
    if [ "$(id -u)" != 0 ]; then
        echo "A system install needs an administrator. See https://sedge.sh/docs/desktop#linux" >&2
        exit 1
    fi
    target=/opt/sedge-desktop
    apps=/usr/local/share/applications
    profile=/etc/apparmor.d/sh.sedge.desktop
    if [ -L "$target" ] || { [ -e "$target" ] && [ ! -f "$target/.sedge-install" ]; }; then
        echo "$target isn't a Sedge system installation. Leaving it in place." >&2
        exit 1
    fi
else
    target="${XDG_DATA_HOME:-$HOME/.local/share}/../opt/sedge-desktop"
    mkdir -p "$(dirname "$target")"
    target=$(cd "$(dirname "$target")" && pwd -P)/sedge-desktop
    if [ -L "$target" ] || { [ -e "$target" ] && [ ! -f "$target/Sedge" ]; }; then
        echo "Keeping the existing $target. Choose a different location." >&2
        exit 1
    fi
    apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
fi
entry="$apps/sh.sedge.desktop.desktop"
[ "$#" -le 1 ] || usage
if [ "${1:-}" = --uninstall ]; then
    if $system; then
        [ -f "$target/.sedge-install" ] || { echo "No system installation."; exit 0; }
        if [ ! -L "$profile" ] && [ -f "$profile" ] && cmp -s "$target/.sedge-apparmor" "$profile"; then
            if [ -d /sys/kernel/security/apparmor ]; then apparmor_parser -R "$profile"; fi
            rm "$profile"
        fi
    fi
    if [ -d "$target" ]; then rm -r "$target"; fi
    if [ -f "$entry" ] && grep -Fqx "Exec=\"$target/Sedge\"" "$entry"; then rm "$entry"; fi
    echo "Removed Sedge from $target. Your data in ~/.sedge stays."
    exit 0
fi
[ "$#" = 0 ] || usage

here=$(cd "$(dirname "$0")" && pwd -P)
[ -x "$here/Sedge" ] && [ -f "$here/Sedge" ] || { echo "No Sedge program in $here." >&2; exit 1; }

if [ -L "$entry" ] || { [ -e "$entry" ] && ! grep -Fqx "Exec=\"$target/Sedge\"" "$entry"; }; then
    echo "Keeping the existing launcher at $entry. Move it aside before installing." >&2
    exit 1
fi

if $system || [ "$here" != "$target" ]; then
    # Stage only release files, on the same filesystem as the destination.
    parent=$(dirname "$target")
    mkdir -p "$parent"
    stage=$(mktemp -d "$parent/.sedge-install.XXXXXXXX")
    cleanup() {
        if [ -d "$stage/old" ] && [ ! -e "$target" ]; then
            mv "$stage/old" "$target" || return 1
        fi
        rm -r "$stage"
    }
    trap cleanup EXIT
    mkdir "$stage/app"
    for file in Sedge install.sh sedge.png sedge nsh sh.sedge.desktop.desktop sh.sedge.desktop.metainfo.xml sh.sedge.desktop.png; do
        cp -R "$here/$file" "$stage/app/"
    done
    if [ -n "$(find "$stage/app" ! -type d ! -type f -print -quit)" ]; then
        echo "Unexpected file in the app. Use the original Linux release archive." >&2
        exit 1
    fi
    if $system; then
        # Only a root-owned Sedge can use the system profile.
        chmod -R a+rX,go-w,ug-s "$stage/app"
        touch "$stage/app/.sedge-install"
    fi
    if $system && [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || :)" = 1 ]; then
        # Ubuntu 24.04 protects user namespace creation. WebKit uses one for its sandbox.
        cat > "$stage/app/.sedge-apparmor" <<'PROFILE'
abi <abi/4.0>,
include <tunables/global>

profile sh.sedge.desktop /opt/sedge-desktop/Sedge flags=(unconfined) {
    userns,
    include if exists <local/sh.sedge.desktop>
}
PROFILE
        if [ -L "$profile" ] || { [ -e "$profile" ] && ! cmp -s "$target/.sedge-apparmor" "$profile"; }; then
            echo "Keeping your existing AppArmor profile at $profile."
            rm "$stage/app/.sedge-apparmor"
        else
            apparmor_parser -r "$stage/app/.sedge-apparmor"
            install -m 644 "$stage/app/.sedge-apparmor" "$profile"
        fi
    elif $system && [ -f "$target/.sedge-apparmor" ]; then
        cp "$target/.sedge-apparmor" "$stage/app/"
    fi
    if [ -d "$target" ]; then mv "$target" "$stage/old"; fi
    mv "$stage/app" "$target"
fi
mkdir -p "$apps"
cat > "$entry" <<EOF
[Desktop Entry]
Type=Application
Name=Sedge
Comment=An always-on agent that lives on your machine
Exec="$target/Sedge"
Icon=$target/sedge.png
Terminal=false
Categories=Development;Utility;
StartupWMClass=Sedge
EOF
command -v update-desktop-database > /dev/null 2>&1 && update-desktop-database "$apps" || true
echo "Installed Sedge in $target. Open it from your app list, or run $target/Sedge."
if ! $system && [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || :)" = 1 ]; then
    echo "For apps and the terminal on Ubuntu, see https://sedge.sh/docs/desktop#linux"
fi
