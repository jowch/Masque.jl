"""Write the docs site's hero loop, docs/src/assets/home/hero.mp4, and its poster from the
README's animated WebP (docs/src/assets/demo.webp), so both show the same recording.

The site plays an MP4 because it is about a fifth of the WebP's size, and the hero loads
alongside the home page's "Try it" notebook; GitHub shows only the WebP in the README.
H.264 at CRF 22 with -tune animation, as docs/dev/clips/assemble_mp4.sh writes the clips.

    python3 docs/dev/readme-demo/hero_mp4.py   (from the repository root; needs Pillow, ffmpeg)
"""

import os
import subprocess
import tempfile

from PIL import Image

SRC = "docs/src/assets/demo.webp"
OUT = "docs/src/assets/home/hero.mp4"
POSTER = "docs/src/assets/home/hero-poster.webp"

im = Image.open(SRC)
with tempfile.TemporaryDirectory() as tmp:
    lines = []
    for i in range(im.n_frames):
        im.seek(i)
        path = os.path.join(tmp, f"f{i:04d}.png")
        im.convert("RGB").save(path)
        if i == 0:
            im.convert("RGB").save(POSTER, quality=80)
        lines += [f"file '{path}'", f"duration {im.info.get('duration', 100) / 1000:.4f}"]
    # The concat demuxer drops the last duration unless the final file is listed once more.
    lines.append(f"file '{path}'")
    concat = os.path.join(tmp, "concat.txt")
    with open(concat, "w") as f:
        f.write("\n".join(lines) + "\n")
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", concat,
         "-vf", "fps=30,crop=trunc(iw/2)*2:trunc(ih/2)*2:0:0,format=yuv420p",
         "-c:v", "libx264", "-preset", "slow", "-tune", "animation", "-crf", "22",
         "-movflags", "+faststart", "-an", OUT],
        check=True,
    )
for p in (OUT, POSTER):
    print(p, os.path.getsize(p), "bytes")
