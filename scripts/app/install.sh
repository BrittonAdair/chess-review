#!/bin/bash
# Installs Chess Review as an always-on local app:
#  - builds the app (npm run build)
#  - a launch agent runs `vite preview` on localhost:5173 at login and keeps it running
#  - "Chess Review.app" in ~/Applications (Spotlight, Launchpad) and an alias on the Desktop
# Safe to run again: it replaces the previous install. Undo with scripts/app/uninstall.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
LABEL="com.brittonadair.chess-review"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
APP="$HOME/Applications/Chess Review.app"
LOG="$HOME/Library/Logs/chess-review.log"
NODE="$(command -v node)"
NODE_BIN="$(dirname "$NODE")"

echo "Building…"
(cd "$ROOT" && npm run build >/dev/null)

echo "Writing launch agent…"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE</string>
    <string>$ROOT/node_modules/vite/bin/vite.js</string>
    <string>preview</string>
    <string>--port</string><string>5173</string>
    <string>--strictPort</string>
    <string>--host</string><string>localhost</string>
  </array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$NODE_BIN:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
    <key>HOME</key><string>$HOME</string>
    <key>VITE_CONFIG_NATIVE_IGNORE_WARNING</key><string>true</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
PLISTEOF
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"

echo "Creating Chess Review.app…"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$ROOT/scripts/app/launcher.sh" "$APP/Contents/MacOS/Chess Review"
chmod +x "$APP/Contents/MacOS/Chess Review"
cp "$ROOT/scripts/app/ChessReview.icns" "$APP/Contents/Resources/ChessReview.icns"
cat > "$APP/Contents/Info.plist" <<INFOEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Chess Review</string>
  <key>CFBundleDisplayName</key><string>Chess Review</string>
  <key>CFBundleIdentifier</key><string>$LABEL.launcher</string>
  <key>CFBundleExecutable</key><string>Chess Review</string>
  <key>CFBundleIconFile</key><string>ChessReview</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSUIElement</key><true/>
</dict>
</plist>
INFOEOF
touch "$APP"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP" >/dev/null 2>&1 || true
mdimport "$APP" >/dev/null 2>&1 || true

echo "Adding a Desktop alias…"
rm -f "$HOME/Desktop/Chess Review"
osascript -e "tell application \"Finder\" to make alias file to POSIX file \"$APP\" at POSIX file \"$HOME/Desktop\"" >/dev/null 2>&1 || ln -sf "$APP" "$HOME/Desktop/Chess Review"

echo "Done. Open \"Chess Review\" from Spotlight, Launchpad, Applications, or the Desktop."
echo "Server: http://localhost:5173 (log: $LOG)"
