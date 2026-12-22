#!/bin/bash
# "Chess Review.app": make sure the local server is up, then open the app in a Chrome app window.
URL="http://localhost:5173/"
LABEL="com.brittonadair.chess-review"

if ! curl -s -o /dev/null --max-time 1 "$URL"; then
  launchctl kickstart "gui/$(id -u)/$LABEL" >/dev/null 2>&1
  for _ in $(seq 1 40); do
    curl -s -o /dev/null --max-time 1 "$URL" && break
    sleep 0.25
  done
fi

if [ -d "/Applications/Google Chrome.app" ]; then
  open -na "Google Chrome" --args --app="$URL"
else
  open "$URL"
fi
