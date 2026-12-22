#!/bin/bash
# Removes the always-on server, the app, and the Desktop alias (your saved games and analyses stay in the browser).
LABEL="com.brittonadair.chess-review"
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
rm -rf "$HOME/Applications/Chess Review.app"
rm -f "$HOME/Desktop/Chess Review"
echo "Chess Review app and background server removed."
