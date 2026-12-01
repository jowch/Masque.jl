// Record a docs clip from a live Pluto notebook: real pointer and key input on the widget,
// with every redraw and readout in the clip computed by Julia. The guide pages show these
// clips where the example redraws the figure (controls, `onchange`, linked cameras) or holds
// several picks at once (`select = :many`), which a docs player cannot record
// (docs/dev/clips/README.md). Run from test/e2e with a Pluto server whose notebooks can load
// Masque (serve.jl + MASQUE_DEV_ENV):
//
//   node docs_clip.mjs <pluto-url> <notebook-abs-path> <frames-dir> <clip>
//
// then docs/dev/clips/assemble_mp4.sh <frames-dir> docs/src/assets/<clip>.mp4. <clip> is a
// key of CLIPS below; its notebook is docs/dev/clips/<notebook> in the same table. The
// `readme` clip is the exception, a WebP from its own notebook: see docs/dev/readme-demo/README.md.
// The recorder makes a clip's moves once unrecorded first (clip_warmup.mjs), so the clip shows
// a kernel that has already compiled its redraws.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { paintCursor } from "./clip_frames.mjs";
import { shutdownOpenSession } from "./fresh_session.mjs";
import { firstFrameMs, gestureStamp, resetFigure, waitReleaseFrame } from "./clip_warmup.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Each clip: the notebook's cell-id prefix (`c1d500NN`, cells 2 = figure, 3 = widget,
// 4 = readout, 5 = the hidden manifest the recorder aims from) and the moves it makes.
// `noCursor` leaves the pointer out of the frames, for a clip driven by the keys alone.
const CLIPS = {
  "onchange": {
    notebook: "onchange_notebook.jl", nn: 2,
    async run(c) {
      // Pick four points one at a time (the line refits from the second), then take one out.
      for (const k of [1, 6, 3, 7]) {
        await c.glide(c.circle("pts", k), 800);
        await c.click(c.circle("pts", k));
        await c.settle(1100);
      }
      await c.glide(c.circle("pts", 3), 800);
      await c.click(c.circle("pts", 3));
      await c.settle(1800);
    },
  },
  "linkcameras": {
    notebook: "linkcameras_notebook.jl", nn: 3,
    async run(c) {
      // Turn the left panel; the right one follows.
      const a = c.px(c.mf.width * 0.25, c.mf.height * 0.55);
      await c.glide(a, 700);
      await c.page.mouse.down();
      await c.glide({ x: a.x + 150, y: a.y }, 2200, 55);
      await c.glide({ x: a.x + 150, y: a.y + 60 }, 1200, 30);
      await c.page.mouse.up();
      await c.settle(1200);
      await c.page.mouse.down();
      await c.glide({ x: a.x - 40, y: a.y + 20 }, 2200, 55);
      await c.page.mouse.up();
      await c.settle(1800);
    },
  },
  "linkaxes": {
    notebook: "linkaxes_notebook.jl", nn: 8,
    async run(c) {
      // Pan the left axis; the right one follows.
      const a = c.px(c.mf.width * 0.27, c.mf.height * 0.5);
      await c.glide(a, 700);
      await c.page.mouse.down();
      await c.glide({ x: a.x - 120, y: a.y - 30 }, 2000, 50);
      await c.page.mouse.up();
      await c.settle(1200);
      await c.page.mouse.down();
      await c.glide({ x: a.x + 20, y: a.y + 10 }, 1800, 45);
      await c.page.mouse.up();
      await c.settle(1800);
    },
  },
  "selection-many": {
    notebook: "selection_many_notebook.jl", nn: 4,
    async run(c) {
      // Click three cities, click one again to take it out, then drag a box over two more.
      for (const k of [0, 2, 3]) {
        await c.glide(c.circle("cities", k), 800);
        await c.click(c.circle("cities", k));
        await c.settle(900);
      }
      await c.glide(c.circle("cities", 2), 800);
      await c.click(c.circle("cities", 2));
      await c.settle(1200);
      // A box over Mexico City, Lima and São Paulo adds the two not picked yet.
      const from = c.data("cities", -106, 30);
      const to = c.data("cities", -35, -30);
      await c.glide(from, 900);
      await c.page.mouse.down();
      await c.glide(to, 1600, 40);
      await c.page.mouse.up();
      await c.settle(2000);
    },
  },
  "selection-replace": {
    notebook: "selection_replace_notebook.jl", nn: 16,
    async run(c) {
      // Click Tokyo, then Lagos, which replaces it; click Lagos again to clear it. Pick Lima
      // and clear it with a click on empty space, then pick Delhi and clear it with Escape.
      for (const k of [0, 2, 2, 3]) {
        await c.glide(c.circle("cities", k), 800);
        await c.click(c.circle("cities", k));
        await c.settle(1100);
      }
      const empty = c.data("cities", 60, -15);
      await c.glide(empty, 900);
      await c.click(empty);
      await c.settle(1300);
      await c.glide(c.circle("cities", 1), 800);
      await c.click(c.circle("cities", 1));
      await c.settle(1100);
      await c.keycap("Esc");
      await c.page.keyboard.press("Escape");
      await c.settle(1300);
      await c.keycap(null);
      await sleep(600);
    },
  },
  "readme": {
    notebook: "../readme-demo/notebook.jl", nn: 12, code: true,
    async run(c) {
      // The README loop: hover for a tooltip, click three cities, box Europe, undo the box.
      await c.glide(c.circle("cities", 0), 800);
      await sleep(1000);
      for (const k of [9, 23, 0]) {
        await c.glide(c.circle("cities", k), 650);
        await sleep(150);
        await c.click(c.circle("cities", k));
        await c.settle(500);
      }
      const from = c.data("cities", -16, 62);
      const to = c.data("cities", 46, 35);
      await c.glide(from, 700);
      await c.page.mouse.down();
      await c.glide(to, 1300, 36);
      await c.page.mouse.up();
      await c.settle(1100);
      await c.keycap("Ctrl Z");
      await c.page.keyboard.press("Control+z");
      await c.settle(1500);
      await c.keycap(null);
    },
  },
  "grid-many": {
    notebook: "grid_many_notebook.jl", nn: 5,
    async run(c) {
      // Click three cells, take one out, then box a block.
      for (const [i, j] of [[1, 1], [2, 1], [7, 4]]) {
        await c.glide(c.gridCell("region", i, j), 700);
        await c.click(c.gridCell("region", i, j));
        await c.settle(900);
      }
      await c.glide(c.gridCell("region", 2, 1), 700);
      await c.click(c.gridCell("region", 2, 1));
      await c.settle(1200);
      await c.glide(c.gridCell("region", 4, 2), 900);
      await c.page.mouse.down();
      await c.glide(c.gridCell("region", 6, 4), 1500, 40);
      await c.page.mouse.up();
      await c.settle(1800);
    },
  },
  "grid-regions": {
    notebook: "grid_regions_notebook.jl", nn: 6,
    async run(c) {
      // Hover an object, click two, click the background, then take the first one out.
      await c.glide(c.gridCell("objects", 4, 4), 900);
      await sleep(700);
      await c.click(c.gridCell("objects", 4, 4));
      await c.settle(1000);
      await c.glide(c.gridCell("objects", 16, 12), 900);
      await sleep(500);
      await c.click(c.gridCell("objects", 16, 12));
      await c.settle(1000);
      await c.glide(c.gridCell("objects", 12, 8), 800);
      await c.click(c.gridCell("objects", 12, 8));
      await c.settle(1000);
      await c.glide(c.gridCell("objects", 5, 3), 900);
      await c.click(c.gridCell("objects", 5, 3));
      await c.settle(1800);
    },
  },
  "threshold": {
    notebook: "threshold_notebook.jl", nn: 13,
    async run(c) {
      // Drag the cutoff down until the background leaks in, up until cells drop out, then
      // settle between the two.
      const L = c.mf.layers.find((l) => l.id === "cutoff");
      const t = c.mf.transforms[String(L.axis)];
      const [vx, vy, vw, vh] = t.viewport;
      const at = (v) => c.px(vx + ((v - t.xlims[0]) / (t.xlims[1] - t.xlims[0])) * vw, vy + vh * 0.45);
      let from = 0.4;
      for (const [to, ms] of [[0.27, 1600], [0.85, 2600], [0.5, 1800]]) {
        await c.glide(at(from), 700);
        await c.page.mouse.down();
        await c.glide(at(to), ms, 50);
        await c.page.mouse.up();
        await c.settle(1300);
        from = to;
      }
    },
  },
  "segmentation": {
    notebook: "segmentation_notebook.jl", nn: 14,
    async run(c) {
      // Leave out the three objects that are cells stuck together, with one wrong click undone
      // on the way. `spots` holds one pixel of each object (cell 5).
      const at = (k) => c.gridCell("objects", ...c.mf.spots[k - 1]);
      await c.glide(at(4), 900);
      await sleep(800);
      for (const k of [4, 5, 9]) {
        if (k !== 4) await c.glide(at(k), 900);
        await c.click(at(k));
        await c.settle(1100);
      }
      await c.keycap("Ctrl Z");
      await c.page.keyboard.press("Control+z");
      await c.settle(1300);
      await c.keycap(null);
      await c.glide(at(6), 900);
      await c.click(at(6));
      await c.settle(1800);
    },
  },
  "linked": {
    notebook: "linked_notebook.jl", nn: 15,
    async run(c) {
      // Hover a car (its partner lights up on the right), box the heavy cars, add Japan's from
      // the legend, then undo that.
      await c.glide(c.circle("scatter", 4), 900);
      await sleep(1200);
      const from = c.data("scatter", 3580, 17.5);
      const to = c.data("scatter", 4420, 9.2);
      await c.glide(from, 900);
      await c.page.mouse.down();
      await c.glide(to, 1700, 40);
      await c.page.mouse.up();
      await c.settle(1600);
      // The legend's entries, as rects (x, y, w, h); Japan is the lowest.
      const g = c.mf.layers.find((l) => l.id === "legend").geometry;
      const rects = [0, 1, 2].map((k) => g.slice(4 * k, 4 * k + 4)).sort((p, q) => p[1] - q[1]);
      const [x, y, w, h] = rects[2];
      const japan = c.px(x + w / 2, y + h / 2);
      await c.glide(japan, 1000);
      await sleep(500);
      // Ctrl-click adds the entry's cars; a plain click would replace the box's.
      await c.keycap("Ctrl click");
      await c.page.keyboard.down("Control");
      await c.click(japan);
      await c.page.keyboard.up("Control");
      await c.settle(1600);
      await c.keycap(null);
      await c.keycap("Ctrl Z");
      await c.page.keyboard.press("Control+z");
      await c.settle(1500);
      await c.keycap(null);
      await sleep(800);
    },
  },
  "classes": {
    notebook: "classes_notebook.jl", nn: 9,
    async run(c) {
      // Label three points good, switch the menu to bad and box the upper group, label a
      // stray point unsure, then click a good point again to take its label off.
      for (const k of [0, 2, 5]) {
        await c.glide(c.circle("pts", k), 700);
        await c.click(c.circle("pts", k));
        await c.settle(800);
      }
      await c.choose("class", 1);
      const from = c.data("pts", 4.8, 7.8);
      const to = c.data("pts", 6.9, 5.1);
      await c.glide(from, 900);
      await c.page.mouse.down();
      await c.glide(to, 1500, 40);
      await c.page.mouse.up();
      await c.settle(1400);
      await c.choose("class", 2);
      await c.glide(c.circle("pts", 16), 900);
      await c.click(c.circle("pts", 16));
      await c.settle(1200);
      await c.glide(c.circle("pts", 2), 900);
      await c.click(c.circle("pts", 2));
      await c.settle(1800);
    },
  },
  // The two short loops on Pan and orbit show only the figure. The pointer rests on the `grab`
  // point (a fraction of the figure) and each clip ends there on the view it started from, with
  // the corner buttons as they were, so the last frame matches the first and the clip loops
  // cleanly.
  "view-pan": {
    notebook: "view_pan_notebook.jl", nn: 10, figure: true, grab: [0.45, 0.5],
    async run(c) {
      // Pan the points to the right, then press reset. A pan dragged back by hand stops a
      // rounding error away from where it began, so the reset button would stay up and the
      // loop would jump when it starts over.
      const a = { ...c.rest };
      await c.page.mouse.down();
      await c.glide({ x: a.x + 110, y: a.y - 25 }, 900, 30);
      await c.page.mouse.up();
      await sleep(500);
      const r = await c.page.locator(".masque-vb-reset").boundingBox();
      if (!r) throw new Error("no reset button after the pan");
      const reset = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      await c.glide(reset, 800, 30);
      await sleep(250);
      await c.click(reset);
      await sleep(700);
      await c.glide(a, 800, 30);
    },
  },
  "view-orbit": {
    notebook: "view_orbit_notebook.jl", nn: 11, figure: true, grab: [0.5, 0.55],
    async run(c) {
      // Turn the camera one way and back.
      const a = { ...c.rest };
      await c.page.mouse.down();
      await c.glide({ x: a.x + 120, y: a.y + 30 }, 1000, 30);
      await c.glide(a, 1000, 30);
      await c.page.mouse.up();
    },
  },
  "view-buttons": {
    notebook: "view_buttons_notebook.jl", nn: 22, figure: true, grab: [0.45, 0.6],
    async run(c) {
      // Zoom in twice with +, pan with the round handle, then press reset, which puts the view
      // back where the loop began.
      const at = async (sel) => {
        const r = await c.page.locator(sel).boundingBox();
        if (!r) throw new Error(`no ${sel}`);
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      };
      const zin = await at(".masque-vb-in");
      await c.glide(zin, 900, 30);
      await sleep(500);
      for (let i = 0; i < 2; i++) {
        await c.click(zin);
        await sleep(700);
      }
      const grip = await at(".masque-vb-pan");
      await c.glide(grip, 700, 24);
      await sleep(400);
      await c.page.mouse.down();
      await c.glide({ x: grip.x - 60, y: grip.y + 30 }, 1000, 32);
      await c.page.mouse.up();
      await sleep(600);
      const reset = await at(".masque-vb-reset");
      await c.glide(reset, 800, 30);
      await sleep(300);
      await c.click(reset);
      await sleep(800);
      await c.glide({ ...c.rest }, 800, 30);
    },
  },
  "choices": {
    notebook: "choices_notebook.jl", nn: 23,
    async run(c) {
      // Pick sqrt, then log, in the radio group; tick c and untick a in the checkbox list.
      const opt = async (id, k) => {
        const b = await c.page.locator(`[data-masque-control="${id}"] .masque-opt`).nth(k).boundingBox();
        if (!b) throw new Error(`no option ${k} of ${id}`);
        return { x: b.x + Math.min(b.width, b.height) / 2, y: b.y + b.height / 2 };
      };
      for (const [id, k] of [["scale", 1], ["scale", 2], ["series", 2], ["series", 0]]) {
        const at = await opt(id, k);
        await c.glide(at, 800);
        await c.click(at);
        await c.settle(1100);
      }
    },
  },
  "keyboard": {
    notebook: "keyboard_notebook.jl", nn: 21, noCursor: true,
    async run(c) {
      // Tab onto the plot, step along the cities with the arrow keys, pick one with Enter, pick
      // another, then clear the pick with Escape. No pointer: the keys alone.
      const key = async (cap, k, ms = 700) => {
        await c.keycap(cap);
        await c.page.keyboard.press(k);
        await sleep(ms);
      };
      await c.page.evaluate(() => document.activeElement?.blur());
      await key("Tab", "Tab", 1100);
      await key("→", "ArrowRight");
      await key("→", "ArrowRight");
      await key("→", "ArrowRight", 500);
      await c.keycap("Enter");
      await c.page.keyboard.press("Enter");
      await c.settle(1200);
      await key("→", "ArrowRight");
      await key("→", "ArrowRight", 500);
      await c.keycap("Enter");
      await c.page.keyboard.press("Enter");
      await c.settle(1200);
      await c.keycap("Esc");
      await c.page.keyboard.press("Escape");
      await c.settle(1300);
      await c.keycap(null);
      await c.page.evaluate(() => document.activeElement?.blur());
      await sleep(600);
    },
  },
  "grid-brush": {
    notebook: "grid_brush_notebook.jl", nn: 7,
    async run(c) {
      // Move the box to the middle of the grid, then pull its corner out.
      let r = await c.roiRect();
      const mid = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
      await c.glide(mid, 900);
      await c.page.mouse.down();
      await c.glide({ x: mid.x + r.w * 1.1, y: mid.y - r.h * 1.2 }, 1800, 45);
      await c.page.mouse.up();
      await c.settle(1400);
      r = await c.roiRect();
      await c.glide({ x: r.x + r.w, y: r.y }, 900);
      await c.page.mouse.down();
      await c.glide({ x: r.x + r.w * 1.7, y: r.y - r.h * 0.9 }, 1600, 40);
      await c.page.mouse.up();
      await c.settle(1800);
    },
  },
  // Read coordinates: hover a colorbar and click two values.
  "colorbar": {
    notebook: "colorbar_notebook.jl", nn: 19,
    async run(c) {
      const t = c.mf.transforms[String(c.mf.layers.find((l) => l.id === "colorbar").axis)];
      const [vx, vy, vw, vh] = t.viewport;
      // Whole CSS pixels: a click reports whole pixels while a hover reports fractions
      // (#448), so a fractional target would show a tooltip a hair off the value.
      const at = (v) => {
        const q = c.px(vx + vw / 2, vy + (1 - (v - t.ylims[0]) / (t.ylims[1] - t.ylims[0])) * vh);
        return { x: Math.round(q.x), y: Math.round(q.y) };
      };
      await c.glide(at(6), 900);
      await c.glide(at(12), 1400);
      await c.click(at(12));
      await c.settle(1000);
      await c.glide(at(7), 1200);
      await c.click(at(7));
      await c.settle(1600);
    },
  },
  // Read coordinates: drag a cutoff down, then up.
  "readout-threshold": {
    notebook: "readout_threshold_notebook.jl", nn: 17,
    async run(c) {
      const t = c.mf.transforms[String(c.mf.layers.find((l) => l.id === "cutoff").axis)];
      const x = t.xlims[0] + (t.xlims[1] - t.xlims[0]) * 0.15;
      let from = 0.5;
      for (const [to, ms] of [[0.25, 1500], [0.75, 2200]]) {
        await c.glide(c.data("cutoff", x, from), 800);
        await c.page.mouse.down();
        await c.glide(c.data("cutoff", x, to), ms, 45);
        await c.page.mouse.up();
        await c.settle(1300);
        from = to;
      }
    },
  },
  // Read coordinates: drag a cutoff on a colorbar down, then up (#499).
  "readout-colorbar-threshold": {
    notebook: "readout_colorbar_threshold_notebook.jl", nn: 20,
    async run(c) {
      let from = 0.5;
      for (const [to, ms] of [[-0.2, 1500], [0.8, 2200]]) {
        await c.glide(c.data("cut", 0.5, from), 800);
        await c.page.mouse.down();
        await c.glide(c.data("cut", 0.5, to), ms, 45);
        await c.page.mouse.up();
        await c.settle(1300);
        from = to;
      }
    },
  },
  // Read coordinates: narrow a band from both sides.
  "band": {
    notebook: "band_notebook.jl", nn: 18,
    async run(c) {
      const t = c.mf.transforms[String(c.mf.layers.find((l) => l.id === "low").axis)];
      const x = t.xlims[0] + (t.xlims[1] - t.xlims[0]) * 0.15;
      for (const [id, from, to] of [["low", 0.2, 0.35], ["high", 0.8, 0.65]]) {
        await c.glide(c.data(id, x, from), 900);
        await c.page.mouse.down();
        await c.glide(c.data(id, x, to), 1500, 40);
        await c.page.mouse.up();
        await c.settle(1400);
      }
    },
  },
};

const [base, notebook, framesDir, name] = process.argv.slice(2);
const spec = CLIPS[name];
if (!base || !notebook || !framesDir || !spec) {
  console.error(`usage: node docs_clip.mjs <pluto-url> <notebook-abs-path> <frames-dir> <${Object.keys(CLIPS).join("|")}>`);
  process.exit(2);
}
mkdirSync(framesDir, { recursive: true });
const cellId = (k) => `c1d500${String(spec.nn).padStart(2, "0")}-0001-4000-8000-00000000000${k}`;
const ID_FIGURE = cellId(2);
const ID_WIDGET = cellId(3);
const ID_READOUT = cellId(4);
const runNotebook = join(tmpdir(), `masque-clip-${name}-${Date.now()}-${process.pid}.jl`);
copyFileSync(notebook, runNotebook);

const browser = await chromium.launch({ headless: true });
let failed = null;
let stopCapture = () => {};
try {
  const context = await browser.newContext({
    locale: "en-US", timezoneId: "UTC",
    viewport: { width: 900, height: 1100 }, deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error("PAGEERROR:", e.message));
  page.on("console", (m) => { if (m.type() === "error") console.error("CONSOLE:", m.text()); });
  await page.goto(`${base.replace(/\/$/, "")}/open?path=${encodeURIComponent(runNotebook)}`, { waitUntil: "domcontentloaded", timeout: 60000 });

  const deadline = Date.now() + 20 * 60 * 1000;
  for (let tick = 0; ; tick++) {
    const st = await page.evaluate(() => {
      const runBtn = [...document.querySelectorAll("button, a")].find((b) => /run notebook code/i.test(b.innerText || b.title || ""));
      if (runBtn && !window.__clicked) { runBtn.click(); window.__clicked = true; }
      const host = document.querySelector(".ip-host");
      let sr = null; host?.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      return {
        busy: document.querySelectorAll("pluto-cell.running, pluto-cell.queued").length,
        err: [...document.querySelectorAll("pluto-cell.errored")].map((c) => c.innerText).join("\n").slice(0, 800),
        mounted: !!sr?.querySelector(".surface"),
        manifest: !!document.getElementById("clip_manifest"),
      };
    });
    if (st.err) throw new Error(`notebook errored: ${st.err}`);
    if (!st.busy && st.mounted && st.manifest) break;
    if (Date.now() > deadline) throw new Error("timed out waiting for the widget to mount");
    if (tick % 10 === 0) console.error(`  …waiting (${tick}s) busy=${st.busy}`);
    await sleep(1000);
  }
  console.error("phase: widget mounted");

  const hasReadout = await page.evaluate((id) => !!document.getElementById(id), ID_READOUT);
  const shown = hasReadout ? [ID_WIDGET, ID_READOUT] : [ID_WIDGET];
  await page.addStyleTag({ content: `
    header, footer, pluto-helpbox, nav { display: none !important; }
    ${shown.map((id) => `pluto-cell:not(#${id})`).join("")} { display: none !important; }
    ${spec.code ? `pluto-cell:not(#${ID_WIDGET}) > pluto-input` : "pluto-cell > pluto-input"}, pluto-shoulder, .add_cell_commands, .foldcode, .runcell, .cell_folder,
    .add_cell, .addcell, .runtime, pluto-input-container > button, pluto-runarea { display: none !important; }
    html, body, main, pluto-notebook, pluto-output, pluto-cell { background: white !important; }
    html, body { overflow: hidden !important; }
    pluto-cell { margin: 0 0 8px 0 !important; }
    pluto-output pre { font-size: 15px !important; }
    ::-webkit-scrollbar { display: none !important; }
  ` });
  // A clip shows the widget's cell and the readout's; a `figure` clip shows only the figure.
  // Measured again after the warm-up's reset, which redraws every cell.
  const measure = async () => {
    await page.evaluate((id) => document.getElementById(id)?.scrollIntoView({ block: "start" }), ID_WIDGET);
    await sleep(600);
    const clip = await page.evaluate(([ids, figure]) => {
      const rs = figure
        ? [document.getElementById(ids[0]).querySelector(".ip-host img, .ip-host canvas").getBoundingClientRect()]
        : ids.map((id) => document.getElementById(id).getBoundingClientRect());
      const m = figure ? 0 : 12;
      const left = Math.min(...rs.map((r) => r.left)) - m, top = Math.min(...rs.map((r) => r.top)) - m;
      const right = Math.max(...rs.map((r) => r.right)) + m, bottom = Math.max(...rs.map((r) => r.bottom)) + m;
      return { x: Math.max(0, Math.round(left)), y: Math.max(0, Math.round(top)), width: Math.round(right - left), height: Math.round(bottom - top) };
    }, [shown, !!spec.figure]);
    const mf = await page.evaluate(() => JSON.parse(document.getElementById("clip_manifest").textContent));
    const imgRect = await page.evaluate((id) => {
      const r = document.getElementById(id).querySelector(".ip-host img, .ip-host canvas").getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width };
    }, ID_WIDGET);
    const ctrlBoxes = await page.evaluate((id) => {
      const host = document.getElementById(id).querySelector(".ip-host");
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const out = {};
      sr.querySelectorAll("[data-masque-control]").forEach((el) => {
        const r = el.getBoundingClientRect();
        out[el.dataset.masqueControl] = { x: r.x, y: r.y, w: r.width, h: r.height };
      });
      return out;
    }, ID_WIDGET);
    return { clip, mf, imgRect, ctrlBoxes };
  };
  const { clip, mf, imgRect, ctrlBoxes } = await measure();
  console.error(`clip: ${JSON.stringify(clip)}`);
  const k = imgRect.w / mf.width;
  const layerOf = (id) => {
    const L = mf.layers.find((l) => l.id === id);
    if (!L) throw new Error(`no layer ${id} in ${mf.layers.map((l) => l.id)}`);
    return L;
  };
  // Every target below is in image px (the manifest's units), then CSS.
  const px = (x, y) => ({ x: imgRect.x + x * k, y: imgRect.y + y * k });
  const c = {
    page, mf, px,
    circle(id, i) {
      const l = layerOf(id), g = l.geometry, q = l.q ?? 1; // circles ship in quarter px (#588)
      return px(g[3 * i] / q, g[3 * i + 1] / q);
    },
    // A data coordinate on the axis of layer `id` (linear axes).
    data(id, x, y) {
      const t = mf.transforms[String(layerOf(id).axis)];
      const [vx, vy, vw, vh] = t.viewport;
      const fx = (x - t.xlims[0]) / (t.xlims[1] - t.xlims[0]);
      const fy = (y - t.ylims[0]) / (t.ylims[1] - t.ylims[0]);
      return px(vx + fx * vw, vy + (1 - fy) * vh);
    },
    // The centre of grid cell (i, j), 1-based as in Julia.
    gridCell(id, i, j) {
      const g = layerOf(id).geometry;
      return px((g.xedges[i - 1] + g.xedges[i]) / 2, (g.yedges[j - 1] + g.yedges[j]) / 2);
    },
    control(id) {
      const b = ctrlBoxes[id];
      if (!b) throw new Error(`no control ${id}`);
      return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    },
    // Where a slider's knob sits at index i (frontend/src/controls.ts, `indexAt`).
    slider(id, i) {
      const b = ctrlBoxes[id];
      const n = layerOf(id).geometry.n;
      const knob = Math.min(b.w, b.h);
      return { x: b.x + knob / 2 + (i / Math.max(1, n - 1)) * (b.w - knob), y: b.y + b.h / 2 };
    },
    // Move to a menu, open it, and choose option k (0-based) from its list.
    async choose(id, k) {
      await c.glide(c.control(id), 900);
      await sleep(300);
      await page.mouse.down();
      await page.mouse.up();
      await sleep(500);
      const opt = page.locator(`[data-masque-control="${id}"] [role=option]`).nth(k);
      const b = await opt.boundingBox();
      await c.glide({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, 600);
      await sleep(300);
      await page.mouse.down();
      await page.mouse.up();
      await sleep(1200);
    },
    roiRect: () => page.evaluate((id) => {
      const host = document.getElementById(id).querySelector(".ip-host");
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const rects = [...sr.querySelectorAll("svg.masque-plain rect")].map((e) => e.getBoundingClientRect()).filter((q) => q.width > 20 && q.height > 20);
      rects.sort((p, q) => q.width * q.height - p.width * p.height);
      const q = rects[0];
      return { x: q.x, y: q.y, w: q.width, h: q.height };
    }, ID_WIDGET),
  };

  // A keystroke badge in the clip's corner: a key press shows nothing on screen by itself.
  c.keycap = (label) => page.evaluate(([label, x, y]) => {
    document.getElementById("__keycap")?.remove();
    if (!label) return;
    const el = document.createElement("div");
    el.id = "__keycap";
    el.textContent = label;
    el.style.cssText = `position:fixed;left:${x}px;top:${y}px;z-index:2147483647;padding:3px 9px;` +
      "font:600 13px system-ui,sans-serif;color:#333;background:#f4f4f4;border:1px solid #bbb;" +
      "border-bottom-width:3px;border-radius:6px;";
    document.body.appendChild(el);
  }, [label, clip.x + clip.width - 86, clip.y + 18]);

  // What Julia changes: the figure's frame and the readout's text.
  const signature = () => page.evaluate((ids) => ids.map((id) => {
    const el = document.getElementById(id);
    const img = el?.querySelector("img");
    return (img?.src?.length ?? 0) + ":" + (img?.src?.slice(-64) ?? "") + "|" + (el?.querySelector("pluto-output")?.innerText ?? "");
  }).join("#"), shown);

  const rest = spec.grab
    ? px(mf.width * spec.grab[0], mf.height * spec.grab[1])
    : { x: clip.x + clip.width - 30, y: clip.y + clip.height - 20 };
  c.rest = rest;
  let cur = { ...rest };

  c.glide = async (to, ms, steps = 24) => {
    const from = { ...cur };
    for (let s = 1; s <= steps; s++) {
      cur = { x: from.x + (to.x - from.x) * s / steps, y: from.y + (to.y - from.y) * s / steps };
      await page.mouse.move(cur.x, cur.y);
      await sleep(ms / steps);
    }
  };
  const startSig = await signature();
  let lastSig = startSig;
  let warming = false;
  c.click = async (at) => {
    cur = { ...at };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await sleep(90);
    await page.mouse.up();
  };
  // Hold until Julia has answered the last move (a new frame or readout), plus `hold` to read it.
  // In the warm-up a first answer can take many seconds (that is the compile), and a move that
  // redraws nothing only costs the warm-up its coverage, so it waits longer and doesn't throw.
  c.settle = async (hold) => {
    const t = Date.now();
    const until = t + (warming ? 120000 : 30000);
    let sig = await signature();
    while (sig === lastSig && Date.now() < until) { await sleep(100); sig = await signature(); }
    if (sig === lastSig && !warming) throw new Error("nothing redrew after the last move");
    console.error(`${warming ? "warm-up" : "clip"}: answered in ${Date.now() - t} ms`);
    await sleep(300);
    lastSig = await signature();
    await sleep(warming ? Math.min(hold, 300) : hold);
  };

  // The warm-up: the clip's moves once, unrecorded, then the figure cell again.
  await page.mouse.move(cur.x, cur.y);
  warming = true;
  const stamp0 = await gestureStamp(page);
  const w0 = Date.now();
  const firstWarm = spec.grab ? firstFrameMs(page, stamp0) : null;
  await spec.run(c);
  if (spec.grab) {
    console.error(`warm-up: first frame after ${await firstWarm} ms`);
    const s = await waitReleaseFrame(page, stamp0);
    console.error(`warm-up: release frame after ${Date.now() - w0} ms (${s.n} frames)`);
  } else {
    await c.glide(rest, 300);
  }
  await c.keycap(null);
  warming = false;
  await resetFigure(page, ID_FIGURE);
  const again = await measure();
  if (JSON.stringify(again.clip) !== JSON.stringify(clip) || JSON.stringify(again.imgRect) !== JSON.stringify(imgRect)) {
    throw new Error(`the reset moved the figure: ${JSON.stringify(again.clip)} vs ${JSON.stringify(clip)}`);
  }
  Object.assign(ctrlBoxes, again.ctrlBoxes);
  lastSig = await signature();
  if (lastSig !== startSig) throw new Error("the reset did not bring back the notebook's first state");
  console.error(`phase: warmed up in ${((Date.now() - w0) / 1000).toFixed(1)}s`);

  // The pointer is over the figure before the first frame, so the clip opens with the corner
  // buttons already shown, as its last frame has them, not fading in.
  await page.mouse.move(cur.x, cur.y);
  if (spec.grab) await sleep(600);
  const frames = [];
  const t0 = Date.now();
  let done = false;
  stopCapture = () => { done = true; };
  const capture = (async () => {
    for (let i = 0; !done; i++) {
      const started = Date.now();
      const file = `frame_${String(i).padStart(4, "0")}.png`;
      const cx = cur.x, cy = cur.y;
      await page.screenshot({ path: join(framesDir, file), clip });
      frames.push({ file, t: started - t0, cx, cy });
      const gap = 40 - (Date.now() - started);
      if (gap > 0) await sleep(gap);
    }
  })().catch((e) => { if (!done) throw e; });

  if (spec.grab) {
    await sleep(500);
    const first = firstFrameMs(page, await gestureStamp(page));
    await spec.run(c);
    console.error(`clip: first frame after ${await first} ms`);
    await sleep(500);
  } else {
    await sleep(900);
    await spec.run(c);
    // End off the figure, so the last frames show no hover.
    await c.glide(rest, 700);
    await sleep(1200);
  }

  done = true;
  await capture;
  if (!spec.noCursor) for (const f of frames) paintCursor(join(framesDir, f.file), f.cx, f.cy, clip);
  writeFileSync(join(framesDir, "timestamps.json"), JSON.stringify(frames));
  console.error(`captured ${frames.length} frames over ${(frames.at(-1).t / 1000).toFixed(1)}s`);
} catch (e) {
  failed = e;
  stopCapture();
  await sleep(300);
} finally {
  await browser.close();
  // Each open notebook keeps a Julia process; free it for the next clip.
  await shutdownOpenSession(base, runNotebook).catch((e) => console.error(`shutdown: ${e.message}`));
}
if (failed) { console.error("CLIP FAIL:", failed.message); process.exit(1); }
