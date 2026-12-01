#!/bin/sh
# Installs the Sedge desktop app for you alone, from the folder this script is in: the app goes to
# ~/.local/opt/sedge-desktop (where its own updates replace it) and a launcher entry to
# ~/.local/share/applications, so it shows in your desktop's app list.
#
#   ./install.sh               install, or reinstall over an older one
#   ./install.sh --uninstall   remove the app and its launcher entry (your sedge, ~/.sedge, stays)
set -eu
here=$(cd "$(dirname "$0")" && pwd)
target="${XDG_DATA_HOME:-$HOME/.local/share}/../opt/sedge-desktop"
target=$(mkdir -p "$(dirname "$target")" && cd "$(dirname "$target")" && pwd)/sedge-desktop
apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
entry="$apps/sh.sedge.desktop.desktop"

if [ "${1:-}" = "--uninstall" ]; then
    rm -rf "$target" "$entry"
    echo "Removed Sedge from $target. Your sedge (~/.sedge) is still there: sedge uninstall removes it."
    exit 0
fi

# The app's program: the executable at the top of its folder that isn't this script.
exe=
for f in "$here"/*; do
    if [ -f "$f" ] && [ -x "$f" ] && [ "$(basename "$f")" != "install.sh" ]; then exe=$(basename "$f"); fi
done
[ -n "$exe" ] || { echo "No program found in $here." >&2; exit 1; }

if [ "$here" != "$target" ]; then
    rm -rf "$target"
    cp -R "$here" "$target"
fi
mkdir -p "$apps"
cat > "$entry" <<EOF
[Desktop Entry]
Type=Application
Name=Sedge
Comment=An always-on agent that lives on your machine
Exec="$target/$exe"
Icon=$target/sedge.png
Terminal=false
Categories=Development;Utility;
StartupWMClass=Sedge
EOF
command -v update-desktop-database > /dev/null 2>&1 && update-desktop-database "$apps" || true
echo "Installed Sedge in $target. Open it from your app list, or run $target/$exe."
