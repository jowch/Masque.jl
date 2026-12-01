// Mounts Masque widgets written as plain HTML, with no <script> of their own (the
// DocumenterVitepress extension, #668). Each widget is a `.ip-host` holding the figure's <img>,
// its manifest as JSON in `data-masque-manifest`, and where to get the overlay script for its
// own Masque version: `data-masque-src` (+ `data-masque-integrity`), or the script itself in
// `data-masque-code` for a git checkout. The widget's <img> runs this file from its `onload`;
// a site can also load it in <head>, which needs no inline code. Either way it mounts every
// widget on the page once, now and as pages add them, and takes an overlay down once the page
// drops its widget, as a site's own navigation does. The <img> gets this file without its
// comment lines, one statement per line, so keep every comment on a line of its own.
(function () {
  if (window.__masqueMount) return;
  var SEL = ".ip-host[data-masque-manifest]";
  var loads = window.__masqueLoads || (window.__masqueLoads = {});
  function overlay(host) {
    var src = host.getAttribute("data-masque-src");
    var key = src || "inline:" + (host.getAttribute("data-masque-key") || "");
    if (!loads[key]) {
      loads[key] = new Promise(function (ok, fail) {
        var s = document.createElement("script");
        if (src) {
          s.src = src;
          var sri = host.getAttribute("data-masque-integrity");
          if (sri) { s.integrity = sri; s.crossOrigin = "anonymous"; }
          s.onload = function () { ok(window.Masque); };
          s.onerror = fail;
          document.head.appendChild(s);
        } else {
          s.text = host.getAttribute("data-masque-code") || "";
          document.head.appendChild(s);
          window.Masque ? ok(window.Masque) : fail(new Error("no overlay script"));
        }
      });
    }
    return loads[key];
  }
  // NaN and ±Infinity have no JSON spelling; the manifest writes them as these strings.
  var SPECIAL = { "\u0000NaN": NaN, "\u0000Inf": Infinity, "\u0000-Inf": -Infinity };
  function revive(k, v) { return typeof v === "string" && v in SPECIAL ? SPECIAL[v] : v; }
  function mount(host) {
    var img = host && host.querySelector("img");
    if (!img || host.__masqueMounted) return;
    host.__masqueMounted = true;
    var manifest = JSON.parse(host.getAttribute("data-masque-manifest"), revive);
    // The overlay's listeners live on window; resolving this takes them down (see drop).
    var gone = new Promise(function (ok) { host.__masqueDrop = ok; });
    overlay(host).then(function (Masque) {
      Masque.mount(img, manifest, gone, null);
    }, function () {
      console.warn("Masque: the overlay script didn't load, so this figure has no hover.");
    });
  }
  function scan(node) {
    if (node.nodeType !== 1) return;
    var host = node.closest(SEL);
    if (host) mount(host);
    node.querySelectorAll(SEL).forEach(mount);
  }
  function drop(node) {
    if (node.nodeType !== 1) return;
    var hosts = Array.prototype.slice.call(node.querySelectorAll(SEL));
    if (node.matches(SEL)) hosts.push(node);
    hosts.forEach(function (host) {
      // A widget the page moved rather than dropped is back in the document by now.
      if (host.isConnected || !host.__masqueDrop) return;
      host.__masqueDrop();
      host.__masqueDrop = null;
      host.__masqueMounted = false;
    });
  }
  window.__masqueMount = mount;
  scan(document.documentElement);
  new MutationObserver(function (records) {
    records.forEach(function (r) { r.removedNodes.forEach(drop); r.addedNodes.forEach(scan); });
  }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", function () { scan(document.documentElement); });
})();
