"""Write the Home hover loop's still, shown with reduced motion and before the loop starts:
docs/src/assets/home/hover-still.webp, the middle frame of hover.webp (a tooltip showing).
The selection loop is a guide clip, selection-many.mp4, whose poster docs/dev/clips/poster.sh
writes.

    python3 docs/dev/home-gifs/stills.py   (from the repository root; needs Pillow)
"""

from PIL import Image

HOME = "docs/src/assets/home"

im = Image.open(f"{HOME}/hover.webp")
im.seek(im.n_frames // 2)
im.convert("RGB").save(f"{HOME}/hover-still.webp", quality=85)
