#!/usr/bin/env bash
set -euo pipefail

echo "1/4 Building TypeScript & UI..."
bun run build

echo "2/4 Packaging Enteng.app..."
./node_modules/.bin/electron-builder --mac dir

APP_PATH=""
if [ -d "release/mac-arm64/Enteng.app" ]; then
  APP_PATH="release/mac-arm64/Enteng.app"
elif [ -d "release/mac/Enteng.app" ]; then
  APP_PATH="release/mac/Enteng.app"
else
  echo "Error: Enteng.app not found in release/" >&2
  exit 1
fi

SIGN_IDENTITY="${CODESIGN_IDENTITY:--}"
echo "3/4 Signing $APP_PATH (identity: $SIGN_IDENTITY)..."
codesign --force --deep --sign "$SIGN_IDENTITY" "$APP_PATH"
codesign --verify --deep --strict "$APP_PATH"

TARGET_DIR="${INSTALL_DIR:-/Applications}"
if [ ! -w "$TARGET_DIR" ]; then
  TARGET_DIR="$HOME/Applications"
  mkdir -p "$TARGET_DIR"
fi

DEST_APP="$TARGET_DIR/Enteng.app"
echo "4/4 Installing to $DEST_APP..."
rm -rf "$DEST_APP"
cp -R "$APP_PATH" "$DEST_APP"
xattr -cr "$DEST_APP"

echo "Done! Installed and signed: $DEST_APP"
