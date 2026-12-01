// Loops lower on a page: `<video class="masque-loop" preload="none" muted loop playsinline>`
// downloads nothing until it comes near the screen, then plays. An `autoplay` video downloads
// with the page, so on a slow connection it competes with the page's notebook players.
//
// Vitepress swaps pages without reloading, so loops are watched as they enter the document.

export function setupLazyLoops() {
  if (!('IntersectionObserver' in window)) return
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue
        const v = e.target as HTMLVideoElement
        io.unobserve(v)
        v.muted = true
        v.play().catch(() => {})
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
