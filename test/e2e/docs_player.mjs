// Playwright against the quick start Pluto export on the Documenter page, then the image
// and box-select brush players, which must record every box a reader can draw.
// The iframe is #masque-gs-quickstart (home_quickstart.html, its value segment). Listed clicks
// swap the readout cell through the export's editor_state_set snapshots.
// Fails if the overlay never mounts, if host.value does not key a snapshot,
// or if an overlay click does not update that readout. Then, with jsDelivr blocked, the
// iframe must give way to its text twin (docs/player_fallback.jl): the `details` after it
// opens with the notebook's code, and the search index carries that code. The Brush a
// region page shows one notebook in two segments, which must share its value. On the Sliders
// and toggles page, the slider and the toggle redraw the figure from harvested `onchange`
// frames, and the notebook downloads. Players load the overlay script, pictures and state
// tables from shared files. The Backends
// page's two `@example` widgets, shown without Pluto, must hover to a tooltip, mount when
// their script runs from `<head>`, and show their figure with scripts off. On a phone-wide
// window, the getting started page must not scroll or move while its players load.
//
//   node docs_player.mjs <docs/build>

import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { builtSite, localPlutoAsset, PLUTO_FRONTEND, serve } from "./docs_site.mjs";

const rootArg = process.argv[2];
if (!rootArg) {
  console.error("usage: node docs_player.mjs <docs/build>");
  process.exit(2);
}
const { root, base } = builtSite(rootArg);


const POINTS = [
  { name: "one", y: "2.0" },
  { name: "two", y: "1.0" },
  { name: "three", y: "4.0" },
  { name: "four", y: "3.0" },
];

function gettingStartedPath() {
  if (existsSync(join(root, "getting-started.html"))) return "/getting-started.html";
  if (existsSync(join(root, "getting-started", "index.html"))) return "/getting-started/";
  throw new Error(`no getting-started page under ${root}`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function mountSnapshot() {
  const host = document.querySelector(".ip-host");
  let shadowRoots = 0;
  let surface = false;
  if (host) {
    host.querySelectorAll("*").forEach((el) => {
      if (!el.shadowRoot) return;
      shadowRoots++;
      if (el.shadowRoot.querySelector(".surface")) surface = true;
    });
  }
  return {
    href: location.href,
    ready: document.readyState,
    host: !!host,
    editor: typeof window.editor_state_set,
    mount: window.Masque ? typeof window.Masque.mount : "undefined",
    shadowRoots,
    surface,
  };
}

// about:blank's readyState is already "complete", so the first contentFrame
// is not evidence that the embed loaded. Re-resolve the element each poll so
// a replaced node is not a detached frame, and ignore about:blank until the
// embed document is actually there.
async function waitMounted(iframe, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let last = "iframe has no document";
  while (Date.now() < deadline) {
    const handle = await iframe.elementHandle();
    const frame = handle && await handle.contentFrame();
    if (!frame) {
      last = "iframe has no contentFrame";
      await sleep(250);
      continue;
    }
    const url = frame.url();
    if (!url || url === "about:blank") {
      last = `iframe url ${url || "empty"}`;
      await sleep(250);
      continue;
    }
    const snap = await frame.evaluate(mountSnapshot).catch((e) => ({
      href: url,
      error: String(e).split("\n")[0],
    }));
    if (snap.host && snap.editor === "function" && snap.mount === "function" && snap.surface) return frame;
    last = JSON.stringify(snap);
    await sleep(250);
  }
  const tail = [...consoleLog, ...netLog]
    .filter((l) => l.startsWith("error:") || l.startsWith("pageerror:") || l.startsWith("failed ") || l.startsWith("cdn "))
    .slice(-8)
    .map((l) => l.slice(0, 240));
  const extra = tail.length ? ` | ${tail.join(" | ")}` : "";
  throw new Error(`quick start overlay never mounted within 20s: ${last}${extra}`);
}

async function readout(frame) {
  return frame.evaluate(() => {
    const outs = [...document.querySelectorAll("pluto-output")];
    for (const out of outs) {
      const t = (out.innerText || "").replace(/"/g, "").trim();
      if (t === "click a point" || / selected, y = /.test(t)) return t;
    }
    return "";
  });
}

async function waitReadout(frame, pred, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    last = await readout(frame);
    if (pred(last)) return last;
    await sleep(100);
  }
  throw new Error(`readout stayed ${JSON.stringify(last)}`);
}

async function setHost(frame, value) {
  await frame.evaluate((v) => {
    const host = document.querySelector(".ip-host");
    if (!host) throw new Error("no .ip-host");
    host.value = v;
    host.dispatchEvent(new Event("input"));
  }, value);
}

async function clickPoint(frame, index) {
  return frame.evaluate((idx) => {
    const host = document.querySelector(".ip-host");
    if (!host) throw new Error("no .ip-host");
    let man = host.masqueManifest;
    if (!man || !man.layers) {
      const pubs = (window.editor_state && window.editor_state.notebook && window.editor_state.notebook.published_objects) || {};
      for (const v of Object.values(pubs)) {
        const obj = typeof v === "string" ? JSON.parse(v) : v;
        if (obj && obj.layers) { man = obj; break; }
      }
    }
    if (!man || !man.layers) throw new Error("quick start manifest missing");
    const layer = man.layers.find((l) => l.id === "scatter");
    if (!layer) throw new Error("no scatter layer on the quick start manifest");
    const cx = layer.geometry[3 * idx] / (layer.q ?? 1); // circles ship in quarter px (#588)
    const cy = layer.geometry[3 * idx + 1] / (layer.q ?? 1);
    let sr = null;
    host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
    const surface = sr && sr.querySelector(".surface");
    if (!surface) throw new Error("overlay .surface missing");
    const img = host.querySelector("img");
    const r = img.getBoundingClientRect();
    const scale = r.width / man.width;
    const clientX = r.x + cx * scale;
    const clientY = r.y + cy * scale;
    const o = {
      bubbles: true, composed: true, cancelable: true,
      clientX, clientY, pointerId: 1, pointerType: "mouse", isPrimary: true,
    };
    surface.dispatchEvent(new PointerEvent("pointermove", o));
    surface.dispatchEvent(new MouseEvent("click", o));
    return host.value?.scatter ?? null;
  }, index);
}

const path = gettingStartedPath();
const server = serve(root, null, base);
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}${base}${path.slice(1)}`;

const consoleLog = [];
const netLog = [];
const browser = await chromium.launch({ headless: true });
let failed = null;
try {
  // GitHub runners have a minimal locale. Pluto's frontend then throws
  // "Incorrect locale information provided" from a V8 Intl call and never
  // creates .ip-host. Same context the live Pluto click test uses.
  const context = await browser.newContext({ locale: "en-US", timezoneId: "UTC" });
  const page = await context.newPage();
  page.on("console", (msg) => consoleLog.push(`${msg.type()}: ${msg.text()}${msg.type() === "error" ? ` (at ${msg.location().url || "?"})` : ""}`));
  page.on("pageerror", (err) => consoleLog.push(`pageerror: ${err.message}`));
  const sharedFetched = [];
  page.on("request", (req) => { if (req.url().includes("/embeds/shared/")) sharedFetched.push(req.url()); });
  // JuliaMono's full files are about 1 MB each; this page needs only the 27 KB Latin ones
  // (PLAYER_FONT_CSS in docs/export_embeds.jl, the theme's style.css). Pluto's hashed copies count.
  const fullMono = [];
  page.on("request", (req) => {
    if (/JuliaMono-(Regular|Bold|RegularItalic|BoldItalic)(\.[0-9a-f]+)?\.woff2/.test(req.url())) fullMono.push(req.url());
  });
  page.on("requestfailed", (req) => {
    const u = req.url();
    if (!u.includes("jsdelivr") && !u.includes("frontend-dist")) return;
    netLog.push(`failed ${u} ${req.failure()?.errorText || ""}`);
  });
  await page.route(PLUTO_FRONTEND, async (route) => {
    const file = localPlutoAsset(route.request().url());
    if (!file) {
      netLog.push(`cdn miss ${route.request().url()}`);
      await route.continue();
      return;
    }
    await route.fulfill({ path: file });
  });
  await page.goto(url, { waitUntil: "domcontentloaded" });

  const iframe = page.locator("#masque-gs-quickstart");
  await iframe.waitFor({ state: "attached", timeout: 20000 });
  // The iframe is taller than the viewport, and Documenter keeps shifting
  // layout while fonts settle, so scroll via the element instead of waiting
  // for Playwright to call it stable. Force the embed fetch in case the
  // iframe is still sitting on about:blank.
  await iframe.evaluate((el) => {
    el.loading = "eager";
    el.scrollIntoView({ block: "center", inline: "nearest" });
    const src = el.getAttribute("src");
    if (src) el.src = src;
  });
  const frame = await waitMounted(iframe);

  await frame.evaluate(() => document.fonts.ready);
  await page.evaluate(() => document.fonts.ready);
  if (fullMono.length) {
    throw new Error(`the page loaded JuliaMono's full files instead of the Latin ones: ${fullMono.join(", ")}`);
  }

  const mountType = await frame.evaluate(() => typeof window.Masque.mount);
  if (mountType !== "function") {
    throw new Error(`window.Masque.mount is ${mountType}, expected function`);
  }

  // The export's `body > div` reset once forced the chip bar to block layout, which set
  // its two chips at different heights, and showed the hidden "no recording" note.
  const chrome = await frame.evaluate(() => {
    const tops = [...document.querySelectorAll("body > .masque-bar > *")].map((e) => Math.round(e.getBoundingClientRect().top));
    const miss = document.querySelector("body > .masque-miss");
    return { tops, missShown: !!miss && miss.hidden && getComputedStyle(miss).display !== "none" };
  });
  if (chrome.tops.length !== 2 || chrome.tops[0] !== chrome.tops[1]) {
    throw new Error(`player chips not aligned: tops ${JSON.stringify(chrome.tops)}`);
  }
  if (chrome.missShown) throw new Error("the hidden no-recording note takes up space");
  // A segment without the widget hides the chip bar and its gap. Its override outranks the
  // gap rule by specificity alone, since Pluto's export loads its styles after it.
  const figEl = page.locator("#masque-gs-figure");
  await figEl.evaluate((el) => { el.loading = "eager"; const src = el.getAttribute("src"); if (src) el.src = src; });
  let pad = null;
  for (let i = 0; i < 100 && pad !== "10px"; i++) {
    const fr = await (await figEl.elementHandle()).contentFrame();
    pad = fr && await fr.evaluate(() => {
      const main = document.querySelector("pluto-editor > main");
      return main && document.querySelector("pluto-cell") ? getComputedStyle(main).paddingTop : null;
    }).catch(() => null);
    if (pad !== "10px") await new Promise((r) => setTimeout(r, 200));
  }
  if (pad !== "10px") throw new Error(`the figure segment keeps the chip bar's gap: padding-top ${pad}`);

  const idle = await waitReadout(frame, (t) => t === "click a point");
  if (idle !== "click a point") {
    throw new Error(`idle readout was ${JSON.stringify(idle)}`);
  }

  for (let i = 0; i < POINTS.length; i++) {
    // host.value holds one envelope per field (#335): the quick start's one field is `scatter`.
    await setHost(frame, { scatter: { layer: "scatter", index: i } });
    const want = `${POINTS[i].name} selected, y = ${POINTS[i].y}`;
    const text = await waitReadout(frame, (t) => t.includes(want));
    if (!text.includes(want)) {
      throw new Error(`host.value {layer:"scatter",index:${i}} did not key a snapshot; readout=${JSON.stringify(text)}`);
    }
    await setHost(frame, { scatter: null });
    await waitReadout(frame, (t) => t === "click a point");
  }

  for (let i = 0; i < POINTS.length; i++) {
    const got = await clickPoint(frame, i);
    if (!got || got.layer !== "scatter" || typeof got.index !== "number") {
      throw new Error(`point ${i} (${POINTS[i].name}) click emitted ${JSON.stringify(got)}`);
    }
    const want = `${POINTS[got.index].name} selected, y = ${POINTS[got.index].y}`;
    const text = await waitReadout(frame, (t) => t.includes(want));
    if (!text.includes(want)) {
      throw new Error(`listed click (aimed ${i}, hit ${got.index}) did not swap the readout; got ${JSON.stringify(text)}`);
    }
  }

  // The player carries none of its overlay script, pictures or state tables: it loads them from
  // `embeds/shared/`, each state's cells when the reader reaches it.
  const shipped = await frame.evaluate(() => ({
    overlay: [...document.querySelectorAll("head script[src]")].some((s) => /^shared\/[0-9a-f]{20}\.js$/.test(s.getAttribute("src"))),
    img: document.querySelector(".ip-host img")?.getAttribute("src") || "",
    inlineScript: Math.max(0, ...[...document.querySelectorAll("pluto-output script")].map((s) => s.textContent.length)),
    snaps: window.masquePlayer.table.snaps,
  }));
  const isShared = (f, ext) => new RegExp(`^shared/[0-9a-f]{20}\\.${ext}$`).test(f);
  if (!shipped.overlay || !isShared(shipped.img, "png") || shipped.inlineScript > 20000 || !shipped.snaps.every((f) => isShared(f, "json"))) {
    throw new Error(`the quick start still inlines its assets: ${JSON.stringify({ ...shipped, snaps: shipped.snaps.slice(0, 3) })}`);
  }
  if (!sharedFetched.some((u) => /\/embeds\/shared\/[0-9a-f]{20}\.json$/.test(u))) {
    throw new Error("the quick start's clicks fetched no state file");
  }

  const twinClosed = await page.evaluate(() => {
    const wrap = document.getElementById("masque-gs-quickstart").closest(".masque-embed-wrap");
    const twin = wrap.nextElementSibling;
    return {
      twin: !!(twin && twin.matches("details.details")),
      open: !!(twin && twin.open),
      wrapShown: getComputedStyle(wrap).display !== "none",
    };
  });
  if (!twinClosed.twin || twinClosed.open || !twinClosed.wrapShown) {
    throw new Error(`with the player rendered, the text twin must sit closed after a shown iframe: ${JSON.stringify(twinClosed)}`);
  }

  const errors = consoleLog.filter((l) => {
    if (l.startsWith("pageerror:")) return true;
    if (!l.startsWith("error:")) return false;
    if (l.includes("Failed to load resource") && l.includes("404")) return false;
    return true;
  });
  if (errors.length) throw new Error(`console errors: ${errors.join(" | ")}`);
  console.log("E2E OK [docs player] — mount callable, every listed host.value keyed, overlay clicks swapped the readout");

  // Home's "Try it" player is frozen (test/e2e/freeze_players.mjs): the cells Pluto drew at
  // build time, with no Pluto editor to load. Clicks swap the last cell to what Pluto drew.
  // Only a build made with MASQUE_FREEZE_PLAYERS=true freezes it, as CI's does.
  if (process.env.MASQUE_FREEZE_PLAYERS === "true") {
    const editorJs = [];
    // Other players on the page are Pluto exports: count only this iframe's requests.
    const onReq = (req) => {
      let from = "";
      try { from = req.frame().url(); } catch { /* a service worker's request */ }
      if (/home_try\.html/.test(from) && /frontend-dist\/.*\.js(\?|$)/.test(req.url())) editorJs.push(req.url());
    };
    page.on("request", onReq);
    await page.goto(`http://127.0.0.1:${server.address().port}${base}`, { waitUntil: "domcontentloaded" });
    const el = page.locator("#masque-home-try");
    await el.waitFor({ state: "attached", timeout: 20000 });
    await el.evaluate((f) => {
      f.loading = "eager";
      f.scrollIntoView({ block: "start", inline: "nearest" });
      const s = f.getAttribute("src");
      if (s) f.src = s;
    });
    const tf = await waitMounted(el, 40000);
    const frozen = await tf.evaluate(() => document.documentElement.outerHTML.includes("<!-- masque-frozen -->"));
    if (!frozen) throw new Error("home Try it is not frozen: the docs build ran no freeze_players.mjs");
    const last = () => tf.evaluate(() => {
      const cells = document.querySelectorAll("pluto-cell");
      return (cells[cells.length - 1].querySelector("pluto-output")?.innerText || "").replace(/"/g, "").trim();
    });
    const waitLast = async (want) => {
      const deadline = Date.now() + 5000;
      let got = "";
      while (Date.now() < deadline) {
        got = await last();
        if (got === want) return;
        await sleep(100);
      }
      throw new Error(`home Try it: last cell ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
    };
    await waitLast("Click a fruit");
    // Two quick clicks while the first state's drawn cell is slow: the second must stay.
    const slowFiles = new Set((await tf.evaluate(() => Object.values(window.masqueFrozen.outputs))).map((f) => f.split("/").pop()));
    let slow = true;
    const slowRoute = async (route) => {
      const name = route.request().url().split("/").pop();
      if (slow && slowFiles.has(name)) await sleep(1500);
      await route.continue();
    };
    await page.route("**/embeds/shared/*.json", slowRoute);
    await clickPoint(tf, 0);
    await sleep(300);
    slow = false;
    await clickPoint(tf, 1);
    await sleep(2500);
    const raced = await last();
    await page.unroute("**/embeds/shared/*.json", slowRoute);
    if (raced !== "The banana has 89 kcal per 100 g") {
      throw new Error(`home Try it: after apple then banana, with apple's cell slow, the last cell reads ${JSON.stringify(raced)}`);
    }
    const fruit = [["apple", 52], ["banana", 89], ["cherry", 50], ["grape", 69], ["lemon", 29], ["mango", 60]];
    for (let i = 0; i < fruit.length; i++) {
      const got = await clickPoint(tf, i);
      if (!got || got.index !== i) throw new Error(`home Try it: click on ${fruit[i][0]} emitted ${JSON.stringify(got)}`);
      await waitLast(`The ${fruit[i][0]} has ${fruit[i][1]} kcal per 100 g`);
    }
    if (editorJs.length) throw new Error(`home Try it loaded Pluto's editor: ${editorJs.slice(0, 3).join(", ")}`);
    page.off("request", onReq);
    console.log("E2E OK [docs player] — home Try it is frozen: no Pluto editor, every fruit's click swapped the last cell");
  }

  // Brush players record every box a reader can draw (`brush_states` in
  // docs/player_pipeline.jl), so any release must key a snapshot exactly: the player logs
  // "no snapshot for" on a miss and leaves the page alone. Image: set the bond to several
  // windows; each must swap the readout. Box-select: drag the real box with the pointer;
  // whatever set it encloses must be recorded.
  const openPlayer = async (name, embed) => {
    const p = existsSync(join(root, `gallery/${name}.html`)) ? `/gallery/${name}.html` : `/gallery/${name}/`;
    const misses = [];
    const onConsole = (m) => { if (/no snapshot for/.test(m.text())) misses.push(m.text()); };
    page.on("console", onConsole);
    await page.goto(`http://127.0.0.1:${server.address().port}${base}${p.slice(1)}`, { waitUntil: "domcontentloaded" });
    const el = page.locator(`iframe[data-masque-embed="${embed}"]`);
    await el.waitFor({ state: "attached", timeout: 20000 });
    await el.evaluate((f) => {
      f.loading = "eager";
      f.scrollIntoView({ block: "start", inline: "nearest" });
      const s = f.getAttribute("src");
      if (s) f.src = s;
    });
    const frame = await waitMounted(el, 40000);
    const outputs = () => frame.evaluate(() => [...document.querySelectorAll("pluto-output")].map((o) => o.innerHTML).join("\u0000"));
    const swapped = async (before, what) => {
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        if (misses.length) throw new Error(`${embed}: ${what} has no recording (${misses[0]})`);
        if ((await outputs()) !== before) return;
        await sleep(100);
      }
      throw new Error(`${embed}: ${what} did not swap the page`);
    };
    return { el, frame, outputs, swapped, misses: () => misses, done: () => page.off("console", onConsole) };
  };

  {
    const img = await openPlayer("image", "gallery_image");
    // `bind = img`: the value's one field is the image's, holding the box's window.
    const win = (i0, i1, j0, j1) => ({ cells: { items: [{ layer: "cells", index: 0, payload: { i0, i1, j0, j1, xmin: 0, xmax: 1, ymin: 0, ymax: 1 } }] } });
    const windows = [[0, 7, 0, 5], [3, 3, 2, 2], [1, 4, 0, 3], [6, 7, 4, 5]];
    for (const [i0, i1, j0, j1] of windows) {
      const before = await img.outputs();
      await setHost(img.frame, win(i0, i1, j0, j1));
      await img.swapped(before, `window ${i0}-${i1} x ${j0}-${j1}`);
    }
    img.done();
    console.log(`E2E OK [docs player] — image brush: ${windows.length} different windows each swapped to their own recording`);
  }

  // Grab the resting box and drag it by each offset with the real pointer; each release
  // must key a recording. `describe` names what the release committed, for messages.
  // What the lookup keys on (points, or a grid window), not the raw value: two boxes pressed
  // against the same edge commit different bounds but the same window.
  const itemsKey = (items) => items.map((it) => `${it.layer}:${it.index}` + (it.payload ? `@${it.payload.i0}-${it.payload.i1}/${it.payload.j0}-${it.payload.j1}` : "")).join(",");
  const dragChecks = async (pl, embed, moves, describe) => {
    // A selecting box starts at what it holds (#330), so the page already shows that value: a
    // release with the same points leaves it as it is.
    // The box fills its target's field (#335), the one envelope holding `items`.
    let prevKey = await pl.frame.evaluate(() => {
      const v = document.querySelector(".ip-host").value;
      return Object.values(v ?? {}).find((e) => e && Array.isArray(e.items))?.items ?? null;
    }).then((items) => (items ? itemsKey(items) : ""));
    const boxCentre = () => pl.frame.evaluate(() => {
      const host = document.querySelector(".ip-host");
      let sr = null; host.querySelectorAll("*").forEach((n) => { if (n.shadowRoot) sr = n.shadowRoot; });
      const rs = [...sr.querySelectorAll("svg.masque-plain rect")].map((n) => n.getBoundingClientRect()).filter((q) => q.width > 20 && q.height > 20);
      rs.sort((a, b) => b.width * b.height - a.width * a.height);
      const q = rs[0];
      return { x: q.x + q.width / 2, y: q.y + q.height / 2 };
    });
    for (const [dx, dy] of moves) {
      // The iframe is taller than the viewport: bring the box, not the iframe top, into view,
      // or the pointer lands outside the page and the drag never starts.
      const vh = page.viewportSize().height;
      const top = (await pl.el.boundingBox()).y + (await boxCentre()).y;
      if (top < 100 || top > vh - 100) {
        await page.evaluate((d) => window.scrollBy(0, d), top - vh / 2);
        await sleep(200);
      }
      const fb = await pl.el.boundingBox();
      const c = await pl.frame.evaluate(() => {
        const host = document.querySelector(".ip-host");
        let sr = null; host.querySelectorAll("*").forEach((n) => { if (n.shadowRoot) sr = n.shadowRoot; });
        const rs = [...sr.querySelectorAll("svg.masque-plain rect")].map((n) => n.getBoundingClientRect()).filter((q) => q.width > 20 && q.height > 20);
        rs.sort((a, b) => b.width * b.height - a.width * a.height);
        const q = rs[0];
        return { x: q.x + q.width / 2, y: q.y + q.height / 2 };
      });
      const x = fb.x + c.x, y = fb.y + c.y;
      const before = await pl.outputs();
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let k = 1; k <= 10; k++) await page.mouse.move(x + dx * k / 10, y + dy * k / 10);
      await page.mouse.up();
      const items = await pl.frame.evaluate(() => {
        const v = document.querySelector(".ip-host").value;
        return Object.values(v ?? {}).find((e) => e && Array.isArray(e.items))?.items ?? null;
      });
      if (items === null) throw new Error(`${embed}: a drag did not commit an items value`);
      const what = describe(items);
      const v = itemsKey(items);
      // The same release as the last drag leaves the page as it was; a miss still fails.
      if (v !== prevKey) await pl.swapped(before, what);
      else await sleep(500);
      if (pl.misses().length) throw new Error(`${embed}: ${what} has no recording`);
      prevKey = v;
    }
  };

  {
    const img = await openPlayer("image", "gallery_image");
    await dragChecks(img, "gallery_image", [[40, 20], [-70, 30], [30, -40]], (items) => {
      const p = items[0] && items[0].payload;
      return p ? `a dragged box on window ${p.i0}-${p.i1} x ${p.j0}-${p.j1}` : "a dragged box off the grid";
    });
    img.done();
    console.log("E2E OK [docs player] — image brush: 3 pointer drags each swapped to their own recording");
  }

  {
    const bs = await openPlayer("boxselect", "gallery_boxselect");
    const moves = [[-40, 30], [70, -50], [-20, 60]];
    await dragChecks(bs, "gallery_boxselect", moves, (items) => `a dragged box enclosing ${items.length} points`);
    bs.done();
    console.log(`E2E OK [docs player] — box-select: ${moves.length} pointer drags each swapped to their own recording`);
  }

  // A notebook shown in two segments with prose between them (docs/player_segments.jl): the
  // Brush a region page's figure and table are one roi_table export in two iframes. Each
  // shows only its own cells, the sim chip stays with the widget, and dragging the box in
  // the figure's iframe swaps the table in the other one.
  {
    const p = existsSync(join(root, "roi.html")) ? "/roi.html" : "/roi/";
    const misses = [];
    const onConsole = (m) => { if (/no snapshot for|no segment/.test(m.text())) misses.push(m.text()); };
    page.on("console", onConsole);
    await page.goto(`http://127.0.0.1:${server.address().port}${base}${p.slice(1)}`, { waitUntil: "domcontentloaded" });
    const segEl = (name) => page.locator(`iframe[data-masque-embed="roi_table"][data-masque-segment="${name}"]`);
    for (const name of ["figure", "table"]) {
      await segEl(name).waitFor({ state: "attached", timeout: 20000 });
      await segEl(name).evaluate((f) => {
        f.loading = "eager";
        const s = f.getAttribute("src");
        if (s) f.src = s;
      });
    }
    await segEl("figure").evaluate((f) => f.scrollIntoView({ block: "start" }));
    const fig = await waitMounted(segEl("figure"), 40000);
    let table = null;
    for (const deadline = Date.now() + 40000; Date.now() < deadline && !table;) {
      const f = await (await segEl("table").elementHandle())?.contentFrame();
      const ok = f && await f.evaluate(() => typeof window.editor_state_set === "function" && !!document.querySelector("pluto-cell")).catch(() => false);
      if (ok) table = f; else await sleep(250);
    }
    if (!table) throw new Error("roi_table table segment never loaded its notebook");
    const shown = (frame) => frame.evaluate(() => ({
      want: window.masqueSegment,
      visible: [...document.querySelectorAll("pluto-notebook pluto-cell")].filter((c) => c.offsetParent !== null).map((c) => c.id),
      chip: !!document.querySelector(".masque-sim-chip") && document.querySelector(".masque-sim-chip").getClientRects().length > 0,
    }));
    for (const [name, frame, chip] of [["figure", fig, true], ["table", table, false]]) {
      const st = await shown(frame);
      if (!st.want || JSON.stringify(st.visible) !== JSON.stringify(st.want)) {
        throw new Error(`roi_table ${name} segment shows cells ${JSON.stringify(st.visible)}, wants ${JSON.stringify(st.want)}`);
      }
      if (st.chip !== chip) throw new Error(`roi_table ${name} segment: sim chip ${st.chip ? "shown" : "hidden"}`);
    }
    const tableOut = () => table.evaluate(() => [...document.querySelectorAll("pluto-output")].filter((o) => o.offsetParent !== null).map((o) => o.innerText).join("\u0000"));
    const boxCentre = () => fig.evaluate(() => {
      const host = document.querySelector(".ip-host");
      let sr = null; host.querySelectorAll("*").forEach((n) => { if (n.shadowRoot) sr = n.shadowRoot; });
      const rs = [...sr.querySelectorAll("svg.masque-plain rect")].map((n) => n.getBoundingClientRect()).filter((q) => q.width > 20 && q.height > 20);
      rs.sort((a, b) => b.width * b.height - a.width * a.height);
      return { x: rs[0].x + rs[0].width / 2, y: rs[0].y + rs[0].height / 2 };
    });
    const before = await tableOut();
    const vh = page.viewportSize().height;
    const top = (await segEl("figure").boundingBox()).y + (await boxCentre()).y;
    if (top < 100 || top > vh - 100) {
      await page.evaluate((d) => window.scrollBy(0, d), top - vh / 2);
      await sleep(200);
    }
    const fb = await segEl("figure").boundingBox();
    const c = await boxCentre();
    const [x, y] = [fb.x + c.x, fb.y + c.y];
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let k = 1; k <= 10; k++) await page.mouse.move(x - 4 * k, y + 3 * k);
    await page.mouse.up();
    let after = before;
    for (const deadline = Date.now() + 8000; Date.now() < deadline && after === before;) {
      if (misses.length) throw new Error(`roi_table segments: ${misses[0]}`);
      await sleep(100);
      after = await tableOut();
    }
    if (after === before) throw new Error("roi_table: dragging the box in the figure segment did not swap the table segment");
    page.off("console", onConsole);
    console.log("E2E OK [docs player] — segments: roi_table's two iframes each show their own cells, and a drag in one swapped the table in the other");
  }

  // A segment whose picture swaps: on the Legend entries page, clicking legend entry "a" in
  // the widget segment must change the figure in the fade segment. That figure is a CairoMakie
  // cell, whose `data:image/png;base64, …` (with a space) the export moves to a shared file.
  {
    const p = existsSync(join(root, "legend.html")) ? "/legend.html" : "/legend/";
    await page.goto(`http://127.0.0.1:${server.address().port}${base}${p.slice(1)}`, { waitUntil: "domcontentloaded" });
    const segEl = (name) => page.locator(`iframe[data-masque-embed="legend_lines"][data-masque-segment="${name}"]`);
    for (const name of ["widget", "fade"]) {
      await segEl(name).waitFor({ state: "attached", timeout: 20000 });
      await segEl(name).evaluate((f) => {
        f.loading = "eager";
        const s = f.getAttribute("src");
        if (s) f.src = s;
      });
    }
    await segEl("widget").evaluate((f) => f.scrollIntoView({ block: "start" }));
    const widget = await waitMounted(segEl("widget"), 40000);
    let fade = null;
    for (const deadline = Date.now() + 40000; Date.now() < deadline && !fade;) {
      const f = await (await segEl("fade").elementHandle())?.contentFrame();
      const ok = f && await f.evaluate(() => typeof window.editor_state_set === "function" && !!document.querySelector("pluto-output img")).catch(() => false);
      if (ok) fade = f; else await sleep(250);
    }
    if (!fade) throw new Error("legend_lines fade segment never showed its figure");
    const fadeSrc = () => fade.evaluate(() => [...document.querySelectorAll("pluto-output img")].filter((i) => i.offsetParent !== null).map((i) => i.src).join(" "));
    const before = await fadeSrc();
    if (!before.includes("/embeds/shared/")) throw new Error(`legend_lines fade figure is not a shared picture: ${before.slice(0, 120)}`);
    await widget.evaluate(() => {
      const host = document.querySelector(".ip-host");
      let man = host.masqueManifest;
      if (!man || !man.layers) {
        const pubs = (window.editor_state && window.editor_state.notebook && window.editor_state.notebook.published_objects) || {};
        for (const v of Object.values(pubs)) {
          const obj = typeof v === "string" ? JSON.parse(v) : v;
          if (obj && obj.layers) { man = obj; break; }
        }
      }
      if (!man || !man.layers) throw new Error("legend_lines manifest missing");
      const layer = man.layers.find((l) => l.id.startsWith("legend"));
      if (!layer) throw new Error("no legend layer on the legend_lines manifest");
      let sr = null;
      host.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
      const surface = sr && sr.querySelector(".surface");
      const r = host.querySelector("img").getBoundingClientRect();
      const scale = r.width / man.width;
      const o = {
        bubbles: true, composed: true, cancelable: true,
        clientX: r.x + layer.geometry[0] * scale, clientY: r.y + layer.geometry[1] * scale,
        pointerId: 1, pointerType: "mouse", isPrimary: true,
      };
      surface.dispatchEvent(new PointerEvent("pointermove", o));
      surface.dispatchEvent(new MouseEvent("click", o));
    });
    let after = before;
    for (const deadline = Date.now() + 8000; Date.now() < deadline && after === before;) {
      await sleep(100);
      after = await fadeSrc();
    }
    if (after === before) throw new Error("legend_lines: clicking a legend entry did not swap the fade segment's picture");
    console.log("E2E OK [docs player] — segments: a legend click in legend_lines' widget swapped the fade segment's picture");
  }

  // `onchange` replayed from harvested frames (docs/pluto_html_export.jl): on the Sliders and
  // toggles page, a key step on the slider and a click on the toggle each redraw the figure
  // from that setting's frame, and the value cell in the other iframe follows. The download
  // link sits with the widget and serves the notebook, and nothing says "not computed".
  {
    const p = existsSync(join(root, "controls.html")) ? "/controls.html" : "/controls/";
    const frameReqs = [];
    const onReq = (r) => { if (/controls_wave\.frames\//.test(r.url())) frameReqs.push(r.url()); };
    page.on("request", onReq);
    await page.goto(`http://127.0.0.1:${server.address().port}${base}${p.slice(1)}`, { waitUntil: "domcontentloaded" });
    const segEl = (name) => page.locator(`iframe[data-masque-embed="controls_wave"][data-masque-segment="${name}"]`);
    for (const name of ["widget", "value"]) {
      await segEl(name).waitFor({ state: "attached", timeout: 20000 });
      await segEl(name).evaluate((f) => {
        f.loading = "eager";
        const s = f.getAttribute("src");
        if (s) f.src = s;
      });
    }
    await segEl("widget").evaluate((f) => f.scrollIntoView({ block: "start" }));
    const w = await waitMounted(segEl("widget"), 40000);
    let v = null;
    for (const deadline = Date.now() + 40000; Date.now() < deadline && !v;) {
      const f = await (await segEl("value").elementHandle())?.contentFrame();
      const ok = f && await f.evaluate(() => typeof window.editor_state_set === "function" && !!document.querySelector("pluto-cell pluto-output")).catch(() => false);
      if (ok) v = f; else await sleep(250);
    }
    if (!v) throw new Error("controls_wave value segment never loaded its notebook");
    if (frameReqs.length) throw new Error(`controls_wave fetched frames before any control moved: ${frameReqs[0]}`);
    const valueText = () => v.evaluate(() => [...document.querySelectorAll("pluto-output")].filter((o) => o.offsetParent !== null).map((o) => o.innerText.replace(/\s+/g, " ").trim()).join(" | "));
    const picture = () => w.evaluate(() => document.querySelector(".ip-host img").src.slice(0, 40));
    const missShown = (frame) => frame.evaluate(() => { const m = document.querySelector("body > .masque-miss"); return !!m && !m.hidden; });
    const waitFor = async (what, read, pred, ms = 8000) => {
      let got = await read();
      for (const deadline = Date.now() + ms; Date.now() < deadline && !pred(got);) {
        await sleep(100);
        got = await read();
      }
      if (!pred(got)) throw new Error(`controls_wave: ${what} (got ${JSON.stringify(got)})`);
      return got;
    };
    const v0 = await waitFor("starting value", valueText, (t) => /1\.0/.test(t) && /false/.test(t));
    const p0 = await picture();
    const slider = w.locator('[data-masque-control="freq"] input');
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    await waitFor("the slider's frame never replaced the picture", picture, (s) => s !== p0 && s.startsWith("blob:"));
    await waitFor("the value cell never followed the slider", valueText, (t) => t !== v0 && /1\.5/.test(t));
    // The slider keeps the keyboard once its frame has landed, so the next step moves it on.
    const p1a = await picture();
    await page.keyboard.press("ArrowRight");
    await waitFor("a second key step after the frame landed did nothing", picture, (s) => s !== p1a);
    const v1 = await waitFor("the value cell never followed the second step", valueText, (t) => /2\.0/.test(t));
    const p1 = await picture();
    await w.locator('[data-masque-control="dots"] input').click();
    await waitFor("the toggle's frame never replaced the picture", picture, (s) => s !== p1);
    await waitFor("the value cell never followed the toggle", valueText, (t) => t !== v1 && /true/.test(t));
    const note = await w.evaluate(() => document.querySelector(".ip-host").dataset.masqueOnchangeError || null);
    if (note) throw new Error(`controls_wave: the overlay says ${JSON.stringify(note)}`);
    if (await missShown(w) || await missShown(v)) throw new Error("controls_wave: a recorded setting shows the not-computed note");
    if (frameReqs.length < 2) throw new Error(`controls_wave fetched ${frameReqs.length} frame files`);
    const bar = (frame) => frame.evaluate(() => {
      const a = document.querySelector(".masque-download");
      return { shown: !!a && a.getClientRects().length > 0, href: a ? a.href : null };
    });
    const [wb, vb] = [await bar(w), await bar(v)];
    if (!wb.shown || vb.shown) throw new Error(`controls_wave: download link shown in widget part ${wb.shown}, value part ${vb.shown}`);
    const dl = await page.request.get(wb.href);
    const body = await dl.text();
    if (!dl.ok() || !body.startsWith("### A Pluto.jl notebook ###") || body.includes("PLUTO_MANIFEST_TOML_CONTENTS") || body.includes("PLUTO_PLAYER_TOML_CONTENTS")) {
      throw new Error(`controls_wave: the download (${dl.status()}) is not the notebook without its manifest and player TOML`);
    }
    page.off("request", onReq);
    console.log(`E2E OK [docs player] — onchange replay: the slider and the toggle redrew controls_wave from ${frameReqs.length} fetched frame files, the value part followed, and the download is the notebook`);
  }

  // Widgets shown by Documenter `@example` blocks, with no Pluto (#298): two CairoMakie and
  // one WGLMakie on one page, so no widget's script may collide with another's. Every one
  // mounts, the WGLMakie one draws its canvas, hovering a point with the real pointer shows
  // its tooltip, and the page logs no errors.
  {
    const p = existsSync(join(root, "publish.html")) ? "/publish.html" : "/publish/";
    const before = consoleLog.length;
    await page.goto(`http://127.0.0.1:${server.address().port}${base}${p.slice(1)}`, { waitUntil: "load" });
    await page.waitForFunction(() => {
      const hosts = [...document.querySelectorAll(".ip-host")];
      const mounted = (h) => [...h.querySelectorAll("*")].some((el) => el.shadowRoot?.querySelector(".surface"));
      return hosts.length === 3 && hosts.every(mounted) && !!hosts[2].querySelector("canvas");
    }, null, { timeout: 60000 }).catch(async () => {
      const st = await page.evaluate(() => [...document.querySelectorAll(".ip-host")].map((h) =>
        `surface=${[...h.querySelectorAll("*")].some((el) => el.shadowRoot?.querySelector(".surface"))} canvas=${!!h.querySelector("canvas")} text=${JSON.stringify(h.innerText.trim().slice(0, 80))}`));
      throw new Error(`@example widgets: expected 3 mounted overlays (the third a WGLMakie canvas), found ${st.length} hosts [${st.join("; ")}] | ${consoleLog.slice(before).join(" | ")}`);
    });
    const host = page.locator(".ip-host").first();
    await host.scrollIntoViewIfNeeded();
    // The DocumenterVitepress extension writes the widget without a script (#668): the
    // manifest is JSON in an attribute. Read the scatter's first point from it.
    const pt = await host.evaluate((h) => {
      if (h.querySelector("script")) throw new Error("the CairoMakie widget has a <script>");
      const man = JSON.parse(h.dataset.masqueManifest);
      const layer = man.layers.find((l) => l.id === "scatter");
      const r = h.querySelector("img").getBoundingClientRect();
      const s = r.width / man.width;
      const q = layer.q ?? 1; // circles ship in quarter px (#588)
      return { x: r.x + (layer.geometry[0] / q) * s, y: r.y + (layer.geometry[1] / q) * s };
    });
    let tip = "";
    for (let a = 0; a < 10 && !tip; a++) {
      await page.mouse.move(pt.x + 30, pt.y + 30);
      await page.mouse.move(pt.x, pt.y);
      await sleep(150);
      tip = await host.evaluate((h) => {
        let sr = null; h.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
        const t = sr && sr.querySelector(".masque-tip");
        return t && t.classList.contains("show") ? t.innerText.trim() : "";
      });
    }
    if (!tip) throw new Error("@example widget: hovering the first point showed no tooltip");
    const errs = consoleLog.slice(before).filter((l) => l.startsWith("pageerror:") || (l.startsWith("error:") && !(l.includes("Failed to load resource") && l.includes("404"))));
    if (errs.length) throw new Error(`@example widgets logged errors: ${errs.join(" | ")}`);
    console.log(`E2E OK [docs @example] — 3 widgets mounted without Pluto (one WGLMakie), hover tooltip ${JSON.stringify(tip)}`);

    // Each CairoMakie widget mounts once, and the overlay script loads once for the page.
    const once = await page.evaluate(() => ({
      surfaces: [...document.querySelectorAll(".ip-host")].slice(0, 2).map((h) =>
        [...h.querySelectorAll("*")].filter((el) => el.shadowRoot?.querySelector(".surface")).length),
      loads: Object.keys(window.__masqueLoads || {}).length,
    }));
    if (once.surfaces.some((n) => n !== 1) || once.loads !== 1) throw new Error(`@example widgets: overlays per widget ${JSON.stringify(once.surfaces)}, overlay loads ${once.loads}`);
    console.log("E2E OK [docs @example] — each widget mounts once, from one load of the overlay script");

    // With scripts off, the same page shows each widget's plain figure.
    const noJs = await browser.newContext({ javaScriptEnabled: false });
    const page3 = await noJs.newPage();
    await page3.goto(`http://127.0.0.1:${server.address().port}${base}${p.slice(1)}`, { waitUntil: "load" });
    const widths = await page3.evaluate(() => [...document.querySelectorAll(".ip-host img")].map((i) => i.naturalWidth));
    await noJs.close();
    if (widths.length !== 2 || !widths.every((w) => w > 0)) throw new Error(`@example widgets with scripts off: image widths ${JSON.stringify(widths)}`);
    console.log("E2E OK [docs @example] — with scripts off, both widgets show their figure");

    // Reached by the site's own navigation, the page mounts its widgets again (#668).
    await page.goto(`http://127.0.0.1:${server.address().port}${base}`, { waitUntil: "load" });
    await page.locator(`a[href*="publish"]:visible`).first().click();
    await page.waitForFunction(() => {
      const hosts = [...document.querySelectorAll(".ip-host")].slice(0, 2);
      return hosts.length === 2 && hosts.every((h) => [...h.querySelectorAll("*")].some((el) => el.shadowRoot?.querySelector(".surface")));
    }, null, { timeout: 30000 }).catch(() => {
      throw new Error(`@example widgets: after navigating to the page, the CairoMakie widgets did not mount (${page.url()})`);
    });
    console.log("E2E OK [docs @example] — reached by the site's navigation, both widgets mount");

    // Leaving the page by the site's navigation takes those overlays down (#668).
    await page.evaluate(() => { window.__masqueLeft = [...document.querySelectorAll(".ip-host")].slice(0, 2); });
    await page.locator(`.VPNavBarTitle a:visible`).first().click();
    await page.waitForFunction(() => window.__masqueLeft.every((h) => h.masqueDead), null, { timeout: 10000 }).catch(async () => {
      const st = await page.evaluate(() => ({ url: location.href, dead: window.__masqueLeft.map((h) => !!h.masqueDead), left: !!window.__masqueLeft }));
      throw new Error(`@example widgets: after leaving the page by its navigation, overlays still up ${JSON.stringify(st)}`);
    });
    console.log("E2E OK [docs @example] — leaving the page by the site's navigation takes its overlays down");
  }

  // The page stays where the reader is while its players load. A `#segment=` address once
  // made Pluto's frontend scroll the page to the player, and a player's height written by
  // hand moved the text when it drew; the build now reserves it (measure_players.mjs).
  const still = await browser.newContext({ locale: "en-US", timezoneId: "UTC", viewport: { width: 390, height: 844 } });
  const page4 = await still.newPage();
  await page4.route(PLUTO_FRONTEND, async (route) => {
    const file = localPlutoAsset(route.request().url());
    if (file) await route.fulfill({ path: file });
    else await route.continue();
  });
  await page4.addInitScript(() => {
    window.masqueScrolls = [];
    window.masqueShift = 0;
    addEventListener("scroll", () => window.masqueScrolls.push(Math.round(scrollY)));
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.masqueShift += e.value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page4.goto(url, { waitUntil: "domcontentloaded" });
  await page4.waitForFunction(() => [...document.querySelectorAll("iframe[data-masque-embed]")].every((f) => {
    const d = f.contentDocument;
    return d && d.querySelector("pluto-notebook pluto-cell");
  }), null, { timeout: 30000 }).catch(() => {
    throw new Error("the getting started players never drew");
  });
  await sleep(2000);
  const settle = await page4.evaluate(() => ({ scrolls: window.masqueScrolls, shift: window.masqueShift }));
  await still.close();
  if (settle.scrolls.length) throw new Error(`the page scrolled itself while its players loaded: ${settle.scrolls.join(", ")}`);
  if (settle.shift > 0.1) throw new Error(`the page moved by ${settle.shift.toFixed(3)} (layout shift) while its players loaded`);
  console.log(`E2E OK [docs layout] — the page stays put while its players load (layout shift ${settle.shift.toFixed(3)})`);

  // A click from the home page loads the next page without a page load, so its players
  // and clips must start without DOMContentLoaded: the player mounts and draws, and the
  // autoplay clip plays.
  const nav = await browser.newContext({ locale: "en-US", timezoneId: "UTC", viewport: { width: 1280, height: 860 } });
  const page5 = await nav.newPage();
  await page5.route(PLUTO_FRONTEND, async (route) => {
    const file = localPlutoAsset(route.request().url());
    if (file) await route.fulfill({ path: file });
    else await route.continue();
  });
  await page5.goto(`http://127.0.0.1:${server.address().port}${base}`, { waitUntil: "load" });
  await page5.evaluate(() => { window.masqueNoReload = true; });
  await page5.locator(".VPFeature", { hasText: "Selections as a variable" }).first().click();
  await page5.waitForURL(/\/selection/);
  await page5.locator("iframe[data-masque-embed]").first().evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page5.waitForFunction(() => {
    const f = document.querySelector("iframe[data-masque-embed]");
    const d = f && f.contentDocument;
    return d && d.querySelector("pluto-notebook pluto-cell");
  }, null, { timeout: 30000 }).catch(() => {
    throw new Error("after a click from the home page, the selection page's player never drew");
  });
  await page5.locator("video").first().evaluate((el) => el.scrollIntoView({ block: "center" }));
  const clip = await page5.waitForFunction(() => {
    const v = document.querySelector("video");
    return v && !v.paused && v.currentTime > 0 && { src: v.currentSrc, reload: !window.masqueNoReload };
  }, null, { timeout: 15000 }).then((h) => h.jsonValue()).catch(() => null);
  await nav.close();
  if (!clip) throw new Error("after a click from the home page, the selection page's clip did not play");
  if (clip.reload) throw new Error("the click from the home page reloaded the page instead of navigating in place");
  console.log("E2E OK [docs navigation] — after a click from the home page, the next page's player drew and its clip played, with no page load");

  // A guide clip stands still for a reader who asks for reduced motion (#693): on its poster,
  // paused, with its controls, and nothing of the clip downloads until they press play. A
  // reader who allows motion again mid-visit sees it play, and asking for reduced motion again
  // pauses it. Clips further down download nothing before they come near the screen.
  {
    const rm = await browser.newContext({ locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce", viewport: { width: 1280, height: 860 } });
    const page7 = await rm.newPage();
    const clips = [];
    page7.on("request", (r) => { if (/\.mp4(\?|$)/.test(r.url())) clips.push(r.url()); });
    const p = existsSync(join(root, "view.html")) ? "/view.html" : "/view/";
    await page7.goto(`http://127.0.0.1:${server.address().port}${base}${p.slice(1)}`, { waitUntil: "load" });
    const clip = page7.locator("video#masque-view-clip");
    await clip.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page7.waitForFunction(() => document.querySelector("video#masque-view-clip")?.dataset.masqueLoopStarted, null, { timeout: 10000 })
      .catch(() => { throw new Error("reduced motion: the view page's clip was never set up"); });
    await sleep(1500);
    const still = await clip.evaluate((v) => ({
      paused: v.paused, t: v.currentTime, controls: v.controls, autoplay: v.autoplay,
      poster: v.poster,
      h: v.getBoundingClientRect().height,
    }));
    const posterOk = await page7.evaluate(async (src) => (await fetch(src)).ok, still.poster);
    if (!still.paused || still.t > 0) throw new Error(`reduced motion: the view page's clip played (${JSON.stringify(still)})`);
    if (!still.controls) throw new Error("reduced motion: the view page's clip lost its controls");
    if (still.autoplay) throw new Error("the view page's clip still has autoplay");
    if (!still.poster || !posterOk) throw new Error(`reduced motion: the view page's clip has no poster to stand on (${still.poster})`);
    if (still.h < 100) throw new Error(`the view page's clip keeps no space for itself (${still.h}px)`);
    if (clips.length) throw new Error(`reduced motion: clips downloaded before anyone pressed play: ${clips.join(", ")}`);
    await page7.emulateMedia({ reducedMotion: "no-preference" });
    const played = await page7.waitForFunction(() => {
      const v = document.querySelector("video#masque-view-clip");
      return v && !v.paused && v.currentTime > 0;
    }, null, { timeout: 15000 }).then(() => true).catch(() => false);
    if (!played) throw new Error("after the reader allowed motion again, the view page's clip did not play");
    await page7.emulateMedia({ reducedMotion: "reduce" });
    const paused = await page7.waitForFunction(() => document.querySelector("video#masque-view-clip")?.paused, null, { timeout: 5000 })
      .then(() => true).catch(() => false);
    if (!paused) throw new Error("after the reader asked for reduced motion again, the view page's clip kept playing");
    // Vite renames assets with a content hash (view-pan.BRgcNV8Z.mp4).
    const others = clips.filter((u) => !/\/view-pan(\.[\w-]+)?\.mp4(\?|$)/.test(u));
    await rm.close();
    if (others.length) throw new Error(`clips further down the view page downloaded before they came near the screen: ${others.join(", ")}`);
    console.log("E2E OK [docs clips] — with reduced motion a guide clip stands on its poster with controls and downloads nothing; it plays and pauses as the setting changes");
  }

  // One slow file (here the player's fonts, which never arrive) holds the player's load event
  // back after it has drawn. The page keeps the player rather than swapping it for the text
  // twin when the load event is late, and the player is dark from its first cell: it reads
  // the site's theme itself, so a lazy player scrolled to late is never light either.
  {
    const slow = await browser.newContext({ locale: "en-US", timezoneId: "UTC", colorScheme: "dark" });
    const page6 = await slow.newPage();
    await page6.route(PLUTO_FRONTEND, async (route) => {
      const file = localPlutoAsset(route.request().url());
      if (file) await route.fulfill({ path: file });
      else await route.continue();
    });
    await page6.route(/\.woff2?(\?|$)/, () => {}); // never answered
    // In each player, note whether it was already dark when its first cell drew.
    await page6.addInitScript(() => {
      if (!location.pathname.includes("/embeds/")) return;
      new MutationObserver((_, obs) => {
        if (!document.querySelector("pluto-cell")) return;
        window.masqueDarkAtFirstCell = document.documentElement.classList.contains("pluto-dark");
        obs.disconnect();
      }).observe(document, { childList: true, subtree: true });
    });
    await page6.goto(url, { waitUntil: "domcontentloaded" });
    await page6.locator("#masque-gs-quickstart").evaluate((el) => el.scrollIntoView({ block: "center" }));
    await sleep(22000); // past the page's 20 s wait for a load event
    const st = await page6.evaluate(() => {
      const el = document.getElementById("masque-gs-quickstart");
      const wrap = el.closest(".masque-embed-wrap");
      const doc = el.contentDocument;
      return {
        shown: wrap.style.display !== "none",
        twin: wrap.nextElementSibling.classList.contains("masque-fallback-active"),
        cells: doc ? doc.querySelectorAll("pluto-cell").length : -1,
        dark: !!doc && doc.documentElement.classList.contains("pluto-dark"),
        darkFirst: el.contentWindow.masqueDarkAtFirstCell,
      };
    });
    await slow.close();
    if (!st.shown || st.twin || st.cells < 1 || !st.dark || st.darkFirst !== true) throw new Error(`a player held back by a slow file: ${JSON.stringify(st)}`);
    console.log(`E2E OK [docs player] — a slow file holds the load event back: the drawn player (${st.cells} cells) stays, dark from its first cell`);
  }

  // Pluto's frontend unreachable: the iframe never draws a cell, so the page hides it and
  // opens the text twin, whose code, idle figure, and readout need no CDN.
  const blocked = await browser.newContext({ locale: "en-US", timezoneId: "UTC" });
  const page2 = await blocked.newPage();
  await page2.route(/https:\/\/cdn\.jsdelivr\.net\//, (route) => route.abort());
  await page2.goto(url, { waitUntil: "domcontentloaded" });
  await page2.locator("#masque-gs-quickstart").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page2.waitForFunction(() => {
    const wrap = document.getElementById("masque-gs-quickstart").closest(".masque-embed-wrap");
    const twin = wrap.nextElementSibling;
    return getComputedStyle(wrap).display === "none" && twin && twin.open;
  }, null, { timeout: 30000 }).catch(() => {
    throw new Error("with jsDelivr blocked, the quick start iframe never gave way to its text twin");
  });
  const twin = await page2.evaluate(async () => {
    const d = document.getElementById("masque-gs-quickstart").closest(".masque-embed-wrap").nextElementSibling;
    const img = d.querySelector("img");
    if (img && !img.complete) await new Promise((r) => { img.onload = img.onerror = r; });
    return {
      text: d.innerText,
      codeBlocks: d.querySelectorAll("pre code").length,
      img: img ? img.naturalWidth : -1,
    };
  });
  // The page shows the notebook in two segments: the figure cell, then the value's cells.
  const figureTwin = await page2.evaluate(() => {
    const d = document.getElementById("masque-gs-figure").closest(".masque-embed-wrap").nextElementSibling;
    return d && d.matches("details") ? d.textContent : "";
  });
  if (!figureTwin.includes("interactables(s; payloads = points)") || !twin.text.includes("@bind sel masque(fig, pts)")) {
    throw new Error(`text twins are missing the quick start code: ${JSON.stringify([figureTwin.slice(0, 200), twin.text.slice(0, 200)])}`);
  }
  if (!twin.text.includes("click a point")) throw new Error("text twin is missing the idle readout");
  if (!(twin.img > 0)) throw new Error(`text twin's idle figure did not load (naturalWidth ${twin.img})`);
  // The site's search finds the quick start's code, which only the text twin holds as text.
  await page2.locator(".VPNavBarSearch button").first().click();
  await page2.locator(".VPLocalSearchBox input").fill("interactables payloads points");
  const hit = await page2.waitForFunction(() => [...document.querySelectorAll(".VPLocalSearchBox .result")]
    .map((a) => a.getAttribute("href") || "").find((h) => h.includes("getting-started")), null, { timeout: 15000 })
    .then((h) => h.jsonValue()).catch(() => null);
  await blocked.close();
  if (!hit) throw new Error("the site's search does not find the quick start's code on the getting started page");
  console.log(`E2E OK [docs player] — CDN blocked: text twin opened (${twin.codeBlocks} code blocks, figure ${twin.img}px), and search finds its code (${hit})`);
} catch (e) {
  failed = e;
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error("E2E FAIL:", failed.message); process.exit(1); }
