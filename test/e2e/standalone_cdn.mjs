// Pages of two widgets that load the overlay script from jsDelivr (#311; pages from
// standalone_cdn.jl). With jsDelivr serving this checkout's bundle, both widgets mount from
// one request and hovering a point shows its tooltip: with their own scripts, with the
// script-free form mounted from each picture (#668), and with that form mounted by the loader
// in `<head>`. With the script altered, or the request blocked, each widget stays a plain
// figure and the page throws no error.
//
//   node standalone_cdn.mjs <dir with page.html, cdn.txt>

import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: node standalone_cdn.mjs <dir>");
  process.exit(2);
}
const pages = Object.fromEntries(["page", "scriptfree", "head"].map((n) => [n, readFileSync(join(dir, `${n}.html`), "utf8")]));
const cdn = readFileSync(join(dir, "cdn.txt"), "utf8").trim();
const assets = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "assets");
const bundle = readFileSync(join(assets, "overlay.js"));
const loader = readFileSync(join(assets, "masque-loader.js"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch();
const mounted = (p) => p.evaluate(() => [...document.querySelectorAll(".ip-host")].map((h) => [...h.querySelectorAll("*")].some((el) => el.shadowRoot?.querySelector(".surface"))));

async function open(serve, body = pages.page) {
  const ctx = await browser.newContext({ locale: "en-US", timezoneId: "UTC" });
  const p = await ctx.newPage();
  const log = [];
  p.on("console", (m) => log.push(`${m.type()}: ${m.text()}`));
  p.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));
  let requests = 0;
  await p.route("http://masque.test/", (r) => r.fulfill({ contentType: "text/html", body }));
  await p.route("http://masque.test/masque-loader.js", (r) => r.fulfill({ contentType: "application/javascript", body: loader }));
  await p.route(cdn, (r) => { requests++; return serve(r); });
  await p.goto("http://masque.test/", { waitUntil: "load" });
  return { ctx, p, log, requests: () => requests };
}

const serveBundle = (r) => r.fulfill({
  contentType: "application/javascript; charset=utf-8",
  headers: { "access-control-allow-origin": "*" },
  body: bundle,
});

try {
  for (const [what, body] of [["own scripts", pages.page], ["script-free, from the picture", pages.scriptfree], ["script-free, loader in <head>", pages.head]]) {
    const { ctx, p, log, requests } = await open(serveBundle, body);
    await p.waitForFunction(() => [...document.querySelectorAll(".ip-host")].every((h) => [...h.querySelectorAll("*")].some((el) => el.shadowRoot?.querySelector(".surface"))), null, { timeout: 20000 })
      .catch(() => { throw new Error(`widgets never mounted from the CDN script | ${log.join(" | ")}`); });
    if (requests() !== 1) throw new Error(`${what}: expected one request for the overlay script, saw ${requests()}`);
    const host = p.locator(".ip-host").first();
    const pt = await host.evaluate((h) => {
      const man = JSON.parse(h.dataset.masqueManifest ?? h.querySelector("script").textContent.match(/mount\(img, (.*), new Promise/s)[1]);
      const layer = man.layers.find((l) => l.id === "scatter");
      const r = h.querySelector("img").getBoundingClientRect();
      const s = r.width / man.width;
      const q = layer.q ?? 1; // circles ship in quarter px (#588)
      return { x: r.x + (layer.geometry[0] / q) * s, y: r.y + (layer.geometry[1] / q) * s };
    });
    let tip = "";
    for (let a = 0; a < 10 && !tip; a++) {
      await p.mouse.move(pt.x + 30, pt.y + 30);
      await p.mouse.move(pt.x, pt.y);
      await sleep(150);
      tip = await host.evaluate((h) => {
        let sr = null; h.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) sr = el.shadowRoot; });
        const t = sr && sr.querySelector(".masque-tip");
        return t && t.classList.contains("show") ? t.innerText.trim() : "";
      });
    }
    if (!tip) throw new Error(`${what}: hovering the first point showed no tooltip`);
    const errs = log.filter((l) => l.startsWith("pageerror:") || l.startsWith("error:"));
    if (errs.length) throw new Error(`${what}: page logged errors: ${errs.join(" | ")}`);
    const overlays = await p.evaluate(() => [...document.querySelectorAll(".ip-host")].map((h) => [...h.querySelectorAll("*")].filter((el) => el.shadowRoot?.querySelector(".surface")).length));
    if (overlays.some((n) => n !== 1)) throw new Error(`${what}: overlays per widget ${JSON.stringify(overlays)}`);
    console.log(`E2E OK [CDN] — ${what}: 2 widgets mounted once each from 1 script request, hover tooltip ${JSON.stringify(tip)}`);

    // A widget added after the page loaded, as a site's own navigation adds one, mounts too.
    if (body !== pages.page) {
      const late = await p.evaluate(async (html) => {
        const parsed = new DOMParser().parseFromString(html, "text/html");
        const copy = document.importNode(parsed.querySelector(".ip-host"), true);
        document.body.appendChild(copy);
        for (let i = 0; i < 50; i++) {
          if ([...copy.querySelectorAll("*")].some((el) => el.shadowRoot?.querySelector(".surface"))) return true;
          await new Promise((r) => setTimeout(r, 100));
        }
        return false;
      }, body);
      if (!late) throw new Error(`${what}: a widget added later did not mount`);
      console.log(`E2E OK [CDN] — ${what}: a widget added later mounts`);

      // Dropping a widget from the page takes its overlay down, so a site's navigation
      // doesn't leave listeners behind; a widget moved within the page keeps its overlay.
      const dropped = await p.evaluate(async () => {
        const [moved, gone] = document.querySelectorAll(".ip-host");
        document.body.appendChild(moved);
        gone.remove();
        for (let i = 0; i < 20 && !gone.masqueDead; i++) await new Promise((r) => setTimeout(r, 50));
        return { gone: !!gone.masqueDead, moved: !moved.masqueDead };
      });
      if (!dropped.gone || !dropped.moved) throw new Error(`${what}: after a drop and a move ${JSON.stringify(dropped)}`);
      console.log(`E2E OK [CDN] — ${what}: a dropped widget's overlay is taken down, a moved one stays`);
    }

    // The classic Jupyter Notebook inserts output HTML inertly and runs each script from
    // `<head>` (jQuery's globalEval). The widget must still find its own host and mount.
    if (body === pages.page) {
      const headMounted = await p.evaluate(async () => {
        const src = document.querySelector(".ip-host");
        const html = src.outerHTML.split(src.id).join("masque-headcopy");
        const box = document.createElement("div");
        document.body.appendChild(box);
        box.innerHTML = html;
        for (const old of box.querySelectorAll("script")) {
          const s = document.createElement("script");
          s.text = old.textContent;
          document.head.appendChild(s).remove();
        }
        for (let i = 0; i < 50; i++) {
          if ([...document.getElementById("masque-headcopy").querySelectorAll("*")].some((el) => el.shadowRoot?.querySelector(".surface"))) return true;
          await new Promise((r) => setTimeout(r, 100));
        }
        return false;
      });
      if (!headMounted) throw new Error("a script run from <head> did not mount its host");
      console.log("E2E OK [CDN] — a script run from <head>, as in the classic Jupyter Notebook, mounts its host");
    }
    await ctx.close();
  }

  for (const [what, serve, body] of [
    ["an altered script", (r) => r.fulfill({ contentType: "application/javascript", headers: { "access-control-allow-origin": "*" }, body: bundle.toString() + "\n//x" }), pages.page],
    ["a blocked request", (r) => r.abort(), pages.page],
    ["script-free, an altered script", (r) => r.fulfill({ contentType: "application/javascript", headers: { "access-control-allow-origin": "*" }, body: bundle.toString() + "\n//x" }), pages.scriptfree],
    ["script-free, a blocked request", (r) => r.abort(), pages.scriptfree],
  ]) {
    const { ctx, p, log } = await open(serve, body);
    await sleep(1000);
    const m = await mounted(p);
    const imgs = await p.evaluate(() => [...document.querySelectorAll(".ip-host img")].map((i) => i.naturalWidth));
    if (m.length !== 2 || m.some(Boolean)) throw new Error(`${what}: expected no overlays, got ${JSON.stringify(m)}`);
    if (!imgs.every((w) => w > 0)) throw new Error(`${what}: figures missing, widths ${JSON.stringify(imgs)}`);
    if (log.some((l) => l.startsWith("pageerror:"))) throw new Error(`${what}: page threw | ${log.join(" | ")}`);
    if (log.filter((l) => l.includes("overlay script didn't load")).length !== 2) throw new Error(`${what}: expected a warning per widget | ${log.join(" | ")}`);
    console.log(`E2E OK [CDN] — ${what}: both widgets show their plain figure`);
    await ctx.close();
  }
} finally {
  await browser.close();
}
