// Freeze the docs players marked `freeze = true`: draw each one once in Chromium, at build time,
// and keep what Pluto drew, so the page a reader loads is that HTML with no Pluto editor to
// download and start. Runs on `docs/build` after makedocs and before measure_players.mjs
// (docs/make.jl).
//
// A frozen player keeps the Pluto export's own scripts: the overlay, the theme boot, the
// segments, the replay of recorded pictures and the snapshot player (`PLUTO_EXPORT_SIM_JS`).
// Only Pluto's editor is gone. The snapshot player changes a cell by calling
// `window.editor_state_set` with the cell's next output; here that is a stand-in that swaps in
// the HTML Pluto drew for that output. So this script records, for every output a snapshot
// can show, what Pluto drew for it, and writes each as a file in `shared/` beside the players.
//
// The widget's own cell is the one part not kept as drawn: a mounted overlay can't be copied.
// It gets the cell's HTML as harvested, its scripts run as a static page runs them.
//
// A player whose other cells run scripts or draw canvases stays as Pluto's export, with a
// warning: their drawn HTML would be a copy of something that no longer runs. So does one whose
// widget data holds NaN or Infinity, or one this script fails on: the docs still ship.
//
//   node freeze_players.mjs <docs/build>

import { chromium } from "playwright";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { builtSite, localPlutoAsset, PLUTO_FRONTEND, serve } from "./docs_site.mjs";

const MARKER = "<!-- masque-freeze -->";
const FROZEN = "<!-- masque-frozen -->";

const rootArg = process.argv[2];
if (!rootArg) {
  console.error("usage: node freeze_players.mjs <docs/build>");
  process.exit(2);
}
const { root, base, sites } = builtSite(rootArg);
const embeds = join(root, "embeds");
const names = existsSync(embeds)
  ? readdirSync(embeds).filter((n) => n.endsWith(".html") && readFileSync(join(embeds, n), "utf8").includes(MARKER))
  : [];
if (!names.length) {
  console.log("freeze_players: no player asks to be frozen");
  process.exit(0);
}

// The same key in the page and here: which cell, and the output it shows. Two 32-bit FNV-1a
// hashes, not SubtleCrypto, which a page served over plain http (a LAN preview) doesn't have.
// Its source goes into the page as is, so keep it plain ES5.
function outputKey(id, mime, body) {
  var s = id + "\u0000" + mime + "\u0000" + JSON.stringify(body);
  var a = 0x811c9dc5, b = 0x01000193;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x811c9dc5) >>> 0;
  }
  return ("0000000" + a.toString(16)).slice(-8) + ("0000000" + b.toString(16)).slice(-8);
}

function writeShared(dir, text, ext) {
  const name = createHash("sha1").update(text).digest("hex").slice(0, 20) + ext;
  mkdirSync(join(dir, "shared"), { recursive: true });
  const file = join(dir, "shared", name);
  if (!existsSync(file)) writeFileSync(file, text);
  return "shared/" + name;
}

// What a static page does with an inline script the overlay's mount reads (`wrap_scripts_for_static`).
// `getPublishedObject` is Pluto's: the frozen page answers it from the objects the widget read.
function wrapScripts(html, published) {
  const objects = JSON.stringify(published).replace(/</g, "\\u003c");
  return html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (m, attrs, body) => {
    if (/\bsrc=/.test(attrs)) return m;
    return `<script${attrs}>\n{\nconst currentScript = document.currentScript;\nconst invalidation = new Promise(() => {});\nconst getPublishedObject = (id) => (${objects})[id];\n${body}\nif (typeof manifest !== "undefined" && currentScript && currentScript.parentElement) {\n  currentScript.parentElement.masqueManifest = manifest;\n}\n}\n</script>`;
  });
}

// The stand-in for Pluto's `editor_state_set`, which the snapshot player calls with each
// state's cells. @@OUTPUTS@@ maps a cell's output key to the file holding what Pluto drew.
const STAND_IN_JS = `<script>
(function () {
  var OUTPUTS = @@OUTPUTS@@;
  window.masqueFrozen = { outputs: OUTPUTS };
  var cells = @@CELLS@@;
  var state = { notebook: { cell_results: cells } };
  var files = new Map();
  function text(file) {
    if (!files.has(file)) {
      files.set(file, fetch(file).then(function (r) {
        if (!r.ok) throw new Error(file + ": " + r.status);
        return r.json();
      }).catch(function (e) { files.delete(file); throw e; }));
    }
    return files.get(file);
  }
  var key = @@KEY@@;
  // Which reply each cell waits for: a slow file for an earlier state never lands over a later one.
  var seq = {};
  // A drawn output that is missing or fails to load leaves the cell as it was, and says so,
  // as the Pluto export says so for a missing snapshot.
  function missed(e) {
    console.warn("masque player:", e);
    var note = document.querySelector(".masque-miss");
    if (note) note.hidden = false;
  }
  // innerHTML does not run scripts; none of these cells has one (freeze_players.mjs).
  function show(id, drawn) {
    var out = document.querySelector('pluto-cell[id="' + id + '"] > pluto-output');
    if (!out) return;
    out.className = drawn.className;
    out.innerHTML = drawn.html;
  }
  window.editor_state = state;
  window.editor_state_set = function (f) {
    var next = f(state);
    var was = state.notebook.cell_results;
    var now = next.notebook.cell_results;
    var jobs = Object.keys(now).filter(function (id) { return now[id] !== was[id]; }).map(function (id) {
      var o = now[id].output;
      var n = (seq[id] = (seq[id] || 0) + 1);
      var file = OUTPUTS[key(id, o.mime, o.body)];
      if (!file) return missed("no drawn output for " + id);
      return text(file).then(function (drawn) {
        if (seq[id] === n) show(id, drawn);
      }, function (e) {
        if (seq[id] === n) missed(e);
      });
    });
    state = Object.assign({}, state, next);
    window.editor_state = state;
    return Promise.all(jobs);
  };
})();
</script>`;

async function freeze(page, url, dir) {
  await page.goto(url);
  await page.waitForFunction(() => {
    const host = document.querySelector("pluto-cell .ip-host");
    return host && typeof window.editor_state_set === "function" && !document.querySelector("pluto-editor.loading");
  }, null, { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);

  // Every output a snapshot can show, drawn by Pluto.
  const drawn = await page.evaluate(async () => {
    const table = window.masquePlayer.table;
    const widget = document.querySelector("pluto-cell .ip-host").closest("pluto-cell").id;
    const results = window.editor_state.notebook.cell_results;
    const idle = {};
    const files = Array.from(new Set(table.snaps));
    const snaps = [];
    for (const f of files) snaps.push(await (await fetch(f)).json());
    const ids = new Set();
    snaps.forEach((s) => Object.keys(s.cells).forEach((id) => ids.add(id)));
    ids.forEach((id) => { idle[id] = { mime: results[id].output.mime, body: results[id].output.body }; });
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const out = [];
    const bad = [];
    async function record(snap) {
      await window.editor_state_set((state) => {
        const cr = Object.assign({}, state.notebook.cell_results);
        Object.keys(snap.cells).forEach((id) => {
          const prev = cr[id];
          const next = snap.cells[id];
          cr[id] = Object.assign({}, prev, { output: Object.assign({}, prev.output, { body: next.body, mime: next.mime, last_run_timestamp: Date.now() + Math.random() }) });
        });
        return { notebook: Object.assign({}, state.notebook, { cell_results: cr }) };
      });
      // Until every changed output has gone 200 ms without a change (at most 10 s).
      await frame();
      await new Promise((resolve) => {
        let timer = null;
        const done = () => { mo.disconnect(); clearTimeout(cap); resolve(); };
        const mo = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(done, 200); });
        Object.keys(snap.cells).forEach((id) => {
          const el = document.querySelector('pluto-cell[id="' + id + '"] > pluto-output');
          if (el) mo.observe(el, { subtree: true, childList: true, characterData: true, attributes: true });
        });
        timer = setTimeout(done, 200);
        const cap = setTimeout(done, 10000);
      });
      for (const id of Object.keys(snap.cells)) {
        const el = document.querySelector('pluto-cell[id="' + id + '"] > pluto-output');
        if (!el) continue;
        if (el.querySelector("script, canvas, iframe")) bad.push(id);
        out.push({ id, mime: snap.cells[id].mime, body: snap.cells[id].body, className: el.className, html: el.innerHTML });
      }
    }
    for (const s of snaps) await record(s);
    // Back to the idle outputs, which the frozen page starts with.
    await record({ cells: idle });
    const body = results[widget].output.body;
    const published = {};
    const all = window.editor_state.notebook.published_objects || {};
    for (const m of body.matchAll(/getPublishedObject\(\s*["']([^"']+)["']\s*\)/g)) published[m[1]] = all[m[1]];
    // Pluto decodes numeric arrays as typed arrays, which JSON would write as objects.
    // JSON writes NaN and Infinity as null, and NaN means something to the overlay (a gap in a
    // line, src/render.jl): a widget with one stays a Pluto export.
    let nonFinite = false;
    const plain = (v) => ArrayBuffer.isView(v) ? plain(Array.from(v))
      : Array.isArray(v) ? v.map(plain)
      : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]))
      : typeof v === "number" && !Number.isFinite(v) ? (nonFinite = true, v)
      : v;
    for (const k of Object.keys(published)) published[k] = plain(published[k]);
    return { widget, idle, out, bad, widgetBody: body, published, nonFinite };
  });
  if (drawn.bad.length) return { skipped: `cells ${[...new Set(drawn.bad)].join(", ")} run scripts or draw canvases` };
  if (drawn.nonFinite) return { skipped: "the widget's data holds NaN or Infinity, which JSON can't carry" };

  // The page as drawn, minus Pluto's editor.
  const doc = await page.evaluate((widgetId) => {
    const d = document.documentElement.cloneNode(true);
    // Keep the export's own scripts (the overlay, the theme boot, the segments, the replay and
    // the snapshot player); drop Pluto's: its modules, import map and launch settings.
    d.querySelectorAll("script").forEach((s) => {
      const ours = /(^|\/)shared\//.test(s.getAttribute("src") || "") || /masque|isDocDark/i.test(s.textContent || "");
      if (!ours) s.remove();
    });
    // CodeMirror's styles live in adopted style sheets, which a copy of the DOM leaves behind.
    const adopted = Array.from(document.adoptedStyleSheets || []).flatMap((sh) => Array.from(sh.cssRules, (r) => r.cssText));
    if (adopted.length) {
      const st = document.createElement("style");
      st.textContent = adopted.join("\n");
      d.querySelector("head").appendChild(st);
    }
    d.querySelectorAll('link[rel="modulepreload"], link[rel="preload"], link[rel="pluto-external-source"]').forEach((l) => l.remove());
    d.querySelectorAll("[contenteditable]").forEach((e) => e.setAttribute("contenteditable", "false"));
    // The widget's output: keep the box Pluto drew around it, put the harvested HTML back inside.
    const host = d.querySelector('pluto-cell[id="' + widgetId + '"] .ip-host');
    const out = host.closest("pluto-output");
    let box = host;
    while (box.parentElement && box.parentElement !== out && !box.parentElement.matches("pluto-output > div, pluto-display")) box = box.parentElement;
    const slot = box.parentElement;
    slot.innerHTML = "<!--masque-widget-->";
    return "<!DOCTYPE html>\n" + d.outerHTML;
  }, drawn.widget);
  if (!doc.includes("<!--masque-widget-->")) throw new Error("widget slot not found");

  const outputs = {};
  for (const o of drawn.out) {
    const k = outputKey(o.id, o.mime, o.body);
    if (!outputs[k]) outputs[k] = writeShared(dir, JSON.stringify({ className: o.className, html: o.html }), ".json");
  }
  const cells = Object.fromEntries(Object.keys(drawn.idle).map((id) => [id, { output: drawn.idle[id] }]));
  const standIn = STAND_IN_JS
    .replace("@@KEY@@", () => outputKey.toString())
    .replace("@@OUTPUTS@@", JSON.stringify(outputs))
    .replace("@@CELLS@@", JSON.stringify(cells).replace(/</g, "\\u003c"));
  let html = doc.replace("<!--masque-widget-->", () => wrapScripts(drawn.widgetBody, drawn.published));
  html = html.replace(MARKER, FROZEN);
  // First in the body: the snapshot player at its end looks for the stand-in as it starts.
  html = html.replace(/(<body[^>]*>)/, (m) => m + "\n" + standIn);
  return { html, states: drawn.out.length };
}

const server = serve(root, null, base);
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 700, height: 900 }, colorScheme: "light", reducedMotion: "reduce" });
await page.route(PLUTO_FRONTEND, (route) => {
  const file = localPlutoAsset(route.request().url());
  return file ? route.fulfill({ path: file }) : route.continue();
});
for (const name of names) {
  const url = `${origin}${base}embeds/${name}`;
  try {
    const r = await freeze(page, url, embeds);
    if (r.skipped) {
      console.warn(`freeze_players: ${name} stays a Pluto export: ${r.skipped}`);
      continue;
    }
    for (const site of sites) {
      const target = join(site, "embeds", name);
      if (site !== root) {
        // The other sites' embeds are the same files under another base.
        for (const f of readdirSync(join(embeds, "shared"))) {
          const dst = join(site, "embeds", "shared", f);
          if (!existsSync(dst)) writeFileSync(dst, readFileSync(join(embeds, "shared", f)));
        }
      }
      writeFileSync(target, r.html);
    }
    console.log(`freeze_players: ${name} frozen, ${r.states} drawn outputs`);
  } catch (e) {
    // The docs still ship, with this player a Pluto export; docs_player.mjs fails the job on it.
    console.warn(`freeze_players: ${name} stays a Pluto export: ${e.message}`);
  }
}
await browser.close();
server.close();
