// Cell-series players: `<iframe data-masque-embed="<name>">` loads `embeds/<name>.html`,
// follows the page's light/dark theme, and falls back to the player's text twin when it
// cannot render.
//
// The text twin is the `details` block (`Main.masque_fallback` in docs/make.jl) right after
// the iframe's `.masque-embed-wrap`. A `pluto_html` player draws its cells only once Pluto's
// frontend loads from jsDelivr. If no `pluto-cell` appears within LOAD_GRACE_MS of the
// iframe's load event, or within HANG_MS of scrolling into view when the load event never
// comes, the iframe is hidden and the twin opens. A player that renders within GIVE_UP_MS
// swaps back. The cells decide, not the load event: one slow file can hold the load event
// back long after the player has drawn, and that player must stay (and get its theme).
//
// `data-masque-segment="<name>"` shows one segment of the notebook (`docs/player_segments.jl`).
// The iframes of one notebook share its value: the one showing the widget posts each value
// here, and this passes it to the others, and to one that loads later.
//
// Vitepress swaps pages without reloading, so players are mounted as they enter the document,
// not once at load.

const LOAD_GRACE_MS = 8000
const HANG_MS = 20000
const GIVE_UP_MS = 60000

const isDocDark = () => document.documentElement.classList.contains('dark')

function frameDoc(el: HTMLIFrameElement): Document | null {
  try {
    return el.contentDocument
  } catch {
    return null
  }
}

function textTwin(wrap: Element | null): HTMLDetailsElement | null {
  const next = wrap && wrap.nextElementSibling
  return next && next.matches('details.details') ? (next as HTMLDetailsElement) : null
}

function mount(el: HTMLIFrameElement, base: string) {
  const wrap = (el.closest('.masque-embed-wrap') as HTMLElement | null) || el
  const twin = textTwin(wrap)
  let rendered = false
  let loaded = false

  function pushTheme() {
    const doc = frameDoc(el)
    if (doc && doc.documentElement) doc.documentElement.classList.toggle('pluto-dark', isDocDark())
  }

  function showPlayer() {
    rendered = true
    wrap.style.display = ''
    if (twin && twin.classList.contains('masque-fallback-active')) {
      twin.classList.remove('masque-fallback-active')
      twin.open = false
    }
  }

  function showTwin() {
    if (rendered || !twin) return
    wrap.style.display = 'none'
    twin.classList.add('masque-fallback-active')
    twin.open = true
  }

  // true: the player drew its cells. null: cannot tell (a file:// build keeps the iframe
  // cross-origin), so leave the player alone.
  function drew(): boolean | null {
    const doc = frameDoc(el)
    if (!doc) return null
    return !!doc.querySelector('pluto-cell')
  }

  el.addEventListener('load', () => {
    const doc = frameDoc(el)
    if (doc && doc.URL === 'about:blank') return
    loaded = true
    pushTheme()
    const t0 = Date.now()
    ;(function poll() {
      if (!el.isConnected) return
      const d = drew()
      if (d === null || d) return showPlayer()
      const waited = Date.now() - t0
      if (waited > LOAD_GRACE_MS) showTwin()
      if (waited < GIVE_UP_MS) setTimeout(poll, 250)
    })()
  })

  // Before the load event, watch for the cells, so a drawn player gets its theme and counts as
  // rendered even while a slow file holds the load event back.
  // The clock starts when the frame's document does: a lazy player only loads once the
  // reader scrolls near it.
  let t0 = 0
  ;(function early() {
    if (!el.isConnected || rendered || loaded) return
    const doc = frameDoc(el)
    if (doc && doc.URL !== 'about:blank') {
      if (drew()) {
        pushTheme()
        return showPlayer()
      }
      t0 = t0 || Date.now()
    }
    if (!t0 || Date.now() - t0 < GIVE_UP_MS) setTimeout(early, 250)
  })()

  if (twin && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      io.disconnect()
      setTimeout(() => {
        if (!loaded && drew() !== true) showTwin()
      }, HANG_MS)
    })
    io.observe(wrap)
  }

  themed.add(el)
  const segment = el.getAttribute('data-masque-segment')
  el.src = base + 'embeds/' + el.getAttribute('data-masque-embed') + '.html' +
    (segment ? "?segment=" + encodeURIComponent(segment) : '')
}

// Every mounted player, so one observer on <html> can pass theme changes to each.
const themed = new Set<HTMLIFrameElement>()

// Embed name => the last value its widget posted, as { value }.
const latest: Record<string, { value: unknown }> = {}

const players = () => Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe[data-masque-embed]'))

function relay(el: HTMLIFrameElement, value: unknown) {
  if (el.contentWindow) el.contentWindow.postMessage({ masque: 'bond-relay', value }, '*')
}

// `base` is the site's base path with its trailing slash (`/Masque.jl/stable/`).
export function setupMasqueEmbeds(base: string) {
  window.addEventListener('message', (e) => {
    const d = e.data
    if (!d || (d.masque !== 'bond' && d.masque !== 'ready')) return
    const all = players()
    const from = all.find((el) => el.contentWindow === e.source)
    if (!from) return
    const name = from.getAttribute('data-masque-embed') as string
    if (d.masque === 'ready') {
      if (latest[name]) relay(from, latest[name].value)
      return
    }
    latest[name] = { value: d.value }
    all.forEach((el) => {
      if (el !== from && el.getAttribute('data-masque-embed') === name) relay(el, d.value)
    })
  })

  new MutationObserver(() => {
    themed.forEach((el) => {
      if (!el.isConnected) return themed.delete(el)
      const doc = frameDoc(el)
      if (doc && doc.documentElement) doc.documentElement.classList.toggle('pluto-dark', isDocDark())
    })
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })

  const mountNew = () => {
    players().forEach((el) => {
      if (el.dataset.masqueMounted) return
      el.dataset.masqueMounted = '1'
      mount(el, base)
    })
  }
  new MutationObserver(mountNew).observe(document.body, { childList: true, subtree: true })
  requestAnimationFrame(mountNew)
}
