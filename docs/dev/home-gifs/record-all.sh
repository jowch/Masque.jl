#!/bin/bash
# Record the Home hover loop. Docs must already be served at BASE.
#
#   docs/dev/home-gifs/record-all.sh [base-url]
set -euo pipefail
ROOT="$(realpath "$(dirname "$0")/../../..")"
BASE="${1:-http://localhost:8765}"
E2E="$ROOT/test/e2e"
OUT="$ROOT/docs/src/assets/home"
frames="/tmp/home-gifs/hover"
mkdir -p "$OUT"
cd "$E2E"
rm -rf "$frames"
node "$E2E/home_feature_gifs.mjs" "$BASE" hover "$frames"
python3 "$ROOT/docs/dev/clips/assemble_webp.py" "$frames" "$OUT/hover.webp" --length-ms 8000
(cd "$ROOT" && python3 docs/dev/home-gifs/stills.py)
ls -la "$OUT"
