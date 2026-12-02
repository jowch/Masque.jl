"""Write the Home loops' stills, shown with reduced motion and before a loop starts:

- docs/src/assets/home/hover-still.webp: the middle frame of hover.webp (a tooltip showing).
- docs/src/assets/home/selection-many-poster.webp: the first frame of selection-many.mp4.

    python3 docs/dev/home-gifs/stills.py   (from the repository root; needs Pillow, ffmpeg)
"""

import subprocess

from PIL import Image

HOME = "docs/src/assets/home"

im = Image.open(f"{HOME}/hover.webp")
im.seek(im.n_frames // 2)
im.convert("RGB").save(f"{HOME}/hover-still.webp", quality=85)

subprocess.run(
    ["ffmpeg", "-y", "-loglevel", "error", "-i", "docs/src/assets/selection-many.mp4",
     "-frames:v", "1", "-c:v", "libwebp", "-quality", "80", f"{HOME}/selection-many-poster.webp"],
    check=True,
)
