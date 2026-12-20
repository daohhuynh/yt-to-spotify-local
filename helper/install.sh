#!/bin/bash
# Registers the helper with Chrome, and with other Chromium browsers it finds.
# Run it again after moving the repo. Run it with --uninstall to remove it.
set -euo pipefail

HOST_NAME="com.daohhuynh.yt_to_spotify_local"
EXTENSION_ID="fdhpimdffkafdocibflflogkdpajpjac"
HELPER_DIR="$(cd "$(dirname "$0")" && pwd)"
HOST_PATH="$HELPER_DIR/host.sh"

BROWSERS=(
  "Google/Chrome"
  "Google/Chrome Beta"
  "Google/Chrome Canary"
  "Chromium"
  "BraveSoftware/Brave-Browser"
  "Microsoft Edge"
  "Vivaldi"
  "Arc/User Data"
)

if [[ "${1:-}" == "--uninstall" ]]; then
  for browser in "${BROWSERS[@]}"; do
    manifest="$HOME/Library/Application Support/$browser/NativeMessagingHosts/$HOST_NAME.json"
    if [[ -f "$manifest" ]]; then
      rm "$manifest"
      echo "Removed the helper from $browser."
    fi
  done
  exit 0
fi

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
missing=()
for tool in python3 yt-dlp ffmpeg; do
  command -v "$tool" >/dev/null || missing+=("$tool")
done
if (( ${#missing[@]} )); then
  echo "Missing ${missing[*]}. Install with brew install ${missing[*]} and run this again."
  exit 1
fi

chmod +x "$HOST_PATH" "$HELPER_DIR/host.py"

found=0
for browser in "${BROWSERS[@]}"; do
  base="$HOME/Library/Application Support/$browser"
  [[ -d "$base" ]] || continue
  mkdir -p "$base/NativeMessagingHosts"
  python3 - "$base/NativeMessagingHosts/$HOST_NAME.json" "$HOST_PATH" "$HOST_NAME" "$EXTENSION_ID" <<'PY'
import json, sys
out, path, name, ext = sys.argv[1:]
with open(out, "w") as f:
    json.dump({
        "name": name,
        "description": "Runs yt-dlp for the yt-to-spotify-local extension",
        "path": path,
        "type": "stdio",
        "allowed_origins": ["chrome-extension://%s/" % ext],
    }, f, indent=2)
PY
  echo "Registered the helper with $browser."
  found=1
done

if (( ! found )); then
  echo "Didn't find Chrome or another Chromium browser in ~/Library/Application Support."
  exit 1
fi
echo "Done. Reload the extension in chrome://extensions if it's already loaded."
