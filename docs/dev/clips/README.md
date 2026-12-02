# Docs clips

A docs player records every state a reader can reach: every click, and every box a
`selects` brush can draw (`brush_states` in `docs/player_pipeline.jl`). Some examples can't
be a player, so their page shows a clip of the live notebook instead:

- the example redraws the figure in a way the player can't list ahead: picks that add up
  under `onchange`, a linked camera or pan. A player does replay `onchange` for every setting
  of the widget's controls (`control_states`) and for each single click (`discrete_states`);
- it holds several picks at once (`select = :many`), and a player records one change at a
  time;
- its brush has more distinct boxes than `BRUSH_STATES_MAX`;
- it shows the keyboard, a view's buttons, or a `RadioGroup` and `CheckboxGroup` at work,
  which a player doesn't record. The `keyboard` clip has no pointer (`noCursor`), and a
  badge shows each key it presses.

| Clip | Page | Notebook | Recorder |
|---|---|---|---|
| `docs/src/assets/example-cluster.mp4` | Examples › Compare a cluster | `cluster_notebook.jl` | `test/e2e/cluster_clip.mjs` |
| `docs/src/assets/example-threshold.mp4` | Examples › Threshold a mask | `threshold_notebook.jl` | `test/e2e/docs_clip.mjs threshold` |
| `docs/src/assets/example-segmentation.mp4` | Examples › Annotate a segmentation | `segmentation_notebook.jl` | `test/e2e/docs_clip.mjs segmentation` |
| `docs/src/assets/example-linked.mp4` | Examples › Filter one plot from another | `linked_notebook.jl` | `test/e2e/docs_clip.mjs linked` |
| `docs/src/assets/onchange.mp4` | Update the figure | `onchange_notebook.jl` | `test/e2e/docs_clip.mjs onchange` |
| `docs/src/assets/view-linkaxes.mp4` | Pan, zoom and orbit › Pan and zoom a 2D axis | `linkaxes_notebook.jl` | `test/e2e/docs_clip.mjs linkaxes` |
| `docs/src/assets/view-linkcameras.mp4` | Pan, zoom and orbit › Turn several panels together | `linkcameras_notebook.jl` | `test/e2e/docs_clip.mjs linkcameras` |
| `docs/src/assets/selection-replace.mp4` | Selection › What replaces a selection | `selection_replace_notebook.jl` | `test/e2e/docs_clip.mjs selection-replace` |
| `docs/src/assets/selection-many.mp4` | Selection › Select several marks | `selection_many_notebook.jl` | `test/e2e/docs_clip.mjs selection-many` |
| `docs/src/assets/grid-many.mp4` | Heatmaps and images › Select several cells | `grid_many_notebook.jl` | `test/e2e/docs_clip.mjs grid-many` |
| `docs/src/assets/grid-regions.mp4` | Heatmaps and images › Select whole regions | `grid_regions_notebook.jl` | `test/e2e/docs_clip.mjs grid-regions` |
| `docs/src/assets/grid-brush.mp4` | Heatmaps and images › Brush a block of cells | `grid_brush_notebook.jl` | `test/e2e/docs_clip.mjs grid-brush` |
| `docs/src/assets/widgets-classes.mp4` | Build a widget (top); Label points into classes › Build the widget | `classes_notebook.jl` | `test/e2e/docs_clip.mjs classes` |
| `docs/src/assets/view-pan.mp4` | Pan, zoom and orbit (top) | `view_pan_notebook.jl` | `test/e2e/docs_clip.mjs view-pan` |
| `docs/src/assets/view-orbit.mp4` | Pan, zoom and orbit › Orbit an `Axis3` | `view_orbit_notebook.jl` | `test/e2e/docs_clip.mjs view-orbit` |
| `docs/src/assets/readout-colorbar.mp4` | Read coordinates › Read a colorbar value | `colorbar_notebook.jl` | `test/e2e/docs_clip.mjs colorbar` |
| `docs/src/assets/readout-threshold.mp4` | Read coordinates › Drag a threshold | `readout_threshold_notebook.jl` | `test/e2e/docs_clip.mjs readout-threshold` |
| `docs/src/assets/readout-colorbar-threshold.mp4` | Read coordinates › Drag a cutoff on a colorbar | `readout_colorbar_threshold_notebook.jl` | `test/e2e/docs_clip.mjs readout-colorbar-threshold` |
| `docs/src/assets/readout-band.mp4` | Read coordinates › Set a range with two thresholds | `band_notebook.jl` | `test/e2e/docs_clip.mjs band` |
| `docs/src/assets/view-buttons.mp4` | Pan, zoom and orbit › Buttons | `view_buttons_notebook.jl` | `test/e2e/docs_clip.mjs view-buttons` |
| `docs/src/assets/choices.mp4` | Sliders, toggles and menus › Radio buttons and checkbox lists | `choices_notebook.jl` | `test/e2e/docs_clip.mjs choices` |
| `docs/src/assets/keyboard.mp4` | Keyboard and screen readers (top) | `keyboard_notebook.jl` | `test/e2e/docs_clip.mjs keyboard` |

The Home page's hover loop has its own recorder: see `docs/dev/home-gifs/README.md`. Its
selection loop is `selection-many.mp4` above. The README loop is `docs_clip.mjs readme`: see
`docs/dev/readme-demo/README.md`.

## Formats

Every clip is recorded at `deviceScaleFactor: 2` and kept at that size, so a Retina screen
shows the UI text sharp. Pages show a guide clip at most 640 px wide and a Home loop at most
720 px.

- **MP4** for the guide clips (15–25 s), which a reader pauses and replays, and for the short
  loops where the whole figure moves (`view-pan`, `view-orbit`, `view-buttons`).
  `assemble_mp4.sh` writes H.264 at CRF 22 with `-tune animation`.
- **Lossless animated WebP** for loops where only the overlay changes (Home's hover loop, the
  README loop): sharper than a GIF and shown with a plain markdown image. `assemble_webp.py` writes
  them with libwebp's animation encoder through Pillow, which stores only what changed between
  frames. Where the whole figure moves, lossless WebP is 5–18× the MP4 (view-pan: 2.8 MB
  against 155 KB), and ffmpeg's own WebP encoder, which stores whole frames, is worse still.
  One exception: Home's hero plays an MP4 encode of the README loop
  (`docs/dev/readme-demo/hero_mp4.py`), because it loads beside the "Try it" notebook and the MP4
  is a fifth of the WebP's size; side by side the two look the same.

Re-record from `test/e2e`, with a Pluto server whose notebooks can load this checkout
(`serve.jl` with `MASQUE_DEV_ENV` set to a warmed env, see `CLAUDE.md`) and `ffmpeg` on
PATH:

```sh
MASQUE_DEV_ENV=~/.julia/environments/masque-dev julia serve.jl 1240 &
# poll curl http://localhost:1240 → 200
node cluster_clip.mjs http://127.0.0.1:1240 "$PWD/../../docs/dev/clips/cluster_notebook.jl" /tmp/cluster-clip
../../docs/dev/clips/assemble_mp4.sh /tmp/cluster-clip ../../docs/src/assets/example-cluster.mp4
# the guide clips: docs_clip.mjs <url> <notebook> <frames-dir> <clip>
node docs_clip.mjs http://127.0.0.1:1240 "$PWD/../../docs/dev/clips/grid_many_notebook.jl" /tmp/grid-many grid-many
../../docs/dev/clips/assemble_mp4.sh /tmp/grid-many ../../docs/src/assets/grid-many.mp4
node docs_clip.mjs http://127.0.0.1:1240 "$PWD/../../docs/dev/clips/view_pan_notebook.jl" /tmp/view-pan view-pan
../../docs/dev/clips/assemble_mp4.sh /tmp/view-pan ../../docs/src/assets/view-pan.mp4 40
```

`cluster_clip.mjs` drags the box three times (set it down on the upper cluster, move it to the
lower one, pull a corner in to half of it) and waits after each release until Julia has
redrawn the histogram, so every histogram in the clip is a real recomputation.
`assemble_mp4.sh` keeps the captured pacing; its optional third argument sets how long the
last frame holds (1500 ms, or 40 for the `view-pan`, `view-orbit` and `view-buttons` loops,
which end where they start).

`assemble_mp4.sh` also writes the clip's poster, `<clip>-poster.webp` beside it, from the
clip's first frame (`poster.sh`; run it on its own after replacing a clip some other way). A
page embeds a clip without `autoplay`, so it loads only when the reader scrolls near it and
stands still on its poster for a reader who asks for reduced motion
(`docs/src/.vitepress/theme/masque-loops.ts`). Give the tag the clip's own width and height,
so the page keeps its space while it loads:

```html
<video class="masque-guide-clip" id="masque-…-clip" src="./assets/<clip>.mp4" width="1448" height="804" title="…"
       poster="./assets/<clip>-poster.webp" controls muted loop playsinline preload="none"
       style="width:100%;max-width:640px;height:auto;border:0;background:transparent;"></video>
```

`docs_clip.mjs` aims from the widget's manifest, which each guide notebook writes into a
hidden cell, and after each move it waits until Julia has redrawn the figure or the readout
below it. Its notebooks keep the guide page's code, with a title that says what to do.

## Warm-up

Julia compiles each redraw the first time it runs, so on a fresh kernel the first click or
drag takes seconds to answer, and a clip recorded cold opens on a figure that seems stuck.
Every live recorder (`docs_clip.mjs`, `cluster_clip.mjs`) therefore makes its moves once
with capture off, then reruns the figure cell (cell 2 in every clip notebook) through its
hidden run button and waits for the widget to mount again
(`test/e2e/clip_warmup.mjs`). The recorded take starts from the notebook's first state on a
kernel that has compiled every redraw in it; the recorder stops if the reset brings back a
different figure or readout. Each answer's wait is logged, `warm-up: …` for the cold pass
and `clip: …` for the take, so a log shows what the warm-up saved: after a click the wait for
the redraw (`answered in … ms`), and in a drag the wait for the first frame (`first frame
after … ms`). A slow first answer in the take means the warm-up missed a compile.

A new clip needs nothing extra as long as its notebook keeps the figure, its interactables
and the widget in cell 2, so that rerunning that cell resets everything the clip changes.
