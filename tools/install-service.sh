#!/bin/sh
# Installs (or removes) the Loupedeck app as a per-user background service,
# with a launcher entry and icons so it shows up in the menu.
#
#   sh tools/install-service.sh              install and start it
#   sh tools/install-service.sh --uninstall  remove it again
#
# Per-user, so nothing here needs root: the unit goes in
# ~/.config/systemd/user, the launcher in ~/.local/share/applications and the
# icons in ~/.local/share/icons/hicolor.
set -eu

APPDIR=$(cd "$(dirname "$0")/.." && pwd)
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICON_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor"
AUTOSTART_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/autostart"
UNIT=loupedeck-app.service
DESKTOP=loupedeck-app.desktop
AUTOSTART=loupedeck-app-autostart.desktop
SIZES="16 24 32 48 64 128 256"

say() { printf '%s\n' "$*"; }

if [ "${1:-}" = "--uninstall" ] || [ "${1:-}" = "-u" ]; then
    systemctl --user stop "$UNIT" 2>/dev/null || true
    systemctl --user disable "$UNIT" 2>/dev/null || true  # older installs enabled it
    rm -f "$UNIT_DIR/$UNIT" "$APPS_DIR/$DESKTOP" "$AUTOSTART_DIR/$AUTOSTART"
    for size in $SIZES; do rm -f "$ICON_DIR/${size}x${size}/apps/loupedeck-app.png"; done
    systemctl --user daemon-reload
    command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APPS_DIR" || true
    say "Removed the service, the launcher entry and the icons."
    say "Your settings and profiles are untouched (~/.config/loupedeck-app)."
    exit 0
fi

# The packaged Electron binary, so the service doesn't depend on npm, nvm or
# anything else being on PATH
ELECTRON="$APPDIR/node_modules/electron/dist/electron"
[ -x "$ELECTRON" ] || ELECTRON="$APPDIR/node_modules/.bin/electron"
if [ ! -x "$ELECTRON" ]; then
    say "Can't find Electron in $APPDIR/node_modules — run 'npm install' first."
    exit 1
fi
[ -f "$APPDIR/app/icons/tray.png" ] || (cd "$APPDIR" && npm run --silent icons)

# A copy started by hand owns the devices and the single-instance lock, so the
# service would start, find the lock taken and exit again
if pgrep -f "electron.*$APPDIR/app/main.js" >/dev/null 2>&1; then
    say "Note: the app is already running. Quit it (panel icon → Quit Loupedeck)"
    say "      and then: systemctl --user restart $UNIT"
    say ""
fi

mkdir -p "$UNIT_DIR" "$APPS_DIR" "$AUTOSTART_DIR"
subst() { sed -e "s|@APPDIR@|$APPDIR|g" -e "s|@ELECTRON@|$ELECTRON|g" "$1" > "$2"; }

subst "$APPDIR/tools/$UNIT.in" "$UNIT_DIR/$UNIT"
subst "$APPDIR/tools/$AUTOSTART.in" "$AUTOSTART_DIR/$AUTOSTART"

# Keep whatever launcher entry was there before, unless it already says the
# same thing (so installing twice doesn't pile up copies of our own)
new_desktop=$(mktemp)
subst "$APPDIR/tools/$DESKTOP.in" "$new_desktop"
if [ -s "$APPS_DIR/$DESKTOP" ] && ! cmp -s "$APPS_DIR/$DESKTOP" "$new_desktop"; then
    backup="$APPS_DIR/$DESKTOP.bak-$(date +%Y-%m-%dT%H-%M-%S)"
    cp "$APPS_DIR/$DESKTOP" "$backup"
    say "Kept the launcher entry that was there as $(basename "$backup")"
fi
cat "$new_desktop" > "$APPS_DIR/$DESKTOP"
rm -f "$new_desktop"
for size in $SIZES; do
    mkdir -p "$ICON_DIR/${size}x${size}/apps"
    cp "$APPDIR/app/icons/app-$size.png" "$ICON_DIR/${size}x${size}/apps/loupedeck-app.png"
done
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q -t -f "$ICON_DIR" 2>/dev/null || true
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APPS_DIR" || true

systemctl --user daemon-reload
# An install from before this was started by a systemd target; that never
# worked where the target stays inactive, and the autostart entry replaces it
systemctl --user disable "$UNIT" 2>/dev/null || true
# The session hands systemd the display at login (that's what the autostart
# entry does); importing it here starts it now, without logging out first
[ -n "${DISPLAY:-}" ] && systemctl --user import-environment DISPLAY XAUTHORITY || true
systemctl --user start "$UNIT"

say ""
say "Installed: $UNIT_DIR/$UNIT"
say "           $AUTOSTART_DIR/$AUTOSTART  (starts it with your session)"
say "           $APPS_DIR/$DESKTOP"
say "It starts with your desktop session and runs with its window closed;"
say "click the panel icon to bring the window up, or Quit there to stop it."
say ""
systemctl --user --no-pager --lines=0 status "$UNIT" || true
