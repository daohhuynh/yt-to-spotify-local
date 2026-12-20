#!/bin/sh
# Chrome starts native helpers with a very short PATH, so add Homebrew's bin
# folders. yt-dlp also needs deno from there to handle YouTube.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
exec python3 "$(dirname "$0")/host.py" "$@"
