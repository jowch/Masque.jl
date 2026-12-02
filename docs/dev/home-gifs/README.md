# Home hover loop

Source for `docs/src/assets/home/hover.webp`, a lossless animated WebP recorded at 2× (see
`docs/dev/clips/README.md` § Formats). The pointer moves over Sirius, Rigel and Betelgeuse
and each tooltip shows. Home's selection loop is `selection-many.mp4`, recorded with the
guide clips (`docs/dev/clips/README.md`).

It is a Playwright recording against a harvested docs player (`home_hover_stars.html`, static
overlay HTML), not a live Pluto kernel, so it needs no warm-up. It needs a docs build served
at `http://localhost:8765/` (`python3 -m http.server` from `docs/build`), or the deployed
`https://jowch.github.io/Masque.jl/dev` when `main` shows what you want, Playwright in
`test/e2e`, and `python3` with Pillow:

```sh
docs/dev/home-gifs/record-all.sh http://localhost:8765
```

or, from `test/e2e`:

```sh
node home_feature_gifs.mjs http://localhost:8765 hover /tmp/home-gifs/hover
python3 ../../docs/dev/clips/assemble_webp.py /tmp/home-gifs/hover ../../docs/src/assets/home/hover.webp --length-ms 8000
```

`--length-ms 8000` rescales the capture to 8 s. The frames keep their 2× size.

`record-all.sh` then runs `stills.py`, which writes the still shown with reduced motion,
`hover-still.webp` (the loop's middle frame, with a tooltip showing). Run it on its own, from
the repository root, after re-recording the loop. The selection loop is a guide clip, so its
poster comes from `docs/dev/clips/poster.sh` (see `docs/dev/clips/README.md`).
