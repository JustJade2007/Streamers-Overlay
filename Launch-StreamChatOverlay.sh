#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if [ -f "dist/StreamChatOverlay.AppImage" ]; then
  chmod +x "dist/StreamChatOverlay.AppImage"
  nohup "./dist/StreamChatOverlay.AppImage" >/dev/null 2>&1 &
  exit 0
fi

npm start
