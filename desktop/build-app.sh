#!/bin/zsh
# Builds desktop/SendtoTV.app (Dock launcher) and installs it to /Applications.
# Usage: desktop/build-app.sh [--pin-dock]
set -e

DESKTOP_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$DESKTOP_DIR/.." && pwd)"
APP_NAME="SendtoTV.app"
BUILD_DIR="$DESKTOP_DIR/build"
APP_DIR="$BUILD_DIR/$APP_NAME"
ICON_SRC="$DESKTOP_DIR/AppIcon.svg"
ICNS="$BUILD_DIR/AppIcon.icns"

mkdir -p "$BUILD_DIR"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "==> Rendering app icon"
# sips rasterizes the SVG with a real transparent background (unlike qlmanage,
# which composites QuickLook thumbnails onto opaque white).
PNG1024="$WORK/AppIcon.png"
sips -s format png "$ICON_SRC" --out "$PNG1024" >/dev/null
ICONSET="$WORK/AppIcon.iconset"
mkdir -p "$ICONSET"
make_icon() {
  local size="$1" name="$2"
  sips -z "$size" "$size" "$PNG1024" --out "$ICONSET/$name" >/dev/null
}
make_icon 16 "icon_16x16.png"
make_icon 32 "icon_16x16@2x.png"
make_icon 32 "icon_32x32.png"
make_icon 64 "icon_32x32@2x.png"
make_icon 128 "icon_128x128.png"
make_icon 256 "icon_128x128@2x.png"
make_icon 256 "icon_256x256.png"
make_icon 512 "icon_256x256@2x.png"
make_icon 512 "icon_512x512.png"
cp "$PNG1024" "$ICONSET/icon_512x512@2x.png"
iconutil -c icns "$ICONSET" -o "$ICNS"

echo "==> Assembling $APP_NAME"
rm -rf "$APP_DIR"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"
cp "$DESKTOP_DIR/Info.plist" "$APP_DIR/Contents/Info.plist"
cp "$ICNS" "$APP_DIR/Contents/Resources/AppIcon.icns"
sed "s|__PROJECT_DIR__|$PROJECT_DIR|g" "$DESKTOP_DIR/launcher.sh" > "$APP_DIR/Contents/MacOS/SendtoTV"
chmod +x "$APP_DIR/Contents/MacOS/SendtoTV"
printf 'APPL????' > "$APP_DIR/Contents/PkgInfo"

echo "==> Signing (ad-hoc)"
codesign --force --deep --sign - "$APP_DIR" >/dev/null

echo "==> Installing to /Applications/$APP_NAME"
rm -rf "/Applications/$APP_NAME"
ditto "$APP_DIR" "/Applications/$APP_NAME"

if [[ "${1:-}" == "--pin-dock" ]]; then
  echo "==> Adding to Dock"
  "$DESKTOP_DIR/pin-dock.sh"
fi

echo "Done: /Applications/$APP_NAME"
