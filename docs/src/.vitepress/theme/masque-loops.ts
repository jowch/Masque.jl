// Loops lower on a page: `<video class="masque-loop" preload="none" muted loop playsinline>`
// downloads nothing until it comes near the screen, then plays. An `autoplay` video downloads
// with the page, so on a slow connection it competes with the page's notebook players.
//
// Vitepress swaps pages without reloading, so loops are watched as they enter the document.
//
// No loop has `autoplay`: a loop starts from here, and only when the reader allows motion.
// With reduced motion it shows its poster and the browser's controls, so the reader can play it.

const REDUCE = '(prefers-reduced-motion: reduce)'
const LOOPS = 'video.masque-hero-loop, video.masque-loop'

function reducedMotion() {
  return typeof matchMedia === 'function' && matchMedia(REDUCE).matches
}

// Start a loop, or, with reduced motion, leave it still with controls. A browser autoplays only
// a muted video, and Vue sets `muted` only as a property, so set it here. If play() is refused
// (iOS Low Power Mode), the poster stays.
export function startLoop(v: HTMLVideoElement) {
  v.dataset.masqueLoopStarted = '1'
  if (reducedMotion()) {
    v.pause()
    v.controls = true
    return
  }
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
    document.querySelectorAll<HTMLVideoElement>('video.masque-loop[preload="none"]').forEach((v) => {
      if (v.dataset.masqueLoopWatched) return
      v.dataset.masqueLoopWatched = '1'
      io.observe(v)
    })
  }
  new MutationObserver(watchNew).observe(document.body, { childList: true, subtree: true })
  requestAnimationFrame(watchNew)
}
