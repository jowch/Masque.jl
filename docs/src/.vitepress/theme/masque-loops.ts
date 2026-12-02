// Loops lower on a page: `<video class="masque-loop" preload="none" muted loop playsinline>`
// downloads nothing until it comes near the screen, then plays. An `autoplay` video downloads
// with the page, so on a slow connection it competes with the page's notebook players.
//
// The guides' clips, `<video class="masque-guide-clip" preload="none" poster=… controls muted
// loop playsinline>`, start the same way and keep their controls, so a reader can pause them,
// scrub, or play one that stands still.
//
// Vitepress swaps pages without reloading, so loops are watched as they enter the document.
//
// No loop or clip has `autoplay`: it starts from here, and only when the reader allows motion.
// With reduced motion it shows its poster, and the browser's controls (a Home loop's only when
// the reader reaches for it), so they can play it.

const REDUCE = '(prefers-reduced-motion: reduce)'
const LOOPS = 'video.masque-hero-loop, video.masque-loop, video.masque-guide-clip'
// The ones that wait to be scrolled near before they start.
const LAZY = 'video.masque-loop[preload="none"], video.masque-guide-clip'

function reducedMotion() {
  return typeof matchMedia === 'function' && matchMedia(REDUCE).matches
}

// Start a loop, or, with reduced motion, leave it still. A guide clip keeps its controls either
// way, and with reduced motion pauses where it is (a reader who changes the setting mid-clip
// sees that frame, not the poster). A still Home loop shows the browser's controls only while
// the pointer is over it or it has focus, so the bar doesn't cover the bottom of the still (the
// code line) until the reader reaches for it; once playing it keeps them.
// A browser autoplays only a muted video, and Vue sets `muted` only as a property, so set it
// here. If play() is refused (iOS Low Power Mode), the poster stays.
export function startLoop(v: HTMLVideoElement) {
  v.dataset.masqueLoopStarted = '1'
  if (v.classList.contains('masque-guide-clip')) {
    v.controls = true
    if (reducedMotion()) {
      v.pause()
      return
    }
    v.muted = true
    if (v.paused) v.play().catch(() => {})
    return
  }
  if (reducedMotion()) {
    v.pause()
    v.tabIndex = 0
    if (!v.dataset.masqueLoopReveal) {
      v.dataset.masqueLoopReveal = '1'
      const show = () => { if (reducedMotion()) v.controls = true }
      const hide = () => {
        if (reducedMotion() && v.paused && !v.matches(':hover') && document.activeElement !== v) {
          v.controls = false
        }
      }
      v.addEventListener('pointerenter', show)
      v.addEventListener('focus', show)
      // A finger's tap ends in pointerleave: keep the controls it brought up.
      v.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') hide() })
      v.addEventListener('blur', hide)
      v.addEventListener('pause', hide)
    }
    v.controls = v.matches(':hover') || document.activeElement === v
    return
  }
  v.removeAttribute('tabindex')
  v.controls = false
  v.muted = true
  if (v.paused) v.play().catch(() => {})
}

export function setupLazyLoops() {
  // A reader who changes the setting with the page open: stop or restart the loops already started.
  if (typeof matchMedia === 'function') {
    matchMedia(REDUCE).addEventListener('change', () => {
      document.querySelectorAll<HTMLVideoElement>(LOOPS).forEach((v) => {
        if (v.dataset.masqueLoopStarted) startLoop(v)
      })
    })
  }
  if (!('IntersectionObserver' in window)) return
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue
        const v = e.target as HTMLVideoElement
        io.unobserve(v)
        startLoop(v)
      }
    },
    { rootMargin: '300px 0px' },
  )
  const watchNew = () => {
    document.querySelectorAll<HTMLVideoElement>(LAZY).forEach((v) => {
      if (v.dataset.masqueLoopWatched) return
      v.dataset.masqueLoopWatched = '1'
      io.observe(v)
    })
  }
  new MutationObserver(watchNew).observe(document.body, { childList: true, subtree: true })
  requestAnimationFrame(watchNew)
}
