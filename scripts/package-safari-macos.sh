#!/bin/sh
set -eu

# Build a clean Safari extension folder/zip for local macOS testing.
# Usage:
#   sh scripts/package-safari-macos.sh
#   sh scripts/package-safari-macos.sh --xcode
#
# Default mode creates dist/intermission-safari-extension and a zip that can
# be loaded with Safari Settings > Developer > Add Temporary Extension.
# --xcode also runs Apple's packager on a Mac to create a macOS-only Xcode
# project for a persistent local app build.

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
DIST="$ROOT/dist"
EXT_DIR="$DIST/intermission-safari-extension"
ZIP_PATH="$DIST/intermission-safari-extension.zip"
MODE="${1:-temporary}"

case "$MODE" in
  temporary|--xcode) ;;
  *)
    echo "Usage: sh scripts/package-safari-macos.sh [--xcode]" >&2
    exit 2
    ;;
esac

if command -v node >/dev/null 2>&1; then
  (cd "$ROOT" && node scripts/security-check.mjs)
  (cd "$ROOT" && node --test tests/*.test.mjs >/dev/null)
fi

rm -rf "$EXT_DIR" "$ZIP_PATH"
mkdir -p "$EXT_DIR/content" "$EXT_DIR/popup" "$EXT_DIR/icons" "$EXT_DIR/docs"

cp "$ROOT/manifest.json" "$EXT_DIR/manifest.json"
cp "$ROOT/background.js" "$EXT_DIR/background.js"
cp "$ROOT/popup/popup.html" "$ROOT/popup/popup.css" "$ROOT/popup/popup.js" "$EXT_DIR/popup/"
cp "$ROOT/docs/privacy.html" "$EXT_DIR/docs/privacy.html"

for file in visibilityGuard.js common.js adHeuristics.js hulu.js disneyplus.js peacock.js hbomax.js netflix.js primevideo.js; do
  cp "$ROOT/content/$file" "$EXT_DIR/content/$file"
done

# Disabled YouTube reference code stays in the repo, but is deliberately not
# shipped in the local Safari package.
if [ -e "$EXT_DIR/content/youtube.js" ]; then
  echo "Refusing to package disabled YouTube code" >&2
  exit 1
fi

for icon in icon16.png icon32.png icon48.png icon128.png; do
  if [ ! -f "$ROOT/icons/$icon" ]; then
    echo "Missing icons/$icon. Clone the full repo before packaging." >&2
    exit 1
  fi
  cp "$ROOT/icons/$icon" "$EXT_DIR/icons/$icon"
done

if command -v ditto >/dev/null 2>&1; then
  (cd "$EXT_DIR" && ditto -c -k --sequesterRsrc . "$ZIP_PATH")
elif command -v zip >/dev/null 2>&1; then
  (cd "$EXT_DIR" && zip -qr "$ZIP_PATH" .)
else
  echo "Created $EXT_DIR"
  echo "No ditto or zip found; load the folder in Safari instead of a zip."
fi

echo "Safari extension folder: $EXT_DIR"
[ -f "$ZIP_PATH" ] && echo "Safari extension zip: $ZIP_PATH"

if [ "$MODE" = "--xcode" ]; then
  if [ "$(uname -s)" != "Darwin" ]; then
    echo "--xcode mode must run on macOS with Xcode installed." >&2
    exit 1
  fi
  if ! xcrun --find safari-web-extension-packager >/dev/null 2>&1; then
    echo "safari-web-extension-packager not found. Install/open Xcode and select it with xcode-select." >&2
    exit 1
  fi
  rm -rf "$ROOT/safari-macos"
  xcrun safari-web-extension-packager "$EXT_DIR" \
    --project-location "$ROOT/safari-macos" \
    --app-name Intermission \
    --bundle-identifier com.sohampatil.intermission \
    --swift \
    --macos-only \
    --copy-resources \
    --no-open \
    --no-prompt
  echo "Xcode project created under: $ROOT/safari-macos"
  echo "Open it in Xcode, choose Sign to Run Locally for app and extension targets, then Run."
fi
