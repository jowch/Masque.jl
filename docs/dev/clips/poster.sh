#!/bin/bash
# Write a docs clip's poster, <clip>-poster.webp beside it: the clip's first frame, which shows
# the figure before anything happens and its title saying what to do. Pages show it while the
# clip loads and, for a reader who asks for reduced motion, until they press play.
#
#   docs/dev/clips/poster.sh <clip.mp4>...
set -euo pipefail
for clip in "$@"; do
  out="${clip%.mp4}-poster.webp"
  ffmpeg -y -loglevel error -i "$clip" -frames:v 1 -c:v libwebp -quality 80 "$out"
  ls -la "$out"
done
