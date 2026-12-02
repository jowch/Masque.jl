// Overlay visual-fidelity driver, run locally and by CI's kind-sweep job. Required by
// docs/dev/live-interaction-checklist.md together with kind_sweep.mjs.
// Runs on the kind-sweep notebooks. Asserts wash/ring/hover (dodge fill + flat chrome edge
// stroke)/overlay-pin, remount fade / no pulse, the split recipe on a dark figure too (not fixed
// steel-teal, not #ff3b30), a Cairo-only flush-radius pixel check, and Pluto/OS
// prefers-color-scheme (official Pluto has no notebook toggle).
//
//   node polish_verify.mjs <base-url> <notebook-abs-path> <cairo|webgl> [artifact-dir]
import { chromium } from "playwright";
import { PNG } from "pngjs";
import { timedChecks } from "./check_timer.mjs";
import { shutdownOpenSession } from "./fresh_session.mjs";
import { surfacePoint } from "./kind_sweep_point.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  assertNoAlertRed, assertNoTeal, assertWash, assertRing, assertHoverRecipe, assertCircleR,
  assertRemountStable, assertLeaveFade, assertTooltipColorScheme, assertCaretAtAnchor, HALO_CAPTURE,
} from "./visual_assert.mjs";
import { installRecorder, logCursor, logSince, pollLog } from "./transient_log.mjs";

const [base, notebook, backend, artifactDirArg] = process.argv.slice(2);
if (!base || !notebook || !backend) {
  console.error("usage: node polish_verify.mjs <base-url> <notebook> <cairo|webgl> [artifact-dir]");
  process.exit(2);
}
const artifactDir = artifactDirArg || process.env.E2E_ARTIFACT_DIR || null;
if (artifactDir) mkdirSync(artifactDir, { recursive: true });
const consoleLog = [];

const SHIM_LEAK = /\b(?:Bonito|comm)\.\w+ is not a function/;
const ALLOWED = [/Bonito\.decode_binary is not a function/, /Bonito\.fetch_binary is not a function/];

const browser = await chromium.launch({
  headless: true,
  // See kind_sweep.mjs's identical comment: this notebook mounts 20 WGL canvases (one per
  // widget) and Chromium's default active-context cap is 16 — past it, the OLDEST context is
  // silently evicted, regardless of which widgets this driver itself inspects.
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--max-active-webgl-contexts=64"],
});
const passed = timedChecks("polish_verify");
const unexpected = [];
let failed = null;
let context, page;
try {
  context = await browser.newContext({
    locale: "en-US", timezoneId: "UTC",
    viewport: { width: 1000, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: "light",
    reducedMotion: "no-preference",
  });
  page = await context.newPage();
  // The fade's picks in a widget's shadow root (#394), every axis together; see fade.ts.
  await page.addInitScript(() => {
    window.fadeOf = (sr) => {
      const out = { picked: [], kept: [], lone: [], outlines: [] };
      for (const w of sr?.querySelectorAll(".masque-fade") ?? []) {
        for (const k of Object.keys(out)) out[k].push(...(w.masqueFade?.[k] ?? []));
      }
      return out;
    };
  });
  page.on("pageerror", (e) => {
    const shim = SHIM_LEAK.test(e.message);
    const benign = shim && ALLOWED.some((re) => re.test(e.message));
    if (!benign) unexpected.push(e.message);
    console.error(benign ? "PAGEERROR (known-benign):" : "PAGEERROR:", e.message);
  });
  // See kind_sweep.mjs: on :webgl, WGLMakie/Bonito canvas-context churn can outlast Pluto's
  // own cell-busy signal and wipe a host's overlay group mid-check. Require a quiet window.
  let lastWglChurnAt = 0;
  const WGL_CHURN_RE = /removing WGL context/;
  const WGL_QUIET_MS = 3000;
  page.on("console", (m) => {
    const text = m.text();
    consoleLog.push(`[${m.type()}] ${text}`);
    if (WGL_CHURN_RE.test(text)) lastWglChurnAt = Date.now();
  });

  await shutdownOpenSession(base, notebook);
  await page.goto(`${base}/open?path=${encodeURIComponent(notebook)}`, { waitUntil: "domcontentloaded", timeout: 60000 });
  const deadline = Date.now() + 900000;
  let ready = false, tick = 0;
  while (Date.now() < deadline) {
    const st = await page.evaluate(() => {
      // See kind_sweep.mjs: click the safe-preview banner exactly once — a repeated click on
      // an already-running notebook re-triggers Pluto's reactive run and can interrupt the
      // in-flight cell (InterruptException) under slow/contended first-open precompilation.
      const runBtn = [...document.querySelectorAll("button, a")].find((b) => /run notebook code/i.test(b.innerText || b.title || ""));
      if (runBtn && !window.__masqueClickedRun) { runBtn.click(); window.__masqueClickedRun = true; }
      const hosts = [...document.querySelectorAll(".ip-host")];
      let surfaces = 0;
      for (const h of hosts) {
        let sr = null; h.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
        if (sr && sr.querySelector(".surface")) surfaces++;
      }
      return {
        busy: document.querySelectorAll("pluto-cell.running, pluto-cell.queued").length,
        errored: document.querySelectorAll("pluto-cell.errored").length,
        hosts: hosts.length, surfaces,
        scatter: !!document.querySelector("#coords_scatter"),
        lines: !!document.querySelector("#coords_lines"),
        dark: !!document.querySelector("#coords_scatter_dark"),
        styled: !!document.querySelector("#coords_scatter_styled") && !!document.querySelector("#coords_fade_pan"),
        errText: [...document.querySelectorAll("pluto-cell.errored")].map((c) => c.innerText).slice(0, 1).join(""),
      };
    });
    if (st.errored) throw new Error(`${backend} errored: ${st.errText.slice(0, 400)}`);
    const wglQuiet = !lastWglChurnAt || (Date.now() - lastWglChurnAt) > WGL_QUIET_MS;
    if (!st.busy && st.surfaces >= 3 && st.scatter && st.lines && st.dark && st.styled && wglQuiet) { ready = true; break; }
    if (tick % 20 === 0) console.error(`  …${backend} [${tick}s] busy=${st.busy} hosts=${st.hosts} surfaces=${st.surfaces} wglQuiet=${wglQuiet}`);
    tick++;
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!ready) throw new Error(`${backend} timed out`);
  passed.mark("notebook ran");

  const inspect = (key) => page.evaluate(([k, haloCapture]) => {
    const haloOf = new Function("g", haloCapture);
    const span = document.querySelector(`#coords_${k}`);
    const hosts = [...document.querySelectorAll(".ip-host")];
    const host = hosts.filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
    let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
    const baseEl = host.querySelector("img, canvas");
    // THREE sibling overlay svgs, same box/viewBox: svg.masque-fill (mix-blend-mode:
    // color-dodge — the brightening half) and svg.masque-edge (no blend — the flat chrome
    // stroke) together draw a closed mark's hover/selected highlight as two identical-geometry
    // shapes, one per svg; svg.masque-plain (no blend) holds ROI/threshold, the selected-open
    // ring, and any explicit-`hoverstyle` highlight. Firefox only honours `mix-blend-mode` on a
    // top-level svg, not nested SVG content, which is why each is its own sibling svg rather
    // than a per-element wrapper.
    const svgFill = sr.querySelector("svg.masque-fill");
    const svgEdge = sr.querySelector("svg.masque-edge");
    const svgPlain = sr.querySelector("svg.masque-plain");
    const bb = baseEl.getBoundingClientRect();
    const hb = host.getBoundingClientRect();
    const sbFill = svgFill.getBoundingClientRect(), sbEdge = svgEdge.getBoundingClientRect(), sbPlain = svgPlain.getBoundingClientRect();
    const kidsOf = (svg, layerName) => [...(svg?.querySelectorAll("g.masque-photo > g.sel") ?? [])].flatMap((g) => [...g.children]).map((top) => {
      // A halo is read as its ink core: a point's or a line's as the "ring" open geometry
      // draws, an area's as the closed edge shape, with the bands' strokes alongside.
      const halo = haloOf(top);
      const el = halo?.core ?? top;
      if (halo && (halo.align === "out" || halo.align === "line")) {
        const cs = getComputedStyle(el), tag = el.tagName.toLowerCase();
        const info = {
          className: el.getAttribute("class"), stroke: cs.stroke, fill: cs.fill, fillOpacity: cs.fillOpacity,
          width: String(parseFloat(cs.strokeWidth)), opacity: (cs.strokeOpacity === "1" ? null : cs.strokeOpacity),
          cx: el.getAttribute("cx"), cy: el.getAttribute("cy"), r: el.getAttribute("r"), d: el.getAttribute("d"),
        };
        return { layer: layerName, kind: "ring", halo: { ...halo, core: undefined },
          lines: tag === "line" ? [info] : [], circles: tag === "circle" ? [info] : [], paths: tag === "path" ? [info] : [] };
      }
      if (!halo && el.tagName.toLowerCase() === "g") {
        return {
          layer: layerName, kind: "ring",
          lines: [...el.querySelectorAll("line")].map((ln) => {
            const cs = getComputedStyle(ln);
            return {
              className: ln.getAttribute("class"), stroke: cs.stroke, fill: cs.fill, fillOpacity: cs.fillOpacity,
              width: String(parseFloat(cs.strokeWidth)), opacity: (cs.strokeOpacity === "1" ? null : cs.strokeOpacity),
            };
          }),
          circles: [...el.querySelectorAll("circle")].map((c) => {
            const cs = getComputedStyle(c);
            return {
              className: c.getAttribute("class"), stroke: cs.stroke, fill: cs.fill, fillOpacity: cs.fillOpacity,
              width: String(parseFloat(cs.strokeWidth)), opacity: (cs.strokeOpacity === "1" ? null : cs.strokeOpacity),
              cx: c.getAttribute("cx"), cy: c.getAttribute("cy"), r: c.getAttribute("r"),
            };
          }),
          paths: [...el.querySelectorAll("path")].map((p) => {
            const cs = getComputedStyle(p);
            return {
              className: p.getAttribute("class"), stroke: cs.stroke, fill: cs.fill, fillOpacity: cs.fillOpacity,
              width: String(parseFloat(cs.strokeWidth)), opacity: (cs.strokeOpacity === "1" ? null : cs.strokeOpacity),
              d: p.getAttribute("d"),
            };
          }),
        };
      }
      const cs = getComputedStyle(el);
      return {
        halo: halo && { ...halo, core: undefined },
        layer: layerName, kind: "closed", tag: el.tagName.toLowerCase(),
        className: el.getAttribute("class"), stroke: cs.stroke, fill: cs.fill, fillOpacity: cs.fillOpacity,
        width: String(parseFloat(cs.strokeWidth)), r: el.getAttribute("r"),
        cx: el.getAttribute("cx"), cy: el.getAttribute("cy"), points: el.getAttribute("points"),
        blend: layerName === "plain" ? null : getComputedStyle(svg).mixBlendMode,
      };
    });
    const kids = [...kidsOf(svgFill, "fill"), ...kidsOf(svgEdge, "edge"), ...kidsOf(svgPlain, "plain")];
    const count = (sel) => (svgFill.querySelector(sel)?.children.length ?? 0)
      + (svgEdge.querySelector(sel)?.children.length ?? 0)
      + (svgPlain.querySelector(sel)?.children.length ?? 0);
    return {
      baseTag: baseEl.tagName.toLowerCase(),
      host: { w: hb.width, h: hb.height },
      base: { w: bb.width, h: bb.height, x: bb.x, y: bb.y },
      svgFill: { w: sbFill.width, h: sbFill.height, x: sbFill.x, y: sbFill.y },
      svgEdge: { w: sbEdge.width, h: sbEdge.height, x: sbEdge.x, y: sbEdge.y },
      svgPlain: { w: sbPlain.width, h: sbPlain.height, x: sbPlain.x, y: sbPlain.y },
      kids,
      css: sr.querySelector("style")?.textContent || "",
      hi: count("g.hi"),
      // A pick on a closed kind is drawn by the fade (a canvas per axis), not in g.sel. It
      // counts as the two shapes (fill and edge) a pick drawn in g.sel has, so a count below
      // means the same for every kind; `picked`/`kept`/`lone` are the fade's own keys.
      sel: count("g.sel") + 2 * fadeOf(sr).picked.length,
      ...fadeOf(sr),
    };
  }, [key, HALO_CAPTURE]);

  const layersOf = (key) => page.evaluate((k) => JSON.parse(document.querySelector(`#coords_${k}`).innerText), key);

  const hoverAt = (key, x, y) => page.evaluate(([k, ix, iy, haloCapture]) => {
    const haloOf = new Function("g", haloCapture);
    const span = document.querySelector(`#coords_${k}`);
    const hosts = [...document.querySelectorAll(".ip-host")];
    const host = hosts.filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
    let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
    const b = host.querySelector("img, canvas").getBoundingClientRect();
    const outW = sr.querySelector("svg.masque-plain").viewBox.baseVal.width;
    const s = b.width / outW;
    sr.querySelector(".surface").dispatchEvent(new PointerEvent("pointermove", {
      bubbles: true, composed: true, cancelable: true,
      clientX: b.left + ix * s, clientY: b.top + iy * s,
      pointerId: 1, pointerType: "mouse", isPrimary: true,
    }));
    const t = sr.querySelector(".masque-tip");
    // Bare shape in g.hi — svg.masque-fill (fill half) + svg.masque-edge (edge half) for the
    // default split-blend recipe, svg.masque-plain for an explicit `hoverstyle` (no wrapper
    // either way).
    const svgFill = sr.querySelector("svg.masque-fill"), svgEdge = sr.querySelector("svg.masque-edge"), svgPlain = sr.querySelector("svg.masque-plain");
    const groupWithChild = (svg, sel) => {
      const groups = [...(svg?.querySelectorAll(sel) ?? [])];
      return groups.find((g) => g.firstElementChild) ?? groups[0] ?? null;
    };
    const childCount = (svg, sel) => [...(svg?.querySelectorAll(sel) ?? [])].reduce((n, g) => n + g.children.length, 0);
    const capture = (svg, layerName) => {
      const top = groupWithChild(svg, "g.hi")?.firstElementChild;
      if (!top) return null;
      // A halo is captured as its ink core, with the bands' strokes alongside; the fade class
      // sits on the halo group.
      const halo = haloOf(top);
      const el = halo?.core ?? top;
      const cs = getComputedStyle(el);
      return {
        halo: halo && { ...halo, core: undefined },
        layer: layerName, className: el.getAttribute("class"), tag: el.tagName.toLowerCase(),
        fill: cs.fill, stroke: cs.stroke, fillOpacity: cs.fillOpacity,
        width: String(parseFloat(cs.strokeWidth)), opacity: (cs.strokeOpacity === "1" ? null : cs.strokeOpacity),
        r: el.getAttribute("r"), enter: top.classList.contains("masque-enter"), points: el.getAttribute("points"),
        blend: layerName === "plain" ? null : getComputedStyle(svg).mixBlendMode,
      };
    };
    const cs = t ? getComputedStyle(t) : null;
    return {
      show: t?.classList.contains("show"), text: t?.innerText ?? "",
      bg: cs?.backgroundColor, color: cs?.color,
      radius: cs?.borderTopLeftRadius, caret: t ? getComputedStyle(t, "::before").display : null,
      hi: { fill: capture(svgFill, "fill"), edge: capture(svgEdge, "edge"), plain: capture(svgPlain, "plain") },
      sel: childCount(svgFill, "g.sel") + childCount(svgEdge, "g.sel") + childCount(svgPlain, "g.sel") + 2 * fadeOf(sr).picked.length,
      ...fadeOf(sr),
    };
  }, [key, x, y, HALO_CAPTURE]);

  const expectBase = backend === "webgl" ? "canvas" : "img";
  const pin = (m, key) => {
    if (m.baseTag !== expectBase) throw new Error(`${key}: expected ${expectBase}, got ${m.baseTag}`);
    for (const [name, svgBox] of [["masque-fill", m.svgFill], ["masque-edge", m.svgEdge], ["masque-plain", m.svgPlain]]) {
      const dx = Math.abs(svgBox.x - m.base.x), dy = Math.abs(svgBox.y - m.base.y);
      const dw = Math.abs(svgBox.w - m.base.w), dh = Math.abs(svgBox.h - m.base.h);
      if (dx > 1.5 || dy > 1.5 || dw > 2 || dh > 2) {
        throw new Error(`${key}: overlay/base offset svg.${name}=${JSON.stringify(svgBox)} base=${JSON.stringify(m.base)}`);
      }
    }
  };
  // A screenshot of a widget's figure, overlay included, as RGBA pixels. `perImg` is screenshot
  // px per image px; `mean(x, y, r)` averages the RGB inside radius r around image px (x, y).
  const screenOf = async (key) => {
    // WGLMakie repaints a canvas scrolled into view on a later frame, so a screenshot taken
    // straight after the scroll can catch it blank.
    await page.evaluate(async (k) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      host.scrollIntoView({ block: "center" });
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    }, key);
    if (backend === "webgl") await new Promise((r) => setTimeout(r, 250));
    const box = await page.evaluate((k) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      host.scrollIntoView({ block: "center" });
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const r = host.querySelector("img, canvas").getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height, s: r.width / sr.querySelector("svg.masque-plain").viewBox.baseVal.width };
    }, key);
    const png = PNG.sync.read(await page.screenshot({ clip: { x: box.left, y: box.top, width: box.width, height: box.height } }));
    // Decoded here, not in the page: sending millions of pixel values back from the page as an
    // array took ~15 s per screenshot (#492). pngjs reads the same pixels.
    const shot = { w: png.width, h: png.height, data: Array.from(png.data) };
    // Screenshot px -> image px: CSS px per screenshot px, then image px per CSS px.
    shot.perImg = shot.w / box.width * box.s;
    shot.mean = (x, y, r) => {
      const sum = [0, 0, 0];
      let n = 0;
      for (let j = Math.floor((y - r) * shot.perImg); j <= (y + r) * shot.perImg; j++) {
        for (let i = Math.floor((x - r) * shot.perImg); i <= (x + r) * shot.perImg; i++) {
          if (i < 0 || j < 0 || i >= shot.w || j >= shot.h || Math.hypot(i / shot.perImg - x, j / shot.perImg - y) > r) continue;
          const o = 4 * (j * shot.w + i);
          for (let c = 0; c < 3; c++) sum[c] += shot.data[o + c];
          n++;
        }
      }
      return sum.map((v) => v / Math.max(n, 1));
    };
    return shot;
  };

  const scatter = await inspect("scatter");
  pin(scatter, "scatter");
  passed.push(`base-${scatter.baseTag}`);
  passed.push("overlay-on-base");
  assertNoAlertRed(scatter.css, "overlay-css");
  assertNoAlertRed(scatter.kids, "scatter/sel");
  assertNoTeal(scatter.css, "overlay-css");
  assertNoTeal(scatter.kids, "scatter/sel");

  // The selected look on a closed mark (#394): the pick keeps its own pixels, the plot's other
  // marks fade toward the figure background, and a pick with no other pick near it is outlined.
  // Read off the screen: the pick's interior still reads its own colour, an unpicked marker's
  // interior has moved most of the way toward the background.
  const pts = (await layersOf("scatter")).find((l) => l.kind === "circles");
  const rGeom = pts.geometry[5]; // selectedIndex 1 → r at 3*1+2
  const assertFade = async (key, m, layer, dark) => {
    const want = `${layer.id}:1`;
    if (!m.picked.includes(want) || !m.lone.includes(want)) {
      throw new Error(`${key}/fade: want ${want} picked and outlined, got ${JSON.stringify({ picked: m.picked, lone: m.lone })}`);
    }
    if (m.kids.some((k) => k.kind === "closed")) throw new Error(`${key}/fade: the pick is also washed in g.sel`);
    const g = layer.geometry;
    const shot = await screenOf(key);
    const at = (k) => shot.mean(g[3 * k], g[3 * k + 1], 0.4 * g[3 * k + 2]);
    const raw = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(layer.colors ?? "");
    if (!raw) throw new Error(`${key}/fade: no single colour in the manifest (${JSON.stringify(layer.colors)})`);
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    // The fade goes toward the plot area: scatter_dark's axis is gray20 on a gray12 figure.
    const own = lum(raw.slice(1).map(Number)), bg = dark ? lum([51, 51, 51]) : 255;
    const picked = lum(at(1)), unpicked = lum(at(0));
    if (Math.abs(picked - own) > 20) throw new Error(`${key}/fade: the pick reads ${picked.toFixed(0)}, want its own colour ${own.toFixed(0)}`);
    if (Math.abs(unpicked - bg) > 0.5 * Math.abs(own - bg)) {
      throw new Error(`${key}/fade: an unpicked marker reads ${unpicked.toFixed(0)}, want it over halfway from its colour ${own.toFixed(0)} to the background ${bg.toFixed(0)}`);
    }
  };
  await assertFade("scatter", scatter, pts, false);
  passed.push("selected-fade");

  // Flush-radius pixel test (Cairo only — the base is an <img>; a WGL <canvas> readback isn't
  // reliable across GPU/driver combos, so this only proves the recipe where it can be proven).
  // Confirms the highlight `r` sits ON the marker's drawn edge, not offset from it: sample the
  // rendered marker (not the SVG overlay — the highlight is unhit/unhovered here) at r+3 (just
  // outside) and r-3 (just inside) along +x from its centre. r+3 must read as the figure
  // background (near-white — the scatter notebook uses the default white Figure background);
  // r-3 must read as the marker's own (non-background) colour.
  if (backend === "cairo") {
    const scx = pts.geometry[3], scy = pts.geometry[4]; // element 1 ("beta"), same point as hx/hy below
    const flush = await page.evaluate(([k, cx, cy, r]) => {
      const span = document.querySelector(`#coords_${k}`);
      const hosts = [...document.querySelectorAll(".ip-host")];
      const host = hosts.filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      const img = host.querySelector("img");
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const sample = (x, y) => {
        const d = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
        return { r: d[0], g: d[1], b: d[2] };
      };
      return { outside: sample(cx + r + 3, cy), inside: sample(cx + r - 3, cy) };
    }, ["scatter", scx, scy, Number(rGeom)]);
    const isBg = (p) => p.r > 240 && p.g > 240 && p.b > 240;
    if (!isBg(flush.outside)) {
      throw new Error(`scatter/flush-radius: pixel at r+3 not figure background ${JSON.stringify(flush.outside)}`);
    }
    if (isBg(flush.inside)) {
      throw new Error(`scatter/flush-radius: pixel at r-3 is background — marker not flush with r ${JSON.stringify(flush.inside)}`);
    }
    passed.push("flush-radius");
  } else {
    passed.push("flush-radius-skipped-webgl"); // canvas readback of a WGL <canvas> isn't reliable
  }

  const lines = await inspect("lines");
  pin(lines, "lines");
  const ring = lines.kids.find((k) => k.kind === "ring");
  assertRing(ring, "lines");
  passed.push("selected-ring");

  const dark = await inspect("scatter_dark");
  pin(dark, "scatter_dark");
  await assertFade("scatter_dark", dark, (await layersOf("scatter_dark")).find((l) => l.kind === "circles"), true);
  assertNoAlertRed(dark.kids, "scatter_dark");
  assertNoTeal(dark.kids, "scatter_dark");
  passed.push("dark-figure-fade");

  // Element 0 ("alpha"), NOT the baked-selected element 1 ("beta"): hovering an already-selected
  // mark is a no-op (no highlight — see CLAUDE.md/kind_sweep.mjs's dedicated
  // hover-on-selected-noop check), so the standard hover-recipe check here needs its own,
  // distinct target to have anything to assert.
  const hx = pts.geometry[0], hy = pts.geometry[1];
  // #99 round 2: installed before the tooltip-establishing hover below, which is the "enter"
  // the no-pulse window (further down) is actually about — see kind_sweep.mjs's identical
  // placement and transient_log.mjs for why.
  await installRecorder(page, "scatter");
  const noPulseCursor = await logCursor(page, "scatter");
  let tip = null;
  for (let a = 0; a < 8; a++) {
    tip = await hoverAt("scatter", hx, hy);
    if (tip.show && /alpha/i.test(tip.text) && (tip.hi.fill || tip.hi.edge)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!tip?.show || !/alpha/i.test(tip.text)) throw new Error(`tooltip ${JSON.stringify(tip)}`);
  assertHoverRecipe(tip.hi, "scatter", true, false); // scatter is a closed (circle) mark: fill + edge, light figure
  if (tip.sel < 1) throw new Error("g.sel gone during hover");
  passed.push("tooltip");
  passed.push("hover-distinct");

  // Caret apex vs. anchor: a real-layout check (calc()/border-box math no jsdom/happy-dom unit
  // test can do) that the "caret on the anchor" contract actually holds on screen, not just that
  // --masque-caret-x was assigned some value. hx/hy is element 0's circle centre, i.e. exactly its
  // anchor (anchorFor's circle case) — so the anchor's page-space x is the same b.left+hx*s the
  // hover itself was dispatched at.
  const caret = await page.evaluate(([ix]) => {
    const span = document.querySelector("#coords_scatter");
    const hosts = [...document.querySelectorAll(".ip-host")];
    const host = hosts.filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
    let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
    const b = host.querySelector("img, canvas").getBoundingClientRect();
    const outW = sr.querySelector("svg.masque-plain").viewBox.baseVal.width;
    const s = b.width / outW;
    const t = sr.querySelector(".masque-tip");
    const tipRect = t.getBoundingClientRect();
    const tipBorderLeft = parseFloat(getComputedStyle(t).borderLeftWidth);
    const before = getComputedStyle(t, "::before");
    const pseudoLeft = parseFloat(before.left);
    const pseudoBorderLeft = parseFloat(before.borderLeftWidth);
    const apexX = tipRect.left + tipBorderLeft + pseudoLeft + pseudoBorderLeft;
    return { apexX, anchorX: b.left + ix * s };
  }, [hx]);
  assertCaretAtAnchor(caret.apexX, caret.anchorX, "scatter/caret");
  passed.push("caret-at-anchor");

  // #99 round 2: the stability nudge itself -- see kind_sweep.mjs's identical block for why
  // this should add nothing further to the durable log (drawHi's same-key early-return) for
  // real geometry, and why a snapshot-based compare here was vacuous in the first place.
  await page.evaluate(([ix, iy]) => {
    const span = document.querySelector("#coords_scatter");
    const hosts = [...document.querySelectorAll(".ip-host")];
    const host = hosts.filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
    let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
    const b = host.querySelector("img, canvas").getBoundingClientRect();
    const outW = sr.querySelector("svg.masque-plain").viewBox.baseVal.width;
    const s = b.width / outW;
    const o = {
      bubbles: true, composed: true, cancelable: true, clientX: b.left + ix * s, clientY: b.top + iy * s,
      pointerId: 1, pointerType: "mouse", isPrimary: true,
    };
    const surface = sr.querySelector(".surface");
    surface.dispatchEvent(new PointerEvent("pointermove", o));
    surface.dispatchEvent(new PointerEvent("pointermove", { ...o, clientX: o.clientX + 1, clientY: o.clientY + 1 }));
  }, [hx, hy]);
  assertRemountStable(await logSince(page, "scatter", noPulseCursor), "scatter");
  passed.push("no-pulse");

  // #99 round 2: reads the durable log the same way kind_sweep.mjs's remount-fade check does;
  // `sel` is stable state (unaffected by the fade), so it stays a plain inline query.
  const fadeCursor = await logCursor(page, "scatter");
  await page.evaluate(() => {
    const span = document.querySelector("#coords_scatter");
    const hosts = [...document.querySelectorAll(".ip-host")];
    const host = hosts.filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
    let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
    sr.querySelector(".surface").dispatchEvent(new PointerEvent("pointerleave", { bubbles: true, pointerId: 1, pointerType: "mouse", isPrimary: true }));
  });
  const fadeEntries = await pollLog(page, "scatter", fadeCursor, (es) => (
    es.some((e) => e.group === "hi" && e.type === "remove") || es.some((e) => e.type === "hostRemount")
  ));
  assertLeaveFade(fadeEntries, "scatter");
  const selAfterLeave = await page.evaluate(() => {
    const span = document.querySelector("#coords_scatter");
    const hosts = [...document.querySelectorAll(".ip-host")];
    const host = hosts.filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
    let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
    return sr.querySelectorAll("svg g.masque-photo > g.sel > *").length + 2 * fadeOf(sr).picked.length;
  });
  if (selAfterLeave < 1) throw new Error(`g.sel dropped on unhover: sel=${selAfterLeave}`);
  passed.push("remount-fade");
  let afterLeave = await inspect("scatter");
  for (let a = 0; a < 8 && afterLeave.hi !== 0; a++) {
    await new Promise((r) => setTimeout(r, 25));
    afterLeave = await inspect("scatter");
  }
  if (afterLeave.hi !== 0) throw new Error(`g.hi lingered ${afterLeave.hi}`);
  if (afterLeave.sel < 1) throw new Error("g.sel dropped after fade");
  passed.push("selected-survives-unhover");

  const darkPts = (await layersOf("scatter_dark")).find((l) => l.kind === "circles");
  // Element 0, same reasoning as `hx`/`hy` above — element 1 is scatter_dark's baked-selected
  // index and hovering it is a no-op.
  const dhx = darkPts.geometry[0], dhy = darkPts.geometry[1];

  // Split recipe on the dark figure: what's left to check on scatter_dark's hover is that the
  // fill layer still dodges (colour-independent of figure background) and the edge layer picks
  // the dark-figure chrome stroke, unblended, same as its wash did above.
  const darkTip = await hoverAt("scatter_dark", dhx, dhy);
  assertHoverRecipe(darkTip.hi, "scatter_dark", true, true);
  passed.push("dark-figure-hover");

  // overlaystyle (#181): the figure sets color, hover_width 3 and selected_width 4. The baked
  // pick, alone on its plot, is outlined in that colour (#394), and a hover's edge takes it too;
  // the dodge fill half is unchanged.
  const STYLED = "rgb(0, 102, 204)";
  const styled = await inspect("scatter_styled");
  pin(styled, "scatter_styled");
  if (styled.lone.length !== 1 || styled.outlines[0]?.replace(/\s/g, "") !== STYLED.replace(/\s/g, "")) {
    throw new Error(`scatter_styled: the lone pick's outline ${JSON.stringify({ lone: styled.lone, outlines: styled.outlines })} (want ${STYLED})`);
  }
  const stPts = (await layersOf("scatter_styled")).find((l) => l.kind === "circles");
  let sTip = null;
  for (let a = 0; a < 8; a++) {
    sTip = await hoverAt("scatter_styled", stPts.geometry[0], stPts.geometry[1]);
    if (sTip.hi.edge) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  // The halo's core band is `hover_width` wide; outside a marker only half its stroke shows, so
  // the stroke is twice the band plus the inner casing.
  const e = sTip?.hi.edge, band = e?.halo?.align === "out" ? (Number(e.width) - 2 * e.halo.u) / 2 : Number(e?.width);
  if (!e || e.stroke !== STYLED || Math.abs(band - 3) > 0.05 || !sTip.hi.fill) {
    throw new Error(`scatter_styled: hover ${JSON.stringify(sTip?.hi)} (want edge ${STYLED} at width 3, plus the fill)`);
  }
  passed.push("overlaystyle");

  // tooltipstyle (#305): the same figure sets the card's background, text colour and radius,
  // and hides the caret.
  if (!sTip.show || sTip.bg !== "rgb(20, 30, 60)" || sTip.color !== "rgb(240, 240, 200)"
      || sTip.radius !== "9px" || sTip.caret !== "none") {
    throw new Error(`scatter_styled: tooltip ${JSON.stringify({ show: sTip.show, bg: sTip.bg, color: sTip.color, radius: sTip.radius, caret: sTip.caret })} (want bg rgb(20, 30, 60), color rgb(240, 240, 200), radius 9px, no caret)`);
  }
  passed.push("tooltipstyle");

  // The fade on a dark plot area, through a pan (#394). fade_pan is a gray20 axis on a gray12
  // figure with one pick and two marks past the axis's right limit. Before and after a pan, the
  // fade goes toward gray20 (a frame's manifest once lost the figure's colours and faded toward
  // white), and nothing is drawn outside the axis (the canvases once painted the marks the
  // backend clips).
  {
    const key = "fade_pan";
    const FIG = [31, 31, 31];
    const view = (await layersOf(key)).find((l) => l.id === "view").geometry;
    const pts = (await layersOf(key)).find((l) => l.kind === "circles").geometry;
    const fadeState = () => page.evaluate((k) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const w = sr.querySelector(".masque-fade");
      const stamp = host.dataset.masqueGestureFrame ? JSON.parse(host.dataset.masqueGestureFrame) : null;
      return { fill: w?.dataset.fill ?? null, faded: w?.dataset.faded ?? null, draws: w?.masqueFade?.draws ?? 0, stamp, photo: host.dataset.masquePhoto || "" };
    }, key);
    // Every screenshot pixel in the image-px box [x0, x1] x [y0, y1] passes `ok`; the first that
    // fails, else null.
    const firstBad = (shot, [x0, y0, x1, y1], ok) => {
      for (let j = Math.ceil(y0 * shot.perImg); j < y1 * shot.perImg; j++) {
        for (let i = Math.ceil(x0 * shot.perImg); i < x1 * shot.perImg; i++) {
          const o = 4 * (j * shot.w + i), px = shot.data.slice(o, o + 3);
          if (!ok(px)) return { x: i / shot.perImg, y: j / shot.perImg, px };
        }
      }
      return null;
    };
    const inset = 4;
    const insideAxis = [view.x + inset, view.y + inset, view.x + view.w - inset, view.y + view.h - inset];
    const checkShot = async (when) => {
      const shot = await screenOf(key);
      const right = [view.x + view.w + inset, view.y + inset, shot.w / shot.perImg - 2, view.y + view.h - inset];
      const out = firstBad(shot, right, (px) => px.every((v, c) => Math.abs(v - FIG[c]) <= 6));
      if (out) throw new Error(`${key}/${when}: a pixel right of the axis at ${JSON.stringify(out)} is not the figure background ${FIG}`);
      const white = firstBad(shot, insideAxis, (px) => px.some((v) => v <= 200));
      if (white) throw new Error(`${key}/${when}: a pixel inside the dark axis at ${JSON.stringify(white)} is near white`);
      return shot;
    };
    const st0 = await fadeState();
    if (st0.fill?.replace(/\s/g, "") !== "rgb(51,51,51)") throw new Error(`${key}: the fade's fill ${st0.fill} (want the axis's rgb(51,51,51))`);
    const shot0 = await checkShot("rest");
    // Element 2 is in the limits and unpicked: gray marks faded 80% toward gray20 read about 66.
    const m2 = shot0.mean(pts[6], pts[7], 0.5 * pts[8]);
    if (m2.some((v) => v > 100)) throw new Error(`${key}/rest: unpicked mark 2 reads ${m2.map(Math.round)} (want faded toward gray20, about 66)`);
    passed.push(`${key}/rest`);

    const box = await page.evaluate((k) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      host.scrollIntoView({ block: "center" });
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const b = host.querySelector("img, canvas").getBoundingClientRect();
      return { left: b.left, top: b.top, s: b.width / sr.querySelector("svg.masque-plain").viewBox.baseVal.width };
    }, key);
    const cx = box.left + (view.x + view.w / 2) * box.s, cy = box.top + (view.y + view.h / 2) * box.s;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(cx + 5 * i, cy + 2 * i);
    await page.mouse.up();
    // Off the figure, so the corner view buttons (#525) hide before the screenshots.
    await page.mouse.move(2, 2);
    let st = null;
    for (let i = 0; i < (backend === "webgl" ? 50 : 25); i++) {
      await new Promise((r) => setTimeout(r, backend === "webgl" ? 300 : 200));
      st = await fadeState();
      if (st.stamp && st.stamp.n > (st0.stamp?.n ?? 0) && st.stamp.settle === true && !st.photo && st.draws > st0.draws) break;
      st = null;
    }
    if (!st) throw new Error(`${key}: no settled pan frame redrew the fade (${JSON.stringify(await fadeState())})`);
    if (st.fill?.replace(/\s/g, "") !== "rgb(51,51,51)") throw new Error(`${key}/pan: the fade's fill after the pan is ${st.fill} (want rgb(51,51,51))`);
    await new Promise((r) => setTimeout(r, 300));
    await checkShot("pan");
    passed.push(`${key}/pan`);
  }

  // A legend over marks (#437): Makie draws the legend over two `hid` points and part of a
  // third, so with `hid` faded, and with the pointer on a hidden point, every pixel of the
  // legend's box stays as it was at rest. A visible point's fade and ring still
  // show, so the screenshots do see the overlay.
  {
    const key = "legend_hidden";
    const boxes = await page.evaluate((k) => JSON.parse(document.querySelector(`#occluders_${k}`).innerText), key);
    if (boxes.length !== 1) throw new Error(`${key}: want one occluder, got ${JSON.stringify(boxes)}`);
    const [bx, by, bw, bh] = boxes[0];
    const hid = (await layersOf(key)).find((l) => l.id === "hid").geometry;
    const at = (k) => [hid[3 * k], hid[3 * k + 1]];
    for (const k of [2, 3]) {
      const [x, y] = at(k);
      if (!(x > bx && x < bx + bw && y > by && y < by + bh)) throw new Error(`${key}: hid ${k} at ${[x, y]} is not under the legend ${boxes[0]}`);
    }
    // The first screenshot pixel inside the box (1 image px in from its edge) that moved from `a`.
    const moved = (a, b) => {
      for (let j = Math.ceil((by + 1) * a.perImg); j < (by + bh - 1) * a.perImg; j++) {
        for (let i = Math.ceil((bx + 1) * a.perImg); i < (bx + bw - 1) * a.perImg; i++) {
          const o = 4 * (j * a.w + i);
          if ([0, 1, 2].some((c) => Math.abs(a.data[o + c] - b.data[o + c]) > 8)) {
            return { x: i / a.perImg, y: j / a.perImg, was: a.data.slice(o, o + 3), now: b.data.slice(o, o + 3) };
          }
        }
      }
      return null;
    };
    const clickAt = (x, y) => page.evaluate(([k, ix, iy]) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const b = host.querySelector("img, canvas").getBoundingClientRect();
      const s = b.width / sr.querySelector("svg.masque-plain").viewBox.baseVal.width;
      const o = { bubbles: true, composed: true, cancelable: true, clientX: b.left + ix * s, clientY: b.top + iy * s, pointerId: 1, pointerType: "mouse", isPrimary: true };
      const surface = sr.querySelector(".surface");
      for (const t of ["pointermove", "pointerdown", "pointerup"]) surface.dispatchEvent(new PointerEvent(t, o));
      surface.dispatchEvent(new MouseEvent("click", o));
    }, [key, x, y]);
    const away = () => hoverAt(key, 2, 2);
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const r = hid[2];

    await away();
    const rest = await screenOf(key);
    await clickAt(...at(0));
    const mp = await inspect(key);
    if (!mp.picked.includes("hid:0")) throw new Error(`${key}: clicking hid 0 picked ${JSON.stringify(mp.picked)}`);
    const picked = await screenOf(key);
    const restOne = lum(rest.mean(...at(1), 0.4 * r)), fadedOne = lum(picked.mean(...at(1), 0.4 * r));
    if (fadedOne - restOne < 0.4 * (255 - restOne)) throw new Error(`${key}/fade: hid 1 reads ${fadedOne.toFixed(0)} with hid 0 picked (${restOne.toFixed(0)} at rest), want it faded`);
    let bad = moved(rest, picked);
    if (bad) throw new Error(`${key}/fade: the fade drew over the legend at ${JSON.stringify(bad)}`);
    passed.push(`${key}/fade-off-legend`);

    // The pointer on a hidden point, inside the legend, reaches the legend and not the point
    // (#472): no ring, nothing on screen moves, and a click picks nothing.
    // A ring still leaving from the last hover is not a hit.
    const ringOf = (h) => [h.hi.fill, h.hi.edge, h.hi.plain].some((c) => c && !/masque-leave/.test(c.className ?? ""));
    for (const k of [2, 3]) {
      await away(); await page.waitForTimeout(600); // let the last ring finish leaving
      if (ringOf(await hoverAt(key, ...at(k)))) throw new Error(`${key}/hover: the pointer reached hid ${k} through the legend`);
      bad = moved(rest, await screenOf(key));
      if (bad) throw new Error(`${key}/hover: hovering hid ${k} under the legend drew over it at ${JSON.stringify(bad)}`);
      await clickAt(...at(k));
      const after = (await inspect(key)).picked;
      if (after.includes(`hid:${k}`)) throw new Error(`${key}/click: clicking hid ${k} through the legend picked it: ${JSON.stringify(after)}`);
    }
    passed.push(`${key}/no-hover-through-legend`);

    // hid 4 shows past the legend's bottom edge: that part still takes the pointer, and its ring
    // and lifted fade stay out of the legend's box (#437).
    const [ex, ey] = [at(4)[0], by + bh + 0.3 * (at(4)[1] + r - by - bh)];
    if (!(at(4)[1] < by + bh && at(4)[1] + r > by + bh + 2)) throw new Error(`${key}: hid 4 at ${at(4)} doesn't straddle the legend's bottom edge (box ${boxes[0]}, r ${r})`);
    await away(); await page.waitForTimeout(600);
    if (!ringOf(await hoverAt(key, ex, ey))) throw new Error(`${key}/hover: no ring for the part of hid 4 below the legend`);
    bad = moved(rest, await screenOf(key));
    if (bad) throw new Error(`${key}/hover: the hidden point's ring or lifted fade drew over the legend at ${JSON.stringify(bad)}`);
    await away();
    bad = moved(rest, await screenOf(key));
    if (bad) throw new Error(`${key}/unhover: the fade put back over the hidden point drew over the legend at ${JSON.stringify(bad)}`);
    passed.push(`${key}/hover-off-legend`);

    // A visible point's ring does show, so a screenshot taken this way sees the overlay.
    await hoverAt(key, ...at(1));
    const ringed = await screenOf(key);
    const edge = [at(1)[0] + r + 1, at(1)[1]];
    if (Math.abs(lum(ringed.mean(...edge, 1)) - lum(picked.mean(...edge, 1))) < 30) throw new Error(`${key}/control: no ring visible around hid 1`);
    await away();
    await clickAt(...at(0)); // deselect
    passed.push(`${key}/control-ring-visible`);
  }

  // A `Box` over marks (#547): the boxes Makie draws over hid 0 and 1 (made after the axis) and
  // hid 5 (made before it, `z = 1`) are the two occluders, and the pointer there shows no
  // tooltip or ring. The plot draws over the box made before the axis and the one with
  // `z = -1`, so hid 2 and hid 3 show on screen and take the pointer, as does hid 4 in the open.
  {
    const key = "box_hidden";
    const boxes = await page.evaluate((k) => JSON.parse(document.querySelector(`#occluders_${k}`).innerText), key);
    if (boxes.length !== 2) throw new Error(`${key}: want two occluders, got ${JSON.stringify(boxes)}`);
    const hid = (await layersOf(key)).find((l) => l.id === "hid").geometry;
    const at = (k) => [hid[3 * k], hid[3 * k + 1]];
    const ringOf = (h) => [h.hi.fill, h.hi.edge, h.hi.plain].some((c) => c && !/masque-leave/.test(c.className ?? ""));
    const away = async () => { await hoverAt(key, 2, 2); await page.waitForTimeout(600); };
    await away();
    const rest = await screenOf(key);
    const orange = (k) => { const [r, g, b] = rest.mean(...at(k), 2); return r > 200 && g > 100 && g < 200 && b < 80; };
    for (const k of [0, 1, 5]) {
      const [x, y] = at(k);
      if (!boxes.some(([bx, by, bw, bh]) => x > bx && x < bx + bw && y > by && y < by + bh)) throw new Error(`${key}: hid ${k} at ${[x, y]} is under no occluder ${JSON.stringify(boxes)}`);
      if (orange(k)) throw new Error(`${key}: hid ${k} shows through the box on screen (${rest.mean(...at(k), 2)})`);
      await away();
      const h = await hoverAt(key, x, y);
      if (h.show || ringOf(h)) throw new Error(`${key}/hover: the pointer reached hid ${k} through the box (tip ${JSON.stringify(h.text)})`);
    }
    for (const k of [2, 3, 4]) {
      if (!orange(k)) throw new Error(`${key}: hid ${k} is not drawn over its box on screen (${rest.mean(...at(k), 2)})`);
      await away();
      const h = await hoverAt(key, ...at(k));
      if (!h.show || !ringOf(h)) throw new Error(`${key}/control: no tooltip or ring for hid ${k}, which shows (tip ${JSON.stringify(h.text)})`);
    }
    await away();
    passed.push(`${key}/no-hover-through-box`);
  }

  // A `Box` over each kind of axis (#547): the backends draw it differently, so on each one a
  // mark is hidden on screen exactly when it sits under a shipped occluder, and every other
  // mark takes the pointer. Two centre marks hide on each backend (Cairo: after, polar; WebGL:
  // after, 3D), so the check sees both outcomes.
  {
    const key = "box_axes";
    const boxes = await page.evaluate((k) => JSON.parse(document.querySelector(`#occluders_${k}`).innerText), key);
    const layers = (await layersOf(key)).filter((l) => /^p[1-6]$/.test(l.id)).sort((a, b) => a.id.localeCompare(b.id));
    if (layers.length !== 6) throw new Error(`${key}: want six mark layers, got ${JSON.stringify(layers.map((l) => l.id))}`);
    const ringOf = (h) => [h.hi.fill, h.hi.edge, h.hi.plain].some((c) => c && !/masque-leave/.test(c.className ?? ""));
    const away = async () => { await hoverAt(key, 2, 2); await page.waitForTimeout(600); };
    await away();
    const rest = await screenOf(key);
    const orange = ([x, y]) => { const [r, g, b] = rest.mean(x, y, 2); return r > 200 && g > 100 && g < 200 && b < 80; };
    const under = ([x, y]) => boxes.some(([bx, by, bw, bh]) => x > bx && x < bx + bw && y > by && y < by + bh);
    const hidden = [];
    for (const l of layers) {
      for (let k = 0; 3 * k < l.geometry.length; k++) {
        const at = [l.geometry[3 * k], l.geometry[3 * k + 1]];
        const occluded = under(at), shown = orange(at);
        if (occluded === shown) throw new Error(`${key}: ${l.id}:${k} at ${at.map(Math.round)} is ${shown ? "drawn" : "hidden"} on screen but ${occluded ? "under" : "outside"} the occluders ${JSON.stringify(boxes)}`);
        await away();
        const h = await hoverAt(key, ...at);
        if ((h.show && ringOf(h)) === occluded) throw new Error(`${key}/hover: ${l.id}:${k} ${occluded ? "takes the pointer through its box" : "shows but takes no pointer"} (tip ${JSON.stringify(h.text)})`);
        if (occluded) hidden.push(`${l.id}:${k}`);
      }
    }
    const want = backend === "webgl" ? ["p1:0", "p5:0"] : ["p1:0", "p4:0"];
    if (JSON.stringify(hidden) !== JSON.stringify(want)) throw new Error(`${key}: hidden marks ${JSON.stringify(hidden)}, want ${JSON.stringify(want)}`);
    await away();
    passed.push(`${key}/hidden-exactly-under-occluders`);
  }

  // A band (#500): outside it the picture fades toward the plot area at the preview strength
  // (0.35 of the picture left showing), inside it the picture is untouched, and each edge's grip
  // is white. Measured against the same widget with its overlay hidden.
  for (const key of ["span_axis", "span_colorbar"]) {
    const layers = await layersOf(key);
    const layer = layers.find((l) => l.kind === "span");
    if (!layer) throw new Error(`${key}: no span layer`);
    const overlay = (show) => page.evaluate(([k, on]) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      for (const svg of sr.querySelectorAll("svg")) svg.style.visibility = on ? "" : "hidden";
      const bg = getComputedStyle(sr.host).getPropertyValue("--masque-fig-bg");
      const dim = sr.querySelector("rect.masque-span-dim");
      const g = (sel) => [...sr.querySelectorAll(sel)].map((r) => ["x", "y", "width", "height", "x1", "y1"].map((a) => Number(r.getAttribute(a))));
      return { fill: dim ? getComputedStyle(dim).fill : null, bg, lines: g("line.masque-threshold-line"), grips: g("rect.masque-handle") };
    }, [key, show]);
    await hoverAt(key, 2, 2);
    const info = await overlay(false);
    const bare = await screenOf(key);
    await overlay(true);
    await page.waitForTimeout(200);
    const shot = await screenOf(key);
    const fill = (info.fill.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const h = layer.geometry.orientation === "h";
    const [s0, s1] = layer.geometry.span;
    const q = s0 + 0.3 * (s1 - s0);
    const ed = info.lines.map((l) => (h ? l[5] : l[4])).sort((a, b) => a - b);
    const at = (p) => (h ? [q, p] : [p, q]);
    const t = (await page.evaluate((k) => JSON.parse(document.querySelector(`#axes_${k}`).textContent), key))[layer.axis];
    const [e0, e1] = h ? [t.viewport[1], t.viewport[1] + t.viewport[3]] : [t.viewport[0], t.viewport[0] + t.viewport[2]];
    const probes = [
      { p: (e0 + ed[0]) / 2, out: true, what: "below" }, { p: (ed[1] + e1) / 2, out: true, what: "above" },
      { p: (ed[0] + ed[1]) / 2, out: false, what: "inside" },
    ];
    for (const { p, out, what } of probes) {
      const [x, y] = at(p);
      const was = bare.mean(x, y, 1.5), now = shot.mean(x, y, 1.5);
      const want = out ? was.map((c, i) => 0.35 * c + 0.65 * fill[i]) : was;
      if (now.some((c, i) => Math.abs(c - want[i]) > 10)) {
        throw new Error(`${key}/${what}: pixel ${now.map(Math.round)} at ${x.toFixed(0)},${y.toFixed(0)}, want ${want.map(Math.round)} (bare ${was.map(Math.round)}, fade toward ${fill})`);
      }
    }
    passed.push(`${key}/fade-outside`);
    for (const [gx, gy, gw, gh] of info.grips) {
      const c = shot.mean(gx + gw / 2, gy + gh / 2, 1);
      if (c.some((v) => v < 235)) throw new Error(`${key}/grip: the grip at ${gx.toFixed(0)},${gy.toFixed(0)} reads ${c.map(Math.round)}, want white`);
    }
    passed.push(`${key}/grips`);
  }

  // A plot drawn with `visible = false` (#484): picking legend entry "a" fades line c and leaves
  // the hidden line b's path alone, so the gridlines under it stay whole; hovering b's path
  // shows nothing.
  {
    const key = "hidden_plot";
    const layers = await layersOf(key);
    const shown = layers.filter((l) => l.kind === "lines" && !l.hidden);
    const hidden = layers.filter((l) => l.kind === "lines" && l.hidden);
    const legend = layers.find((l) => l.links?.length);
    if (shown.length !== 2 || hidden.length !== 1 || !legend) throw new Error(`${key}: want two shown lines, one hidden line and a legend, got ${JSON.stringify(layers.map((l) => [l.id, l.kind, !!l.hidden]))}`);
    if (hidden[0].events.length) throw new Error(`${key}: the hidden line takes ${JSON.stringify(hidden[0].events)}`);
    // Entry 0 names line a; the other shown line is c.
    const a = shown.find((l) => l.id === legend.links[0][0]), c = shown.find((l) => l !== a);
    if (!a) throw new Error(`${key}: legend entry 0 names ${JSON.stringify(legend.links[0])}, not a shown line`);
    const [x0, y, x1] = hidden[0].geometry[0];
    const [, cy] = c.geometry[0].slice(0, 2);
    // Wide enough to take in the selected recipe's ring around the line, not only its stroke.
    const lw = 3 * (hidden[0].linewidth ?? 8);
    // The first screenshot pixel along the hidden line's path, out past its ring, that moved.
    const moved = (a, b) => {
      for (let j = Math.ceil((y - lw) * a.perImg); j < (y + lw) * a.perImg; j++) {
        for (let i = Math.ceil((x0 + 2) * a.perImg); i < (x1 - 2) * a.perImg; i++) {
          const o = 4 * (j * a.w + i);
          if ([0, 1, 2].some((c) => Math.abs(a.data[o + c] - b.data[o + c]) > 8)) {
            return { x: i / a.perImg, y: j / a.perImg, was: a.data.slice(o, o + 3), now: b.data.slice(o, o + 3) };
          }
        }
      }
      return null;
    };
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const clickLegend = (k) => page.evaluate(([key, ix, iy]) => {
      const span = document.querySelector(`#coords_${key}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const b = host.querySelector("img, canvas").getBoundingClientRect();
      const s = b.width / sr.querySelector("svg.masque-plain").viewBox.baseVal.width;
      const o = { bubbles: true, composed: true, cancelable: true, clientX: b.left + ix * s, clientY: b.top + iy * s, pointerId: 1, pointerType: "mouse", isPrimary: true };
      const surface = sr.querySelector(".surface");
      for (const t of ["pointermove", "pointerdown", "pointerup"]) surface.dispatchEvent(new PointerEvent(t, o));
      surface.dispatchEvent(new MouseEvent("click", o));
    }, [key, legend.geometry[4 * k], legend.geometry[4 * k + 1]]);
    const away = () => hoverAt(key, 2, 2);
    const mid = (x0 + x1) / 2;

    await away();
    const rest = await screenOf(key);
    await clickLegend(0);
    await away();
    await page.waitForTimeout(400);
    const kept = (await inspect(key)).kept;
    if (!kept.includes(`${a.id}:0`)) throw new Error(`${key}: clicking legend entry "a" kept ${JSON.stringify(kept)}`);
    const picked = await screenOf(key);
    const cRest = lum(rest.mean(mid, cy, 1)), cNow = lum(picked.mean(mid, cy, 1));
    if (cNow - cRest < 0.4 * (255 - cRest)) throw new Error(`${key}/fade: line c reads ${cNow.toFixed(0)} with "a" picked (${cRest.toFixed(0)} at rest), want it faded`);
    let bad = moved(rest, picked);
    if (bad) throw new Error(`${key}/fade: the fade drew over the hidden line's path at ${JSON.stringify(bad)}`);
    passed.push(`${key}/fade-skips-hidden`);

    // The pointer on the hidden line's path finds no line: no ring, no tooltip, nothing moves.
    const h = await hoverAt(key, mid, y);
    if (h.show || [h.hi.fill, h.hi.edge, h.hi.plain].some((c) => c && !/masque-leave/.test(c.className ?? ""))) throw new Error(`${key}/hover: the hidden line took the pointer (tip ${JSON.stringify(h.text)})`);
    bad = moved(picked, await screenOf(key));
    if (bad) throw new Error(`${key}/hover: hovering the hidden line's path drew over it at ${JSON.stringify(bad)}`);
    passed.push(`${key}/no-hover-hidden`);
    await away();
    await clickLegend(0); // deselect

    // The hidden line's own entry: hovering it and picking it draw nothing along the hidden
    // line, no ring in g.link or g.sel, and the shown lines fade.
    const chrome = () => page.evaluate((key) => {
      const span = document.querySelector(`#coords_${key}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const n = (sel) => [...sr.querySelectorAll(sel)].reduce((k, g) => k + [...g.children].filter((c) => !/masque-leave/.test(c.getAttribute("class") ?? "")).length, 0);
      return { link: n("g.link"), sel: n("g.sel") };
    }, key);
    await page.waitForTimeout(600); // let the last ring finish leaving
    await hoverAt(key, legend.geometry[4], legend.geometry[5]);
    await page.waitForTimeout(200);
    let ch = await chrome();
    if (ch.link || ch.sel) throw new Error(`${key}/hover-hidden-entry: hovering entry "b" drew ${JSON.stringify(ch)}`);
    await clickLegend(1);
    await away();
    await page.waitForTimeout(400);
    ch = await chrome();
    if (ch.link || ch.sel) throw new Error(`${key}/pick-hidden-entry: picking entry "b" drew ${JSON.stringify(ch)}`);
    const own = await screenOf(key);
    if (lum(own.mean(mid, cy, 1)) - cRest < 0.4 * (255 - cRest)) throw new Error(`${key}/pick-hidden-entry: line c is not faded with "b" picked`);
    bad = moved(rest, own);
    if (bad) throw new Error(`${key}/pick-hidden-entry: something drew along the hidden line's path at ${JSON.stringify(bad)}`);
    passed.push(`${key}/hidden-entry-draws-nothing`);
    await clickLegend(1); // deselect
  }

  // A plot added after the figure was shown once (#508): the second widget holds the scatter and
  // the added line, and hovering the line shows its tooltip with the ring on the line.
  {
    const key = "added_plot";
    const layers = await layersOf(key);
    const line = layers.find((l) => l.kind === "lines"), pts = layers.find((l) => l.id === "scatter");
    if (!line || !pts) throw new Error(`${key}: want a scatter and the added line, got ${JSON.stringify(layers.map((l) => [l.id, l.kind]))}`);
    const [x0, y0, x1] = line.geometry[0];
    const t = await hoverAt(key, (x0 + x1) / 2, y0);
    if (!t?.show) throw new Error(`${key}: no tooltip on the added line ${JSON.stringify(t)}`);
    if (!(t.hi.fill || t.hi.edge || t.hi.plain)) throw new Error(`${key}: no hover ring on the added line`);
    await hoverAt(key, 2, 2);
    passed.push(`${key}/added-line-hovers`);
  }

  // Linked selections (#346): a pick in the left panel is drawn picked in both panels, and the
  // rest of each panel fades. Hovering an unpicked mark in the right panel outlines its partner
  // on the left with the same hover recipe as the hovered mark (dodge fill half, chrome edge)
  // and lifts the partner's fade with the hovered mark's, so on screen the two read alike.
  {
    const key = "linked_pos";
    const layers = await layersOf(key);
    const u = layers.find((l) => l.id === "u").geometry, p = layers.find((l) => l.id === "p").geometry;
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const sendAt = (x, y, type) => page.evaluate(([k, ix, iy, typ]) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const b = host.querySelector("img, canvas").getBoundingClientRect();
      const s = b.width / sr.querySelector("svg.masque-plain").viewBox.baseVal.width;
      const o = { bubbles: true, composed: true, cancelable: true, clientX: b.left + ix * s, clientY: b.top + iy * s, pointerId: 1, pointerType: "mouse", isPrimary: true };
      const surface = sr.querySelector(".surface");
      surface.dispatchEvent(new PointerEvent("pointermove", o));
      if (typ === "click") {
        surface.dispatchEvent(new PointerEvent("pointerdown", o));
        surface.dispatchEvent(new PointerEvent("pointerup", o));
        surface.dispatchEvent(new MouseEvent("click", o));
      }
    }, [key, x, y, type]);
    const partners = () => page.evaluate((k) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const style = (svg, sel) => {
        // A shape's halo, read as its ink core (the fill shape stays bare); one leaving fades as a group.
        const el = [...sr.querySelectorAll(`svg.${svg} ${sel} > *`)].filter((e) => !e.classList.contains("masque-leave"))
          .map((e) => (e.classList.contains("masque-halo") ? e.querySelector(":scope > circle.masque-hi") : e.tagName === "circle" ? e : null)).find(Boolean);
        if (!el) return null;
        const cs = getComputedStyle(el);
        return { fill: cs.fill, stroke: cs.stroke, width: parseFloat(cs.strokeWidth), blend: getComputedStyle(sr.querySelector(`svg.${svg}`)).mixBlendMode, cx: Number(el.getAttribute("cx")) };
      };
      return { fill: style("masque-fill", "g.link"), edge: style("masque-edge", "g.link"), hiFill: style("masque-fill", "g.hi"), hiEdge: style("masque-edge", "g.hi") };
    }, key);
    const dist = (a, b) => Math.abs(lum(a) - lum(b));

    await sendAt(u[0], u[1], "click");
    await new Promise((r) => setTimeout(r, 300));
    const m = await inspect(key);
    if (JSON.stringify(m.kept.slice().sort()) !== JSON.stringify(["labels:0", "p:0", "u:0"])) throw new Error(`${key}: drawn picked ${JSON.stringify(m.kept)}, want row 0 in both panels`);
    let shot = await screenOf(key);
    const at = (g, k) => shot.mean(g[3 * k], g[3 * k + 1], 0.4 * g[3 * k + 2]);
    const own = lum([128, 128, 128]);
    for (const [name, g] of [["left", u], ["right", p]]) {
      const pk = lum(at(g, 0)), un = lum(at(g, 1));
      if (Math.abs(pk - own) > 20) throw new Error(`${key}/${name}: the pick reads ${pk.toFixed(0)}, want its gray ${own.toFixed(0)}`);
      if (Math.abs(un - 255) > 0.5 * Math.abs(own - 255)) throw new Error(`${key}/${name}: an unpicked mark reads ${un.toFixed(0)}, want it over halfway to white`);
    }
    passed.push(`${key}/fade-both-panels`);

    await sendAt(p[3], p[4], "pointermove"); // p:1, row 1, unpicked
    await new Promise((r) => setTimeout(r, 400));
    const pr = await partners();
    if (!pr.fill || !pr.edge || !pr.hiFill || !pr.hiEdge) throw new Error(`${key}: hover or partner missing ${JSON.stringify(pr)}`);
    if (Math.round(pr.edge.cx) !== Math.round(u[3])) throw new Error(`${key}: the partner sits at x ${pr.edge.cx}, want u:1's ${u[3]}`);
    for (const f of ["fill", "blend"]) if (pr.fill[f] !== pr.hiFill[f]) throw new Error(`${key}: partner fill half ${f} ${pr.fill[f]}, the hover's is ${pr.hiFill[f]}`);
    for (const f of ["stroke", "width", "blend"]) if (pr.edge[f] !== pr.hiEdge[f]) throw new Error(`${key}: partner edge ${f} ${pr.edge[f]}, the hover's is ${pr.hiEdge[f]}`);
    if (pr.fill.blend !== "color-dodge") throw new Error(`${key}: partner fill half blends ${pr.fill.blend}, want color-dodge`);
    shot = await screenOf(key);
    const hovered = at(p, 1), partner = at(u, 1);
    if (dist(hovered, partner) > 15) throw new Error(`${key}: the partner reads ${lum(partner).toFixed(0)}, the hovered mark ${lum(hovered).toFixed(0)}`);
    passed.push(`${key}/partner-hover-recipe`);

    await sendAt(1, 1, "pointermove");
    await new Promise((r) => setTimeout(r, 600));
    shot = await screenOf(key);
    if (Math.abs(lum(at(u, 1)) - 255) > 0.5 * Math.abs(own - 255)) throw new Error(`${key}: after leaving, u:1 reads ${lum(at(u, 1)).toFixed(0)}, want faded again`);
    passed.push(`${key}/partner-leave-fades`);
    await sendAt(u[0], u[1], "click");
    await sendAt(1, 1, "pointermove");
  }

  // A box plot's whisker (#686): an open line, so its hover is the cased line halo alone, no
  // fill; and its outlier, a point, takes the outset ring. Each tooltip names what it is.
  {
    const key = "boxplot_whiskers";
    const wl = (await layersOf(key)).find((l) => l.id === "boxplot.whiskers");
    if (!wl || wl.kind !== "lines") throw new Error(`${key}: no whiskers lines layer`);
    const w = wl.geometry[3]; // the second box's upper whisker, from its end at 20 down to the box
    const [wx, wy] = [w[0] + (w[2] - w[0]) / 3, w[1] + (w[3] - w[1]) / 3];
    let t = null;
    for (let a = 0; a < 8; a++) {
      t = await hoverAt(key, wx, wy);
      if (t.show && t.hi.edge && /high\s*20/.test(t.text)) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!t?.show || !/high\s*20/.test(t.text)) throw new Error(`${key}: whisker tooltip ${JSON.stringify(t?.text)}`);
    assertHoverRecipe(t.hi, key, false, false);
    if (t.hi.edge.tag !== "path" || t.hi.edge.halo?.align !== "line") throw new Error(`${key}: whisker hover ${JSON.stringify(t.hi.edge)}, want a line halo on its path`);
    passed.push(`${key}/hover-line-halo`);
    await hoverAt(key, 1, 1);

    const okey = "boxplot_outliers";
    const ol = (await layersOf(okey)).find((l) => l.id === "boxplot.outliers");
    const g = ol.geometry; // outlier 3, row 21
    let u = null;
    for (let a = 0; a < 8; a++) {
      u = await hoverAt(okey, g[6], g[7]);
      if (u.show && u.hi.edge && /row\s*21/.test(u.text)) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!u?.show || !/row\s*21/.test(u.text)) throw new Error(`${okey}: outlier tooltip ${JSON.stringify(u?.text)}`);
    assertHoverRecipe(u.hi, okey, true, false);
    assertCircleR(u.hi.edge.r, g[8], `${okey}/hover-edge`);
    passed.push(`${okey}/hover-ring`);
    await hoverAt(okey, 1, 1);
  }

  // Axis3 kinds (#301): the baked selection and a hover on another mark sit on the projected
  // mark. `overlap3d` hovers the front marker of a pair: the highlight must take the marker's
  // circle, not the sphere's behind it.
  for (const [key, layerId, sel, hov] of [
    ["scatter3d", "scatter", 1, 0],
    ["scatter3d_data", "scatter", 1, 0],
    ["meshscatter3d", "meshscatter", 1, 0],
    ["wireframe3d", "wireframe", 0, 3],
    ["overlap3d", "scatter", null, 0],
  ]) {
    const m = await inspect(key);
    pin(m, key);
    const layer = (await layersOf(key)).find((l) => l.id === layerId);
    if (!layer) throw new Error(`${key}: no layer ${layerId}`);
    const g = layer.geometry;
    const circles = layer.kind === "circles";
    if (sel !== null) {
      if (circles) {
        // The pick is drawn by the fade (#394): kept on its axis's canvases, nothing in g.sel.
        if (!m.picked.includes(`${layer.id}:${sel}`) || m.kids.some((k) => k.kind === "closed")) {
          throw new Error(`${key}: selected mark ${sel} not drawn by the fade ${JSON.stringify({ picked: m.picked, kids: m.kids })}`);
        }
      } else {
        const r = m.kids.find((k) => k.kind === "ring");
        assertRing(r, key, false);
        const ln = r.lines[0];
        if (Math.abs(Number(ln.x1) - g[4 * sel]) > 1.2 || Math.abs(Number(ln.y1) - g[4 * sel + 1]) > 1.2) {
          throw new Error(`${key}: ring off the edge ${JSON.stringify(ln)} vs ${g.slice(4 * sel, 4 * sel + 4)}`);
        }
      }
    }
    const [hx3, hy3] = circles
      ? [g[3 * hov], g[3 * hov + 1]]
      : [(g[4 * hov] + g[4 * hov + 2]) / 2, (g[4 * hov + 1] + g[4 * hov + 3]) / 2];
    let t3 = null;
    for (let a = 0; a < 8; a++) {
      t3 = await hoverAt(key, hx3, hy3);
      if (t3.show && (t3.hi.fill || t3.hi.edge)) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!t3?.show) throw new Error(`${key}: no tooltip on hover ${JSON.stringify(t3)}`);
    assertHoverRecipe(t3.hi, key, circles, false);
    if (circles) {
      for (const shape of [t3.hi.fill, t3.hi.edge].filter(Boolean)) {
        assertCircleR(shape.r, g[3 * hov + 2], `${key}/hover-${shape.layer}`);
      }
    }
    passed.push(`${key}/highlight`);

    // The checks above compare the overlay with the manifest it was drawn from, so they pass
    // even when the manifest is off the drawn mark. On Cairo, read the rendered PNG at the
    // hit geometry instead (same canvas readback as flush-radius above): every tested mark's
    // centre (an edge's midpoint) must be drawn, and `overlap3d`'s must be the black front
    // marker, not the grey sphere behind it. Axis3 stretches each axis differently, so a sphere
    // draws as an ellipse and its hit circle is the ellipse's long radius: no sphere 3 px past `r`
    // in any of 16 directions, and the sphere drawn 3 px inside `r` in at least one.
    if (backend === "cairo") {
      const n = circles ? g.length / 3 : g.length / 4;
      const probes = [];
      const reachGroups = [];
      for (let i = 0; i < n; i++) {
        if (!circles && i !== sel && i !== hov) continue;
        if (circles) {
          const [cx, cy, r] = [g[3 * i], g[3 * i + 1], g[3 * i + 2]];
          probes.push({ x: cx, y: cy, want: key === "overlap3d" ? "dark" : "mark", what: `${i}/centre` });
          if (key === "meshscatter3d" || key === "scatter3d_data") {
            const reach = [];
            for (let a = 0; a < 16; a++) {
              const [dx, dy] = [Math.cos((a * Math.PI) / 8), Math.sin((a * Math.PI) / 8)];
              probes.push({ x: cx + dx * (r + 3), y: cy + dy * (r + 3), want: "off", what: `${i}/outside@${a * 22.5}°` });
              reach.push(probes.length);
              probes.push({ x: cx + dx * (r - 3), y: cy + dy * (r - 3), want: "any", what: `${i}/inside@${a * 22.5}°` });
            }
            reachGroups.push({ what: `${i}/reaches-r`, idx: reach });
          }
        } else {
          probes.push({ x: (g[4 * i] + g[4 * i + 2]) / 2, y: (g[4 * i + 1] + g[4 * i + 3]) / 2, want: "mark", what: `${i}/mid` });
        }
      }
      const px = await page.evaluate(([k, ps]) => {
        const span = document.querySelector(`#coords_${k}`);
        const hosts = [...document.querySelectorAll(".ip-host")];
        const host = hosts.filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
        const img = host.querySelector("img");
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0);
        return ps.map((p) => {
          const d = ctx.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data;
          return { r: d[0], g: d[1], b: d[2] };
        });
      }, [key, probes]);
      // Axis3 gridlines are light grey (~233), so they count as background here.
      const isBg = (p) => p.r > 225 && p.g > 225 && p.b > 225;
      probes.forEach((p, i) => {
        const c = px[i];
        // "off" the grey sphere: anything outside its shading (57-138 on this figure), such as
        // background, gridlines, or the Axis3 frame's black lines that pass beside it.
        const v = Math.max(c.r, c.g, c.b);
        const ok = p.want === "any" ||
          (p.want === "bg" ? isBg(c) : p.want === "off" ? v < 40 || v > 190 : p.want === "dark" ? v < 60 : !isBg(c));
        if (!ok) throw new Error(`${key}/on-drawn-mark: ${p.what} at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}) wanted ${p.want}, read ${JSON.stringify(c)}`);
      });
      for (const grp of reachGroups) {
        if (!grp.idx.some((k) => !isBg(px[k]))) throw new Error(`${key}/on-drawn-mark: ${grp.what}: the sphere is drawn 3 px inside r in no direction`);
      }
      passed.push(`${key}/on-drawn-mark`);
    } else {
      passed.push(`${key}/on-drawn-mark-skipped-webgl`);
    }
  }

  // Text on Axis3 (#292): where "front" (listed first) overlaps "back", the hover answers with
  // the label drawn on top, and draws the closed-mark recipe on its box: front on WebGL, which
  // depth-tests text, and back on Cairo, which paints labels in list order.
  {
    const key = "text3d";
    const m = await inspect(key);
    pin(m, key);
    const layer = (await layersOf(key)).find((l) => l.id === "text");
    if (!layer || layer.kind !== "rects") throw new Error(`${key}: no :rects text layer`);
    const g = layer.geometry, hov = backend === "cairo" ? 1 : 0;
    const [top, under] = hov === 1 ? ["back", "front"] : ["front", "back"];
    let t = null;
    for (let a = 0; a < 8; a++) {
      t = await hoverAt(key, g[4 * hov], g[4 * hov + 1]);
      if (t.show && t.hi.fill && t.hi.edge) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!t?.show) throw new Error(`${key}: no tooltip on hover ${JSON.stringify(t)}`);
    assertHoverRecipe(t.hi, key, true, false);
    if (!t.text.includes(top) || t.text.includes(under)) throw new Error(`${key}: tooltip ${JSON.stringify(t.text)} is not the ${top} label`);
    passed.push(`${key}/highlight`);
  }

  // Overlapping marks within one plot (#331, #340). The screen shows the blue mark over the
  // red one where they overlap, on both backends (read from a screenshot, so WebGL's own draw
  // order is checked too), and the hover there answers with the blue mark and highlights its
  // shape, not the one underneath.
  for (const [key, layerId, top, under, topLabel, underLabel] of [
    ["scatter_overlap", "scatter", 1, 0, "over", "under"],
    ["text_overlap", "text", 1, 0, "over", "under"],
    ["poly_overlap", "poly", 1, 0, "over", "under"],
    ["spheres3d", "meshscatter", 0, 1, "front", "back"],
  ]) {
    const m = await inspect(key);
    pin(m, key);
    const layer = (await layersOf(key)).find((l) => l.id === layerId);
    if (!layer) throw new Error(`${key}: no layer ${layerId}`);
    const g = layer.geometry, circles = layer.kind === "circles";
    // A polygon is taken as its bounding box: the sweep's overlapping shapes are rectangles.
    const ringBox = (r) => {
      const xs = r.filter((_, i) => i % 2 === 0), ys = r.filter((_, i) => i % 2 === 1);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
    };
    const shape = (k) => circles ? { x: g[3 * k], y: g[3 * k + 1], r: g[3 * k + 2] }
      : layer.kind === "polygons" ? ringBox(g[k])
      : { x: g[4 * k], y: g[4 * k + 1], w: g[4 * k + 2], h: g[4 * k + 3] };
    // Inside a shape's drawn part: 0.8 of a circle's hit radius (which reaches past the mark),
    // or the box.
    const inside = (s, x, y) => circles ? Math.hypot(x - s.x, y - s.y) < 0.8 * s.r
      : Math.abs(x - s.x) < s.w / 2 && Math.abs(y - s.y) < s.h / 2;
    const a = shape(top), b = shape(under);
    const shot = await screenOf(key);
    const perImg = shot.perImg;
    let blue = 0, red = 0;
    for (let j = 0; j < shot.h; j++) {
      for (let i = 0; i < shot.w; i++) {
        const x = i / perImg, y = j / perImg;
        if (!inside(a, x, y) || !inside(b, x, y)) continue;
        const o = 4 * (j * shot.w + i), [r, gg, bb] = shot.data.slice(o, o + 3);
        if (bb > 150 && r < 100 && gg < 100) blue++;
        if (r > 150 && gg < 100 && bb < 100) red++;
      }
    }
    if (!(blue > 20 && blue > 1.5 * red)) {
      throw new Error(`${key}/top-drawn: where ${topLabel} and ${underLabel} overlap the screen shows ${blue} blue and ${red} red px; want blue (${topLabel}) on top`);
    }
    passed.push(`${key}/top-drawn`);

    // Hover a pixel both shapes claim: the top mark's centre.
    let t = null;
    for (let n = 0; n < 8; n++) {
      t = await hoverAt(key, a.x, a.y);
      if (t.show && (t.hi.fill || t.hi.edge)) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!t?.show) throw new Error(`${key}: no tooltip on hover ${JSON.stringify(t)}`);
    if (!t.text.includes(topLabel) || t.text.includes(underLabel)) {
      throw new Error(`${key}: tooltip ${JSON.stringify(t.text)} is not the ${topLabel} mark`);
    }
    assertHoverRecipe(t.hi, key, true, false);
    if (circles) {
      for (const sh of [t.hi.fill, t.hi.edge].filter(Boolean)) assertCircleR(sh.r, a.r, `${key}/hover-${sh.layer}`);
    }
    passed.push(`${key}/hover-top`);
  }

  // A surface point (#259) is highlighted as its dual cell: a closed polygon through the midpoints
  // of its grid edges and the centres of its quads, so the polygon surrounds the point. The hover
  // and the selection use the closed-mark recipe; the tooltip sits over the point. On Cairo the
  // point itself must be on the drawn surface. The polar cases (#514) are the same layer kind
  // on a PolarAxis, full circle and sector.
  // The sector's data runs past its limits: points `hidden` lie where the axis masks the
  // surface (θ = 5π/6, and r = 0.5 inside the inner radius), so hovering there shows nothing.
  // On a PolarAxis the tooltip reads θ and r in the axis's tick format (#510), so the hovered
  // point's row is named by `coords`.
  for (const [key, hov, sel, hovIJ, hidden, coords] of [
    ["surface3d", 12, 13, [3, 3], [], []],
    ["surface_polar", 11, 22, [3, 2], [], [/θ ?90°/, /\br ?1\b/]],
    ["surface_sector", 22, 30, [2, 4], [26, 1], [/θ ?30°/, /\br ?2\b/]],
  ]) {
    const m = await inspect(key);
    pin(m, key);
    const layer = (await layersOf(key)).find((l) => l.id === "surface");
    if (!layer || layer.kind !== "surface") throw new Error(`${key}: no :surface layer`);
    const g = layer.geometry;
    const pt = (k) => { const p = surfacePoint(g, k); return [p.x, p.y]; };
    const surrounds = (points, [x, y]) => {
      const v = (points || "").trim().split(/[\s,]+/).map(Number);
      if (v.length < 6 || v.some((n) => !Number.isFinite(n))) return false;
      const xs = v.filter((_, i) => i % 2 === 0), ys = v.filter((_, i) => i % 2 === 1);
      return Math.min(...xs) < x && x < Math.max(...xs) && Math.min(...ys) < y && y < Math.max(...ys);
    };
    let t = null;
    for (let a = 0; a < 8; a++) {
      t = await hoverAt(key, ...pt(hov));
      if (t.show && t.hi.fill && t.hi.edge) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!t?.show) throw new Error(`${key}: no tooltip on hover ${JSON.stringify(t)}`);
    assertHoverRecipe(t.hi, key, true, false);
    for (const shape of [t.hi.fill, t.hi.edge]) {
      if (shape.tag !== "polygon" || !surrounds(shape.points, pt(hov))) {
        throw new Error(`${key}: hover ${shape.layer} is not a cell around the point ${pt(hov)}: ${shape.tag} ${shape.points}`);
      }
    }
    if (!new RegExp(`i\\s*${hovIJ[0]}\\s*j\\s*${hovIJ[1]}\\b`).test(t.text.replace(/\s+/g, " "))) {
      throw new Error(`${key}: tooltip ${JSON.stringify(t.text)} is not point (${hovIJ})`);
    }
    const flat = t.text.replace(/\s+/g, " ");
    for (const re of coords) {
      if (!re.test(flat)) throw new Error(`${key}: tooltip ${JSON.stringify(t.text)} does not match ${re}`);
    }
    if (coords.length) passed.push(`${key}/theta-r-format`);
    passed.push(`${key}/highlight`);
    for (const k of hidden) {
      // Off the figure first, and let the last tooltip and ring finish leaving.
      await hoverAt(key, 2, 2); await page.waitForTimeout(600);
      const h = await hoverAt(key, ...pt(k));
      const ring = [h.hi.fill, h.hi.edge, h.hi.plain].some((c) => c && !/masque-leave/.test(c.className ?? ""));
      if (h.show || ring) throw new Error(`${key}: masked point ${k} answers hover: ${JSON.stringify(h.text)}`);
    }
    if (hidden.length) passed.push(`${key}/masked-silent`);

    // Select point `sel` (kind_sweep may already have), check the wash, and leave it as found.
    const clickAt = (x, y) => page.evaluate(([k, ix, iy]) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const b = host.querySelector("img, canvas").getBoundingClientRect();
      const s = b.width / sr.querySelector("svg.masque-plain").viewBox.baseVal.width;
      const o = { bubbles: true, composed: true, cancelable: true, clientX: b.left + ix * s, clientY: b.top + iy * s, pointerId: 1, pointerType: "mouse", isPrimary: true };
      const surface = sr.querySelector(".surface");
      surface.dispatchEvent(new PointerEvent("pointermove", o));
      surface.dispatchEvent(new PointerEvent("pointerdown", o));
      surface.dispatchEvent(new PointerEvent("pointerup", o));
      surface.dispatchEvent(new MouseEvent("click", o));
    }, [key, x, y]);
    const wasSelected = (await inspect(key)).sel > 0;
    if (!wasSelected) await clickAt(...pt(sel));
    const ms = await inspect(key);
    const w = {
      fill: ms.kids.find((k) => k.layer === "fill" && k.kind === "closed"),
      edge: ms.kids.find((k) => k.layer === "edge" && k.kind === "closed"),
      plain: ms.kids.find((k) => k.layer === "plain" && k.kind === "closed"),
    };
    assertWash(w, key, false);
    if (!wasSelected) {
      if (!surrounds(w.edge?.points, pt(sel))) throw new Error(`${key}: selected cell ${w.edge?.points} is not around ${pt(sel)}`);
      await clickAt(...pt(sel)); // deselect again
    }
    passed.push(`${key}/selected`);

    if (backend === "cairo") {
      const px = await page.evaluate(([k, ps]) => {
        const span = document.querySelector(`#coords_${k}`);
        const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
        const img = host.querySelector("img");
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0);
        return ps.map(([x, y]) => [...ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)]);
      }, [key, [pt(hov), pt(sel)]]);
      for (const [i, c] of px.entries()) {
        if (c.every((v) => v > 225)) throw new Error(`${key}/on-drawn-mark: point ${[hov, sel][i]} reads background ${c}`);
      }
      passed.push(`${key}/on-drawn-mark`);
    } else {
      passed.push(`${key}/on-drawn-mark-skipped-webgl`);
    }
  }

  // Axis3 wheel zoom (#321): the limits readout is the same tooltip card as a hover, in the
  // figure's theme, shown while the wheel turns and gone once the zoom settles. Zooming back
  // out leaves the view as the other drivers found it.
  {
    const lightTip = await hoverAt("scatter", hx, hy);
    const view3 = (await layersOf("view3d")).find((l) => l.id === "view").geometry;
    const wheel3 = (deltaY) => page.evaluate(async ([k, ix, iy, dy]) => {
      const span = document.querySelector(`#coords_${k}`);
      const hosts = [...document.querySelectorAll(".ip-host")];
      const host = hosts.filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      host.scrollIntoView({ block: "center", inline: "nearest" });
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const b = host.querySelector("img, canvas").getBoundingClientRect();
      const s = b.width / sr.querySelector("svg.masque-plain").viewBox.baseVal.width;
      sr.querySelector(".surface").dispatchEvent(new WheelEvent("wheel", {
        bubbles: true, cancelable: true, clientX: b.left + ix * s, clientY: b.top + iy * s, deltaY: dy, ctrlKey: true,
      }));
      // Read in the same turn as the wheel: the readout hides 150 ms after the last notch, and
      // on a loaded software-GL page two animation frames can take longer than that.
      // The readout sits in the figure's bottom-left corner (#526), and no mark tooltip shows.
      const t = sr.querySelector(".masque-readout");
      const cs = getComputedStyle(t);
      const tb = t.getBoundingClientRect(), hb = sr.host.getBoundingClientRect();
      const during = {
        show: t.classList.contains("show"), text: t.innerText, bg: cs.backgroundColor, color: cs.color,
        left: tb.left - hb.left, bottom: hb.bottom - tb.bottom,
        tip: sr.querySelector(".masque-tip").classList.contains("show"),
      };
      await new Promise((res) => setTimeout(res, 600));   // past the wheel's idle settle
      return { during, after: t.classList.contains("show") };
    }, ["view3d", view3.x + view3.w / 2, view3.y + view3.h / 2, deltaY]);
    const r = await wheel3(-300);
    if (!r.during.show) throw new Error("view3d/zoom-readout: no limits readout while the wheel turns");
    if (!/x:\[/.test(r.during.text) || !/z:\[/.test(r.during.text)) throw new Error(`view3d/zoom-readout: readout does not show the x and z limits: ${JSON.stringify(r.during.text)}`);
    if (r.during.bg !== lightTip.bg || r.during.color !== lightTip.color) {
      throw new Error(`view3d/zoom-readout: readout theme ${r.during.bg}/${r.during.color} differs from the hover tooltip's ${lightTip.bg}/${lightTip.color}`);
    }
    if (!(Math.abs(r.during.left - 8) <= 2 && Math.abs(r.during.bottom - 8) <= 2)) {
      throw new Error(`view3d/zoom-readout: the readout is not in the figure's bottom-left corner: ${JSON.stringify(r.during)}`);
    }
    if (r.during.tip) throw new Error("view3d/zoom-readout: a mark tooltip shows while the view zooms");
    if (r.after) throw new Error("view3d/zoom-readout: the readout is still showing after the zoom settled");
    await wheel3(300);
    passed.push("view3d/zoom-readout");

    // #644: the pan handle's look (option C). A round box of its own, 4 px below the stack in
    // the same column, in the stack's colours, border, shadow and size; idle and full with the
    // stack; the 20% tint and the grabbing cursor while held.
    const PAN_IDLE = 0.6; // VB_IDLE_OPACITY in frontend/src/viewbuttons.ts
    const read3 = () => page.evaluate((k) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const stack = sr.querySelector(".masque-vb"), pan = sr.querySelector(".masque-vbp");
      if (!pan || pan.hidden) return null;
      const rgb = (css) => { const c = document.createElement("canvas").getContext("2d"); c.fillStyle = css; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
      const a = getComputedStyle(stack), b = getComputedStyle(pan), btn = pan.querySelector("button");
      const ra = stack.getBoundingClientRect(), rb = pan.getBoundingClientRect();
      return { show: pan.classList.contains("show"), opacity: Number(b.opacity), stackOpacity: Number(a.opacity),
        same: a.backgroundColor === b.backgroundColor && a.color === b.color && a.borderTopColor === b.borderTopColor && a.boxShadow === b.boxShadow,
        radius: parseFloat(b.borderTopLeftRadius), w: rb.width, h: rb.height, stackW: ra.width,
        gap: rb.top - ra.bottom, dx: rb.left - ra.left, icon: btn.querySelector("svg").getBoundingClientRect().width,
        cursor: getComputedStyle(btn).cursor, held: pan.classList.contains("held"),
        btnBg: rgb(getComputedStyle(btn).backgroundColor), bg: rgb(b.backgroundColor), ink: rgb(b.color),
        rect: { x: rb.left, y: rb.top, w: rb.width, h: rb.height } };
    }, "view3d");
    const g3c = await page.evaluate((k) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      host.scrollIntoView({ block: "center" });
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const b = host.querySelector("img, canvas").getBoundingClientRect();
      const s = b.width / sr.querySelector("svg.masque-plain").viewBox.baseVal.width;
      return { s, x: b.left, y: b.top };
    }, "view3d");
    await page.mouse.move(g3c.x + (view3.x + view3.w / 2) * g3c.s, g3c.y + (view3.y + view3.h / 2) * g3c.s);
    let h3 = null;
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 200));
      h3 = await read3();
      if (h3 && h3.show && Math.abs(h3.opacity - PAN_IDLE) < 0.01) break;
    }
    const fail3 = (m) => { throw new Error(`view3d/pan-handle-look: ${m} (${JSON.stringify(h3)})`); };
    if (!h3) fail3("no pan handle on the Axis3 view");
    if (!h3.show || Math.abs(h3.opacity - PAN_IDLE) >= 0.01 || Math.abs(h3.stackOpacity - PAN_IDLE) >= 0.01) fail3(`handle and stack not both at the idle ${PAN_IDLE} on the plot`);
    if (!h3.same) fail3("the handle's colours, border or shadow are not the stack's");
    if (Math.abs(h3.w - 26) > 0.5 || Math.abs(h3.h - 26) > 0.5 || Math.abs(h3.stackW - 26) > 0.5 || h3.icon !== 14) fail3("the handle is not a 24 px button with a 14 px icon in a 1 px border, as the stack's");
    if (!(h3.radius >= h3.h / 2)) fail3("the handle is not round");
    if (Math.abs(h3.gap - 4) > 0.5 || Math.abs(h3.dx) > 0.5) fail3("the handle is not 4 px below the stack in its column");
    if (h3.cursor !== "grab") fail3(`cursor ${h3.cursor} on the handle, not grab`);
    await page.mouse.move(h3.rect.x + h3.rect.w / 2, h3.rect.y + h3.rect.h / 2);
    await new Promise((r) => setTimeout(r, 300));
    await page.mouse.down();
    // The tint eases in over the stack's 100 ms; a WebGL page's busy main thread can start that
    // late, so give it up to 2 s to arrive.
    let press3 = null;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 100));
      h3 = await read3();
      press3 = [0, 1, 2].map((c) => h3.bg[c] * 0.8 + h3.ink[c] * 0.2);
      if ([0, 1, 2].every((c) => Math.abs(h3.btnBg[c] - press3[c]) <= 3)) break;
    }
    if (!h3.held || h3.opacity < 0.99 || h3.cursor !== "grabbing") fail3("held: not full, held, with the grabbing cursor");
    if (![0, 1, 2].every((c) => Math.abs(h3.btnBg[c] - press3[c]) <= 3)) fail3(`the held handle reads ${h3.btnBg}, not the 20% tint ${press3.map(Math.round)}`);
    await page.mouse.up();
    await page.mouse.move(1, 1);
    passed.push("view3d/pan-handle-look");
  }

  const IDLE = 0.6; // VB_IDLE_OPACITY in frontend/src/viewbuttons.ts, and the Clear button's
  // The Clear button (#681) on the `many` case: the box's state and its button's middle, and
  // the client px of the case's marks. `marks` reads the circles layer from the case's coords.
  const clrOf = (k) => page.evaluate((k) => {
    const span = document.querySelector(`#coords_${k}`);
    const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
    let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
    const box = sr.querySelector(".masque-clr");
    if (!box) return null;
    const cs = getComputedStyle(box), tip = getComputedStyle(sr.querySelector(".masque-tip"));
    const r = box.querySelector("button").getBoundingClientRect();
    return {
      show: box.classList.contains("show"), full: box.classList.contains("full"), text: box.textContent, opacity: Number(cs.opacity),
      bg: cs.backgroundColor, color: cs.color, border: cs.borderTopColor, radius: cs.borderTopLeftRadius,
      tipBg: tip.backgroundColor, tipColor: tip.color, tipBorder: tip.borderTopColor, corner: box.dataset.corner,
      x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height,
      picks: (document.querySelector(`#bond_${k}`)?.innerText.match(/ElementEvent\(/g) ?? []).length, coarse: matchMedia("(any-pointer: coarse)").matches,
    };
  }, k);
  const marksOf = (k) => page.evaluate((k) => {
    const span = document.querySelector(`#coords_${k}`);
    const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
    host.scrollIntoView({ block: "center", behavior: "instant" });
    let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
    const b = host.querySelector("img, canvas").getBoundingClientRect();
    const s = b.width / sr.querySelector("svg.masque-plain").viewBox.baseVal.width;
    const g = JSON.parse(span.textContent).find((l) => l.kind === "circles").geometry;
    const out = [];
    for (let i = 0; i + 2 < g.length; i += 3) out.push({ x: b.left + g[i] * s, y: b.top + g[i + 1] * s });
    return { marks: out, mid: { x: b.left + b.width / 2, y: b.top + b.height / 2 } };
  }, k);
  const untilClr = async (f, ms = 16000) => { const end = Date.now() + ms; let v; while (!(v = await f()) && Date.now() < end) await new Promise((r) => setTimeout(r, 200)); return v; };

  // #681: the Clear button's look and a real mouse press. Before the touch checks, as for the
  // view buttons. It wears the tooltip's colours and the view buttons' 4 px radius and idle
  // opacity, shows only while the plot holds picks, clears on a press and reads Undo.
  {
    const k = "many";
    const { marks, mid } = await marksOf(k);
    await page.mouse.move(mid.x, mid.y);
    await new Promise((r) => setTimeout(r, 300));
    let c = await clrOf(k);
    if (!c) throw new Error("many-clear-button: no .masque-clr");
    if (c.show) throw new Error(`many-clear-button: shown before any pick (${JSON.stringify(c)})`);
    await page.mouse.click(marks[0].x, marks[0].y);
    await page.mouse.click(marks[2].x, marks[2].y);
    await page.mouse.move(mid.x, mid.y + 2);
    c = await untilClr(async () => { const v = await clrOf(k); return v.show && v.picks === 2 && Math.abs(v.opacity - IDLE) < 0.01 ? v : null; });
    const st = await clrOf(k);
    const fail = (m) => { throw new Error(`many-clear-button: ${m} (${JSON.stringify(st)})`); };
    if (!c) fail(`two picks and the pointer on the plot did not show it at the idle ${IDLE}`);
    if (st.text !== "Clear") fail("does not read Clear");
    if (st.bg !== st.tipBg || st.color !== st.tipColor || st.border !== st.tipBorder) fail("colours are not the tooltip's");
    if (st.radius !== "4px") fail("radius is not 4 px");
    if (st.h !== 24) fail(`button ${st.h} px tall, want the view buttons' 24`);
    await page.mouse.click(st.x, st.y);
    if (!(await untilClr(async () => { const v = await clrOf(k); return v.picks === 0 && v.text === "Undo" && v.full ? v : null; }))) fail("a press did not clear the picks and read Undo");
    await page.mouse.click(st.x, st.y);
    if (!(await untilClr(async () => { const v = await clrOf(k); return v.picks === 2 && v.text === "Clear" ? v : null; }))) fail("Undo did not put the two picks back");
    await page.keyboard.press("Escape");
    if (!(await untilClr(async () => (await clrOf(k)).picks === 0))) fail("Escape after Undo did not clear");
    await page.mouse.move(1, 1);
    passed.push("many/clear-button-look", "many/clear-button-press", "many/clear-button-undo");
  }
  // #681 beside the view buttons: on `marquee` (view buttons on the right axis, a legend in the
  // left axis's top-right corner) each axis's Clear button stays inside its axis, clear of the
  // view buttons and the legend, and the right one sits level with the stack's top, PAN_GAP (4 px)
  // to its left.
  {
    const k = "marquee";
    await marksOf(k); // scrolls the case into view
    const marks = await page.evaluate((k) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const b = host.querySelector("img, canvas").getBoundingClientRect();
      const s = b.width / sr.querySelector("svg.masque-plain").viewBox.baseVal.width;
      const ls = JSON.parse(span.textContent);
      return ls.filter((l) => l.kind === "circles").map((l) => ({ axis: l.axis, x: b.left + l.geometry[0] * s, y: b.top + l.geometry[1] * s, vp: ls.find((v) => v.kind === "view")?.axis }));
    }, k);
    const look = () => page.evaluate((k) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const r = (el) => { const q = el.getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; };
      const vb = sr.querySelector(".masque-vb");
      return { clr: [...sr.querySelectorAll(".masque-clr")].map((e) => ({ axis: e.dataset.axis, corner: e.dataset.corner, show: e.classList.contains("show"), ...r(e) })), vb: vb ? r(vb) : null };
    }, k);
    const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const fail = (m, st) => { throw new Error(`marquee-clear-placement: ${m} (${JSON.stringify(st)})`); };
    for (const p of marks) {
      await page.mouse.click(p.x, p.y);
      await page.mouse.move(p.x + 3, p.y - 30);
      const st = await untilClr(async () => { const v = await look(); return v.clr.find((c) => c.axis === p.axis)?.show ? v : null; });
      if (!st) fail(`no Clear button showed on ${p.axis} after a pick`, await look());
      const c = st.clr.find((x) => x.axis === p.axis);
      if (st.vb && overlap(c, st.vb)) fail(`${p.axis}'s button overlaps the view buttons`, st);
      // The left axis's legend holds its top-right corner.
      if (p.axis !== p.vp && c.corner === "tr") fail(`${p.axis}'s button took the legend's corner`, st);
      if (p.axis === p.vp && st.vb) {
        if (Math.abs(c.y - st.vb.y) > 1) fail("not level with the stack's top", st);
        if (Math.abs(st.vb.x - (c.x + c.w) - 4) > 1.5) fail("not PAN_GAP to the stack's left", st);
      }
      await page.keyboard.press("Escape");
    }
    await page.mouse.move(1, 1);
    passed.push("marquee/clear-button-beside-view-buttons");
  }

  // #525: the corner view buttons' look. Before the touch checks: CDP touch emulation leaves
  // `(hover: hover)` false on this page even once it is turned off, so the hover tint would
  // never apply after it. ("Visual language (settled)"). Hovered by the real
  // mouse on a light figure (`view`) and a dark one whose legend takes the top-right corner
  // (`view_dark`): the box wears the tooltip's background, text and border colours, light or
  // dark after the figure; 4 px radius; 24 px buttons with 14 px icons at stroke 1.75; the
  // tooltip's fade; reset out until the view moves; the idle opacity on the plot, full on the
  // box with a tint on the button under the pointer; the pixels on screen are the box's.
  for (const [key, corner, dark] of [["view", "tr", false], ["view_dark", "tl", true]]) {
    const vp = await page.evaluate((k) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      host.scrollIntoView({ block: "center" });
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const b = host.querySelector("img, canvas").getBoundingClientRect();
      const s = b.width / sr.querySelector("svg.masque-plain").viewBox.baseVal.width;
      const g = JSON.parse(span.textContent).find((l) => l.kind === "view").geometry;
      return { x: b.left + g.x * s, y: b.top + g.y * s, w: g.w * s, h: g.h * s };
    }, key);
    await page.mouse.move(vp.x + vp.w / 2, vp.y + vp.h / 2);
    // Read once the fade in has ended (a busy WebGL page can start it late), for up to 3 s.
    let st = null;
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 200));
      st = await page.evaluate((k) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const box = sr.querySelector(".masque-vb");
      const tip = getComputedStyle(sr.querySelector(".masque-tip"));
      const cs = getComputedStyle(box);
      const plus = box.querySelector(".masque-vb-in");
      const svg = plus.querySelector("svg");
      const r = box.getBoundingClientRect();
      return {
        corner: box.dataset.corner, show: box.classList.contains("show"), opacity: Number(cs.opacity),
        bg: cs.backgroundColor, color: cs.color, border: cs.borderTopColor, radius: cs.borderTopLeftRadius,
        shadow: cs.boxShadow, transition: cs.transitionProperty + " " + cs.transitionDuration,
        tipBg: tip.backgroundColor, tipColor: tip.color, tipBorder: tip.borderTopColor, tipShadow: tip.boxShadow,
        btn: [plus.getBoundingClientRect().width, plus.getBoundingClientRect().height], icon: svg.getBoundingClientRect().width,
        stroke: svg.getAttribute("stroke-width"), divider: getComputedStyle(box.querySelector(".masque-vb-out")).borderTopColor,
        reset: getComputedStyle(box.querySelector(".masque-vb-reset")).display,
        // Each shown button's icon sits in its own button's middle, not stacked in the first.
        centred: [...box.querySelectorAll("button")].filter((b) => getComputedStyle(b).display !== "none").every((b) => {
          const a = b.getBoundingClientRect(), i = b.querySelector("svg").getBoundingClientRect();
          return Math.abs(a.x + a.width / 2 - (i.x + i.width / 2)) <= 1 && Math.abs(a.y + a.height / 2 - (i.y + i.height / 2)) <= 1;
        }),
        rect: { x: r.left, y: r.top, w: r.width, h: r.height },
      };
      }, key);
      if (st.show && Math.abs(st.opacity - IDLE) < 0.01) break;
    }
    const fail = (m) => { throw new Error(`${key}-view-buttons: ${m} (${JSON.stringify(st)})`); };
    // The pointer on the plot, not on the box: the box rests at the idle opacity.
    if (!st.show || Math.abs(st.opacity - IDLE) >= 0.01) fail(`hover on the plot did not show the box at the idle ${IDLE}`);
    if (st.corner !== corner) fail(`corner ${st.corner}, expected ${corner}`);
    if (st.bg !== st.tipBg || st.color !== st.tipColor || st.border !== st.tipBorder || st.divider !== st.tipBorder) fail("box colours are not the tooltip's");
    if (st.shadow !== st.tipShadow) fail("box shadow is not the tooltip's");
    if (st.radius !== "4px") fail("radius is not 4 px");
    if (st.btn[0] !== 24 || st.btn[1] !== 24 || st.icon !== 14 || st.stroke !== "1.75") fail("button, icon or stroke size is off");
    if (!/opacity 0\.1s/.test(st.transition)) fail("the box does not fade over the tooltip's 100 ms");
    if (st.reset !== "none") fail("reset shows before the view has moved");
    if (!st.centred) fail("an icon is not in the middle of its button");
    // 0..1 lightness: the L of an lch() colour, else the luminance of an rgb() one.
    const lum = (c) => { const v = c.match(/[\d.]+/g).map(Number); return c.startsWith("lch") ? v[0] / 100 : (0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]) / 255; };
    if (dark ? !(lum(st.bg) < 0.3) : !(lum(st.bg) > 0.8)) fail(`a ${dark ? "dark" : "light"} figure's box is not ${dark ? "dark" : "light"}`);
    // The pointer on the box: full opacity, and the button under it (zoom out) takes the tint,
    // 12% of the text colour into the box colour; zoom in keeps the box colour.
    await page.mouse.move(st.rect.x + st.rect.w / 2, st.rect.y + st.rect.h * 0.75); // the lower button of two: zoom out
    let on = null;
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 200));
      on = await page.evaluate((k) => {
        const span = document.querySelector(`#coords_${k}`);
        const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
        let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
        const box = sr.querySelector(".masque-vb");
        const rgb = (css) => { const c = document.createElement("canvas").getContext("2d"); c.fillStyle = css; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
        const cs = getComputedStyle(box);
        return { opacity: Number(cs.opacity), out: rgb(getComputedStyle(box.querySelector(".masque-vb-out")).backgroundColor),
          in: getComputedStyle(box.querySelector(".masque-vb-in")).backgroundColor, bg: rgb(cs.backgroundColor), ink: rgb(cs.color) };
      }, key);
      if (on.opacity >= 0.99 && on.out[3] === 255) break;
    }
    if (on.opacity < 0.99) fail(`the box stayed at ${on.opacity} with the pointer on it`);
    const tint = [0, 1, 2].map((c) => on.bg[c] * 0.88 + on.ink[c] * 0.12);
    if (![0, 1, 2].every((c) => Math.abs(on.out[c] - tint[c]) <= 3)) fail(`the hovered button reads ${on.out}, not the 12% tint ${tint.map(Math.round)}`);
    if (on.in !== "rgba(0, 0, 0, 0)") fail(`a button not under the pointer is tinted (${on.in})`);
    // On screen: a spot inside the box, between the icon and the edge, reads the box's colour.
    const png = PNG.sync.read(await page.screenshot({ clip: { x: st.rect.x + 3, y: st.rect.y + 3, width: 2, height: 2 } }));
    // The browser resolves the box's colour (lch or rgb) to sRGB through a canvas.
    const want = await page.evaluate((css) => {
      const c = document.createElement("canvas").getContext("2d");
      c.fillStyle = css; c.fillRect(0, 0, 1, 1);
      return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    }, st.bg);
    if (![0, 1, 2].every((c) => Math.abs(png.data[c] - want[c]) <= 12)) fail(`screen reads ${[...png.data.slice(0, 3)]} inside the box, not ${want}`);
    // Held down, zoom out takes the 20% tint; released, it zooms out (reset joins), never a pan
    // of the plot under it. Reset then takes the view home for the checks after this one.
    const vb = (fn) => page.evaluate(([k, f]) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const box = sr.querySelector(".masque-vb");
      const rgb = (css) => { const c = document.createElement("canvas").getContext("2d"); c.fillStyle = css; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
      return new Function("box", "rgb", `return (${f})(box, rgb)`)(box, rgb);
    }, [key, fn.toString()]);
    await page.mouse.down();
    // As for the pan handle below: allow up to 2 s for the tint on a busy WebGL page.
    const press = [0, 1, 2].map((c) => on.bg[c] * 0.8 + on.ink[c] * 0.2);
    let pressed = null;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 100));
      pressed = await vb((box, rgb) => rgb(getComputedStyle(box.querySelector(".masque-vb-out")).backgroundColor));
      if ([0, 1, 2].every((c) => Math.abs(pressed[c] - press[c]) <= 3)) break;
    }
    if (![0, 1, 2].every((c) => Math.abs(pressed[c] - press[c]) <= 3)) fail(`the pressed button reads ${pressed}, not the 20% tint ${press.map(Math.round)}`);
    await page.mouse.up();
    const waitMoved = async (want) => {
      for (let i = 0; i < 50; i++) {
        if (await vb((box) => box.classList.contains("moved")) === want) return;
        await new Promise((r) => setTimeout(r, 200));
      }
      fail(want ? "zoom out did not move the view (reset never joined)" : "reset did not take the view home");
    };
    await waitMoved(true);
    const reset = await vb((box) => { const r = box.querySelector(".masque-vb-reset").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.click(reset.x, reset.y);
    await waitMoved(false);
    await page.mouse.move(1, 1);
    passed.push(`${key}/view-buttons-look`);
  }

  // Touch on drag plots (#530, #537), through CDP touch emulation so the browser itself decides
  // what scrolls. One finger on a view scrolls the page and shows the two-finger hint; two
  // fingers pinch-zoom a pan view (limits readout in the corner, settled on lift) and orbit an
  // Axis3; a finger takes a threshold line and an ROI grip by their finger-sized grab areas and
  // the page holds still, while a finger elsewhere on that plot scrolls it. `at` stamps each
  // event with the finger's own time, or a busy WebGL page reads a quick swipe as a hold.
  {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    const touch = (type, pts, at) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })), ...(at ? { timestamp: at / 1000 } : {}) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (f, ms = 3000) => { const end = Date.now() + ms; let v; while (!(v = await f()) && Date.now() < end) await wait(100); return v; };
    const ui = (key, center = false) => page.evaluate(([k, center]) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      if (center) host.scrollIntoView({ block: "center", behavior: "instant" });
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const b = host.querySelector("img, canvas").getBoundingClientRect();
      const note = sr.querySelector(".masque-note"), ro = sr.querySelector(".masque-readout");
      return {
        left: b.left, top: b.top, s: b.width / sr.querySelector("svg.masque-plain").viewBox.baseVal.width,
        note: note.classList.contains("show") ? note.innerText : "", readout: ro.classList.contains("show") ? ro.innerText : "",
        photo: host.dataset.masquePhoto ?? "", touchAction: sr.querySelector(".surface").style.touchAction,
        out: document.querySelector(`#out_${k}`)?.innerText ?? "", scrollY: window.scrollY,
      };
    }, [key, center]);
    const resetView = (key) => page.evaluate((k) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      // The `0` key belongs to the view's keyboard stop, not the surface.
      const s = sr.querySelector(".drag-stop-view");
      s.focus();
      s.dispatchEvent(new KeyboardEvent("keydown", { key: "0", bubbles: true, cancelable: true }));
      s.blur();
    }, key).then(async () => {
      // Later legs expect the view where it started: wait for its reset button to leave.
      const moved = () => page.evaluate((k) => {
        const span = document.querySelector(`#coords_${k}`);
        const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
        let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
        return sr.querySelector(".masque-vb.moved") !== null;
      }, key);
      if (!(await until(async () => !(await moved())))) throw new Error(`touch/${key}: the 0 key did not reset the view`);
    });
    // A one-finger swipe up from (x, y); returns how far the page moved, then puts it back.
    const swipe = async (x, y, dy = 120) => {
      const y0 = await page.evaluate(() => window.scrollY);
      const t0 = Date.now();
      await touch("touchStart", [[x, y]], t0);
      for (let i = 1; i <= 8; i++) await touch("touchMove", [[x, y - dy * i / 8]], t0 + 16 * i);
      await touch("touchEnd", [], Math.max(t0 + 16 * 9, Date.now()));
      let y1 = y0;
      await until(async () => Math.abs((y1 = await page.evaluate(() => window.scrollY)) - y0) >= 20);
      for (let last = NaN, n = 0; n < 40; n++) { await wait(150); const yy = await page.evaluate(() => window.scrollY); if (yy === last) break; last = yy; }
      await page.evaluate((yy) => window.scrollTo(window.scrollX, yy), y0);
      await wait(200);
      return y1 - y0;
    };
    // One finger pressing at (x, y) and dragging by (dx, dy), slowly enough to be a drag.
    const fingerDrag = async (x, y, dx, dy) => {
      const t0 = Date.now();
      await touch("touchStart", [[x, y]], t0);
      for (let i = 1; i <= 8; i++) { await touch("touchMove", [[x + dx * i / 8, y + dy * i / 8]], t0 + 40 * i); await wait(40); }
      await touch("touchEnd", [], t0 + 40 * 9);
    };
    await page.mouse.move(1, 1);

    // A pan view: one finger scrolls the page and shows the hint, the view stays put.
    {
      let u = await ui("view", true);
      await wait(300);
      u = await ui("view");
      if (u.touchAction !== "pan-x pan-y") throw new Error(`touch/view-touch-action: ${u.touchAction}`);
      const g = (await layersOf("view")).find((l) => l.id === "view").geometry;
      const cx = u.left + (g.x + g.w / 2) * u.s, cy = u.top + (g.y + g.h / 2) * u.s;
      // Diagnostics for a failure: what the surface's touch listeners saw, and what is under the finger.
      await page.evaluate((k) => {
        const span = document.querySelector(`#coords_${k}`);
        const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
        let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
        window.__touchSeen = [];
        for (const t of ["touchstart", "touchmove", "touchend"]) sr.querySelector(".surface").addEventListener(t, (e) => window.__touchSeen.push(`${t}:${e.touches.length}:${e.cancelable}`), { passive: true });
        // The hint shows for 1.5 s. On a busy WebGL page each CDP touch waits on the page, so the
        // swipe itself can outlast it: record every note it showed instead of reading it after.
        const note = sr.querySelector(".masque-note");
        window.__notes = [];
        new MutationObserver(() => { if (note.classList.contains("show")) window.__notes.push(note.textContent); })
          .observe(note, { attributes: true, childList: true, characterData: true, subtree: true });
      }, "view");
      const under = await page.evaluate(([x, y]) => {
        let el = document.elementFromPoint(x, y), out = [];
        while (el?.shadowRoot) { const inner = el.shadowRoot.elementFromPoint(x, y); if (!inner || inner === el) break; el = inner; }
        for (let n = el; n && out.length < 4; n = n.parentNode instanceof ShadowRoot ? n.parentNode.host : n.parentElement) out.push(`${n.tagName}.${n.className?.baseVal ?? n.className}`);
        return out.join(" < ");
      }, [cx, cy]);
      const moved = await swipe(cx, cy);
      if (Math.abs(moved) < 20) throw new Error(`touch/view-one-finger-scrolls: the page moved ${moved}px`);
      const after = await ui("view");
      if (after.photo) throw new Error(`touch/view-one-finger-scrolls: one finger moved the view (${after.photo})`);
      passed.push("touch/view-one-finger-scrolls");
      const notes = await page.evaluate(() => window.__notes ?? []);
      if (!notes.some((t) => /two fingers/i.test(t))) {
        const seen = await page.evaluate(() => (window.__touchSeen ?? []).slice(0, 6).join(" "));
        throw new Error(`touch/view-hint: no "Use two fingers" note (notes: ${JSON.stringify(notes)}; under the finger: ${under}; surface saw: ${seen}; finger at ${cx},${cy}, view ${JSON.stringify(g)}, s ${u.s})`);
      }
      passed.push("touch/view-hint");

      // Two fingers spread apart: the view zooms in about their midpoint, the readout sits in the
      // corner while they move, and lifting settles it.
      u = await ui("view");
      const t0 = Date.now();
      await touch("touchStart", [[cx - 40, cy]], t0);
      await touch("touchStart", [[cx - 40, cy], [cx + 40, cy]], t0 + 20);
      for (let i = 1; i <= 8; i++) { await touch("touchMove", [[cx - 40 - 40 * i / 8, cy], [cx + 40 + 40 * i / 8, cy]], t0 + 20 + 40 * i); await wait(40); }
      const mid = await ui("view");
      await touch("touchEnd", [], t0 + 400);
      if (Math.abs(mid.scrollY - u.scrollY) > 1) throw new Error(`touch/view-pinch: the page scrolled ${mid.scrollY - u.scrollY}px during a pinch`);
      const m = /x:\[\s*([-\d.]+),\s*([-\d.]+)\]/.exec(mid.readout);
      if (!m) throw new Error(`touch/view-pinch: no limits readout during the pinch (${JSON.stringify(mid.readout)}, note ${JSON.stringify(mid.note)})`);
      const span = Number(m[2]) - Number(m[1]);
      if (!(span > 2 && span < 6)) throw new Error(`touch/view-pinch: a 2x spread should show about half of the x range (8), got ${mid.readout}`);
      if (!(await until(async () => !(await ui("view")).readout))) throw new Error("touch/view-pinch: the readout is still up after the fingers lifted");
      passed.push("touch/view-pinch-zooms", "touch/view-pinch-readout");
      await resetView("view");
      await wait(800);
    }

    // An Axis3: two fingers moving together turn it.
    {
      await ui("view3d", true);
      await wait(300);
      const u = await ui("view3d");
      const g = (await layersOf("view3d")).find((l) => l.id === "view").geometry;
      const cx = u.left + (g.x + g.w / 2) * u.s, cy = u.top + (g.y + g.h / 2) * u.s;
      const t0 = Date.now();
      await touch("touchStart", [[cx - 30, cy]], t0);
      await touch("touchStart", [[cx - 30, cy], [cx + 30, cy]], t0 + 20);
      for (let i = 1; i <= 8; i++) { await touch("touchMove", [[cx - 30 + 60 * i / 8, cy], [cx + 30 + 60 * i / 8, cy]], t0 + 20 + 40 * i); await wait(40); }
      const mid = await ui("view3d");
      await touch("touchEnd", [], t0 + 400);
      if (!/az=/.test(mid.readout)) throw new Error(`touch/view3d-two-finger-orbit: no az/el readout (${JSON.stringify(mid.readout)})`);
      if (Math.abs(mid.scrollY - u.scrollY) > 1) throw new Error("touch/view3d-two-finger-orbit: the page scrolled");
      if (!(await until(async () => !(await ui("view3d")).readout))) throw new Error("touch/view3d-two-finger-orbit: the readout is still up after lift");
      passed.push("touch/view3d-two-finger-orbit");
      await resetView("view3d");
      await wait(800);
    }

    // A threshold line: a finger 12 CSS px off it (past a mouse's reach) drags it, and the page
    // holds still; a finger far from it scrolls the page.
    {
      await ui("threshold", true);
      await wait(300);
      const u = await ui("threshold");
      if (u.touchAction !== "pan-x pan-y") throw new Error(`touch/threshold-touch-action: ${u.touchAction}`);
      const g = (await layersOf("threshold")).find((l) => l.id === "threshold").geometry;
      const lx = u.left + (g.span[0] + g.span[1]) / 2 * u.s, ly = u.top + g.pos * u.s;
      await fingerDrag(lx, ly + 12, 0, 30);
      const after = await until(async () => { const a = await ui("threshold"); return a.out !== u.out ? a : null; }, 6000);
      if (!after) throw new Error(`touch/threshold-grab: the line didn't move (${u.out})`);
      if (Math.abs(after.scrollY - u.scrollY) > 1) throw new Error(`touch/threshold-grab: the page scrolled ${after.scrollY - u.scrollY}px under the finger`);
      passed.push("touch/threshold-grab");
      await fingerDrag(lx, ly + 42, 0, -30); // put it back for later drivers
      await wait(600);
      const far = await swipe(lx, ly - 50);
      if (Math.abs(far) < 20) throw new Error(`touch/threshold-elsewhere-scrolls: the page moved ${far}px`);
      passed.push("touch/threshold-elsewhere-scrolls");
    }

    // An ROI corner: a finger 19 CSS px outside the box, past a mouse's grip square, resizes it.
    {
      await ui("roi_bounds", true);
      await wait(300);
      const u = await ui("roi_bounds");
      const g = (await layersOf("roi_bounds")).find((l) => l.id === "roi").geometry;
      const x = u.left + g.x * u.s - 19, y = u.top + g.y * u.s;
      await fingerDrag(x, y, -20, 0);
      const after = await until(async () => { const a = await ui("roi_bounds"); return a.out !== u.out ? a : null; }, 6000);
      if (!after) throw new Error(`touch/roi-grip-grab: the box didn't change (${u.out})`);
      if (Math.abs(after.scrollY - u.scrollY) > 1) throw new Error("touch/roi-grip-grab: the page scrolled under the finger");
      passed.push("touch/roi-grip-grab");
      await fingerDrag(x - 20, y, 20, 0);
      await wait(600);
    }
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await cdp.detach();
  }

  // The axis readout's cursor-following tooltip: the caret apex sits on the pointer, both in
  // open space and where the box clamps at the right edge (the caret then moves along the box).
  // The box may extend past the figure and clamps at the window's edge instead, so the
  // right-edge case scrolls the figure into view and slides its cell right until the pointer
  // is 40px from that edge.
  // The bottom flip (.flip-y) leaves this horizontal apex unchanged; overlay.test.ts pins it. Before, it sat a fixed 14px into a box offset
  // 10px from the pointer, so it pointed beside the crosshair cursor.
  // Park the real mouse off the figures: the scroll and slide below make the browser re-hit-test
  // it, and a real pointer left over a figure would leave it and hide the tooltip.
  await page.mouse.move(1, 1);
  for (const [fx, fy, where] of [[0.15, 0.25, "open"], [0.8, 0.25, "right-edge"]]) {
    const r = await page.evaluate(async ([fx, fy]) => {
      const span = document.querySelector("#coords_axis");
      const hosts = [...document.querySelectorAll(".ip-host")];
      const host = hosts.filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      // On screen: a box whose pointer is outside the window is placed unclamped (hover.ts).
      host.scrollIntoView({ block: "center", behavior: "instant" });
      // Let the scroll and the browser's own pointer update after it settle before hovering.
      await new Promise((res) => setTimeout(res, 300));
      const cell = host.closest("pluto-cell");
      cell.style.transform = "";
      let b = host.querySelector("img, canvas").getBoundingClientRect();
      if (fx > 0.5) {
        const want = document.documentElement.clientWidth - 40;
        cell.style.transform = `translateX(${want - (b.left + fx * b.width)}px)`;
        b = host.querySelector("img, canvas").getBoundingClientRect();
        if (Math.abs(b.left + fx * b.width - want) > 1) throw new Error(`axis/caret-right-edge: the slide did not move the figure (pointer at ${b.left + fx * b.width}, want ${want})`);
      }
      const x = b.left + fx * b.width, y = b.top + fy * b.height;
      sr.querySelector(".surface").dispatchEvent(new PointerEvent("pointermove", {
        bubbles: true, composed: true, cancelable: true, clientX: x, clientY: y,
        pointerId: 1, pointerType: "mouse", isPrimary: true,
      }));
      // A move inside the frame of the previous one is queued for the next animation frame
      // (hover.ts's onMove), so read the tooltip after that frame has run.
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      const t = sr.querySelector(".masque-tip");
      const tipRect = t.getBoundingClientRect();
      const before = getComputedStyle(t, "::before");
      const apexX = tipRect.left + parseFloat(getComputedStyle(t).borderLeftWidth)
        + parseFloat(before.left) + parseFloat(before.borderLeftWidth);
      cell.style.transform = "";
      return { show: t.classList.contains("show"), text: t.innerText, apexX, x, shifted: tipRect.left > x - 14 + 1 || tipRect.left < x - 14 - 1 };
    }, [fx, fy]);
    if (!r.show) throw new Error(`axis/caret-${where}: no tooltip at ${fx},${fy}`);
    assertCaretAtAnchor(r.apexX, r.x, `axis/caret-${where}`);
    if (where === "right-edge" && !r.shifted) throw new Error("axis/caret-right-edge: the box did not clamp, so this case tests nothing");
  }
  passed.push("readout-caret-on-pointer");

  // Touch (#529): a real tap through CDP touch emulation, so the browser itself sends
  // down/up/leave/click with pointerType "touch". The tap picks the mark and its tooltip stays
  // up after the finger lifts; a tap on empty space, or a scroll that moves the plot, takes it
  // down. On the axis readout a held finger scrubs: the readout follows it and the page holds still.
  {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    // `at` (ms since epoch) stamps the event with the time the finger did it. Without it CDP
    // stamps dispatch time, and the overlay's non-passive touchmove listener makes each dispatch
    // wait on the page: on a busy WebGL page a quick swipe then reads as a finger held still.
    const touch = (type, pts, at) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1 })), ...(at ? { timestamp: at / 1000 } : {}) });
    const tapAt = async (x, y) => { await touch("touchStart", [[x, y]]); await touch("touchEnd", []); await new Promise((r) => setTimeout(r, 250)); };
    // Client px of image px (ix, iy), or of a fraction of the figure when frac is set.
    const clientOf = (key, ix, iy, frac = false) => page.evaluate(([k, ix, iy, frac]) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const b = host.querySelector("img, canvas").getBoundingClientRect();
      const s = b.width / sr.querySelector("svg.masque-plain").viewBox.baseVal.width;
      return frac ? { x: b.left + ix * b.width, y: b.top + iy * b.height } : { x: b.left + ix * s, y: b.top + iy * s };
    }, [key, ix, iy, frac]);
    const tipOf = (key) => page.evaluate((k) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      let sr = null; host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const t = sr.querySelector(".masque-tip");
      return { show: t.classList.contains("show"), text: t.innerText, out: document.querySelector(`#out_${k}`)?.innerText ?? "" };
    }, key);
    const center = (key) => page.evaluate((k) => {
      const span = document.querySelector(`#coords_${k}`);
      const host = [...document.querySelectorAll(".ip-host")].filter((h) => (h.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1);
      host.scrollIntoView({ block: "center", behavior: "instant" });
    }, key);
    // A busy WebGL page can take several frames to apply a scroll or run its scroll event,
    // so poll rather than read once.
    const until = async (f, ms = 3000) => { const end = Date.now() + ms; let v; while (!(v = await f()) && Date.now() < end) await new Promise((r) => setTimeout(r, 100)); return v; };
    await page.mouse.move(1, 1);
    await page.evaluate(() => { window.__tapClicks = 0; window.addEventListener("click", () => window.__tapClicks++, { capture: true }); });
    await center("scatter");
    await new Promise((r) => setTimeout(r, 300));
    const before = await tipOf("scatter");
    let p = await clientOf("scatter", hx, hy);
    await tapAt(p.x, p.y);
    let t = await tipOf("scatter");
    if (!t.show || !/alpha/i.test(t.text)) throw new Error(`touch/tap-tooltip: ${JSON.stringify(t)}`);
    // The same 16 s kind_sweep's waitChange gives a WebGL round trip.
    for (let a = 0; a < 80 && t.out === before.out; a++) { await new Promise((r) => setTimeout(r, 200)); t = await tipOf("scatter"); }
    if (t.out === before.out) {
      const clicked = await page.evaluate(() => window.__tapClicks ?? 0);
      throw new Error(`touch/tap-picks: bond did not change in 16 s (${t.out}); clicks that reached the page: ${clicked}`);
    }
    if (!(await tipOf("scatter")).show) throw new Error("touch/tap-tooltip: gone after the bond round-trip");
    passed.push("touch/tap-tooltip", "touch/tap-picks");
    const empty = await clientOf("scatter", 0.98, 0.98, true);
    await tapAt(empty.x, empty.y);
    if ((await tipOf("scatter")).show) throw new Error("touch/tap-elsewhere: tooltip still up");
    passed.push("touch/tap-elsewhere-clears");
    p = await clientOf("scatter", hx, hy);
    await tapAt(p.x, p.y);
    if (!(await tipOf("scatter")).show) throw new Error("touch/scroll: no tooltip to start from");
    await page.evaluate(() => window.scrollBy(0, 120));
    if (!(await until(async () => !(await tipOf("scatter")).show))) throw new Error("touch/scroll: tooltip survived a scroll that moved the plot");
    passed.push("touch/scroll-clears");

    await center("axis");
    await new Promise((r) => setTimeout(r, 300));
    const a0 = await clientOf("axis", 0.3, 0.4, true), a1 = await clientOf("axis", 0.6, 0.4, true);
    await tapAt(a0.x, a0.y);
    const r0 = await tipOf("axis");
    if (!r0.show || !r0.text) throw new Error(`touch/readout-tap: ${JSON.stringify(r0)}`);
    passed.push("touch/readout-tap");
    // Before the swipe control: a fling still running would make the page take the touch.
    // Each touchmove's cancelable/defaultPrevented goes into a failure, to say which side broke.
    await page.evaluate(() => { window.__tm = []; window.addEventListener("touchmove", (e) => window.__tm.push([e.cancelable, e.defaultPrevented]), { passive: true }); });
    const t0 = Date.now();
    await touch("touchStart", [[a0.x, a0.y]], t0);
    await new Promise((r) => setTimeout(r, 500));
    const y0 = await page.evaluate(() => window.scrollY);
    for (let i = 1; i <= 8; i++) {
      await touch("touchMove", [[a0.x + (a1.x - a0.x) * i / 8, a0.y + 30 * i / 8]], t0 + 500 + 30 * i);
      await new Promise((r) => setTimeout(r, 30));
    }
    const mid = await tipOf("axis");
    const y1 = await page.evaluate(() => window.scrollY);
    await touch("touchEnd", []);
    await new Promise((r) => setTimeout(r, 250));
    const end = await tipOf("axis");
    const tm = await page.evaluate(() => JSON.stringify(window.__tm.slice(0, 2)));
    const why = `scrollY ${y0} -> ${y1}; first touchmoves [cancelable, defaultPrevented] ${tm}`;
    if (!mid.show || mid.text === r0.text) throw new Error(`touch/hold-scrub: readout did not follow (${r0.text} -> ${mid.text}, show ${mid.show}; ${why})`);
    if (Math.abs(y1 - y0) > 1) throw new Error(`touch/hold-scrub: page scrolled ${y1 - y0}px during the scrub (${why})`);
    if (!end.show) throw new Error("touch/hold-scrub: readout gone after lift");
    passed.push("touch/hold-scrub");
    // Control: a plain swipe on the plot scrolls the page, so the hold check above tested the
    // hold and not a page that never scrolls.
    const hitAt = (x, y) => page.evaluate(([x, y]) => {
      let el = document.elementFromPoint(x, y), out = [];
      while (el?.shadowRoot) { const inner = el.shadowRoot.elementFromPoint(x, y); if (!inner || inner === el) break; el = inner; }
      for (let n = el; n && out.length < 4; n = n.parentNode instanceof ShadowRoot ? n.parentNode.host : n.parentElement) out.push(`${n.tagName}.${n.className?.baseVal ?? n.className}`);
      return out.join(" < ");
    }, [x, y]);
    const under = await hitAt(a0.x, a0.y);
    const swipe = async () => {
      const y0 = await page.evaluate(() => window.scrollY);
      const t0 = Date.now();
      await touch("touchStart", [[a0.x, a0.y]], t0);
      for (let i = 1; i <= 8; i++) await touch("touchMove", [[a0.x, a0.y - 120 * i / 8]], t0 + 16 * i);
      await touch("touchEnd", [], t0 + 16 * 9);
      let y1 = y0;
      await until(async () => Math.abs((y1 = await page.evaluate(() => window.scrollY)) - y0) >= 20);
      // A quick swipe flings: wait for the page to stop, then put it back.
      for (let last = NaN, n = 0; n < 40; n++) {
        await new Promise((r) => setTimeout(r, 150));
        const y = await page.evaluate(() => window.scrollY);
        if (y === last) break;
        last = y;
      }
      const moved = y1 - y0;
      await page.evaluate((y) => window.scrollTo(window.scrollX, y), y0);
      await new Promise((r) => setTimeout(r, 200));
      return moved;
    };
    const moved = await swipe();
    if (Math.abs(moved) < 20) {
      // Diagnose: is it the plot, or does the page not scroll for a finger anywhere?
      await page.evaluate(() => { window.__tmPrev = []; window.addEventListener("touchmove", (e) => window.__tmPrev.push([e.defaultPrevented, e.cancelable, e.composedPath()[0]?.className ?? e.target?.tagName]), { passive: true }); });
      const m0 = await page.evaluate(() => window.scrollY);
      await touch("touchStart", [[5, a0.y]]);
      for (let i = 1; i <= 8; i++) { await touch("touchMove", [[5, a0.y - 120 * i / 8]]); await new Promise((r) => setTimeout(r, 16)); }
      await touch("touchEnd", []);
      await new Promise((r) => setTimeout(r, 400));
      const m1 = await page.evaluate(() => window.scrollY);
      const prev = await page.evaluate(() => JSON.stringify(window.__tmPrev.slice(0, 3)));
      throw new Error(`touch/swipe-scrolls: a plain swipe moved the page ${moved}px, so the hold check proves nothing (under the finger: ${under}; a swipe in the page margin moved it ${m1 - m0}px; touchmove ${prev})`);
    }
    passed.push("touch/swipe-scrolls");
    // #681 on touch: two taps pick two marks, the Clear button shows at full strength after a
    // touch on the plot, a tap on it clears them and it reads Undo, and a tap on Undo puts them
    // back. A finger has no Escape or Cmd/Ctrl+Z: this is its way to start over.
    {
      const k = "many";
      // A busy WebGL page applies the scroll a few frames late: read the marks until they hold
      // still, and wait for each tap's pick before the next, or a tap lands where a mark was.
      let marks = (await marksOf(k)).marks;
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 150));
        const again = (await marksOf(k)).marks;
        const still = again.every((m, j) => Math.abs(m.x - marks[j].x) < 0.5 && Math.abs(m.y - marks[j].y) < 0.5);
        marks = again;
        if (still) break;
      }
      for (const [n, j] of [[1, 0], [2, 2]]) {
        await tapAt(marks[j].x, marks[j].y);
        if (!(await untilClr(async () => (await clrOf(k)).picks === n))) throw new Error(`touch/clear-button-tap-picks: tap ${n} on (${marks[j].x}, ${marks[j].y}) picked nothing (${JSON.stringify(await clrOf(k))})`);
      }
      const c = await untilClr(async () => { const v = await clrOf(k); return v.show && v.full && v.picks === 2 ? v : null; });
      if (!c) throw new Error(`touch/clear-button-shows: ${JSON.stringify(await clrOf(k))}`);
      if (!c.coarse) throw new Error("touch/clear-button-size: touch emulation did not make the pointer coarse, so the 44 px size went unchecked");
      if (c.h !== 44) throw new Error(`touch/clear-button-size: ${c.h} px tall under a coarse pointer, want 44`);
      await tapAt(c.x, c.y);
      if (!(await untilClr(async () => { const v = await clrOf(k); return v.picks === 0 && v.text === "Undo" ? v : null; }))) throw new Error(`touch/clear-button-clears: ${JSON.stringify(await clrOf(k))}`);
      const u = await clrOf(k);
      await tapAt(u.x, u.y);
      if (!(await untilClr(async () => { const v = await clrOf(k); return v.picks === 2 && v.text === "Clear" ? v : null; }))) throw new Error(`touch/clear-button-undo: ${JSON.stringify(await clrOf(k))}`);
      const again = await clrOf(k);
      await tapAt(again.x, again.y);
      if (!(await untilClr(async () => (await clrOf(k)).picks === 0))) throw new Error("touch/clear-button: the closing clear did not land");
      passed.push("touch/clear-button-shows", "touch/clear-button-clears", "touch/clear-button-undo");
    }
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await cdp.detach();
  }

  await assertTooltipColorScheme(page, {
    css: () => inspect("scatter").then((m) => m.css),
    computedFor: async (which) => {
      const t = which === "dark" ? await hoverAt("scatter_dark", dhx, dhy) : await hoverAt("scatter", hx, hy);
      return { bg: t.bg, color: t.color };
    },
  });
  passed.push("tooltip-theme-follows-figure-bg");


  if (unexpected.length) throw new Error(`page errors: ${unexpected.join(" | ")}`);
  passed.push("no-console-errors");

  console.log(`POLISH VERIFY OK — ${backend}: ${passed.join(", ")}`);
} catch (e) {
  failed = e;
  // Mirrors the captureFailure shape #67 added to bind_click.mjs: screenshot + DOM dump +
  // console log, so a CI failure ships enough evidence to diagnose without re-running locally.
  if (artifactDir && page) {
    try {
      await page.screenshot({ path: join(artifactDir, `polish_verify-${backend}-failure.png`), fullPage: true });
      const dump = await page.evaluate(() => ({
        title: document.title,
        url: location.href,
        cells: [...document.querySelectorAll("pluto-cell")].map((c) => ({ id: c.id, classes: c.className })),
        hosts: document.querySelectorAll(".ip-host").length,
      }));
      writeFileSync(join(artifactDir, `polish_verify-${backend}-dom.json`), JSON.stringify(dump, null, 2));
      writeFileSync(join(artifactDir, `polish_verify-${backend}-console.log`), consoleLog.join("\n"));
      console.error(`artifact: wrote polish_verify-${backend}-{failure.png,dom.json,console.log} to ${artifactDir}`);
    } catch (e2) {
      console.error("artifact capture failed:", e2.message);
    }
  }
} finally {
  await browser.close();
}
if (failed) {
  console.error(`POLISH VERIFY FAIL (${backend}, after ${passed.join(", ")}):`, failed.message);
  process.exit(1);
}
