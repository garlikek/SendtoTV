#!/bin/zsh
# Adds /Applications/SendtoTV.app to the Dock's persistent apps (idempotent).
set -e

APP_PATH="/Applications/SendtoTV.app"
if [[ ! -d "$APP_PATH" ]]; then
  echo "Install the app first: desktop/build-app.sh" >&2
  exit 1
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
PLIST="$TMP/dock.plist"
defaults export com.apple.dock "$PLIST"

python3 - "$PLIST" "$APP_PATH" <<'PY'
import plistlib, sys
plist_path, app_path = sys.argv[1], sys.argv[2]
with open(plist_path, "rb") as f:
    dock = plistlib.load(f)
apps = dock.get("persistent-apps", [])
url = "file://" + app_path.rstrip("/") + "/"
already = any(
    (entry.get("tile-data", {}).get("file-data", {}) or {}).get("_CFURLString") == url
    for entry in apps
)
if not already:
    apps.append({
        "tile-data": {
            "file-data": {
                "_CFURLString": url,
                "_CFURLStringType": 0,
            },
            "file-label": "SendtoTV",
            "file-type": 41,
        },
        "tile-type": "file-tile",
    })
    dock["persistent-apps"] = apps
    with open(plist_path, "wb") as f:
        plistlib.dump(dock, f, fmt=plistlib.FMT_XML)
    print("added")
else:
    print("already-present")
PY

if ! grep -q "SendtoTV.app" <(defaults read com.apple.dock persistent-apps 2>/dev/null); then
  defaults import com.apple.dock "$PLIST"
  killall Dock 2>/dev/null || true
  echo "Dock updated."
else
  echo "SendtoTV is already in the Dock."
fi
