// .vitepress/theme/index.ts
import { h } from 'vue'
import DefaultTheme from 'vitepress/theme'
import type { Theme as ThemeConfig } from 'vitepress'
import 'virtual:mathjax-styles.css';

import { 
  NolebaseEnhancedReadabilitiesMenu, 
  NolebaseEnhancedReadabilitiesScreenMenu, 
} from '@nolebase/vitepress-plugin-enhanced-readabilities/client'

import VersionPicker from "@/VersionPicker.vue"
import AuthorBadge from '@/AuthorBadge.vue'
import Authors from '@/Authors.vue'
import SidebarDrawerToggle from '@/SidebarDrawerToggle.vue'
// __DV_PLUGIN_COMPONENT_IMPORTS__

import { enhanceAppWithTabs } from 'vitepress-plugin-tabs/client'

import '@nolebase/vitepress-plugin-enhanced-readabilities/client/style.css'
import './style.css' // You could setup your own, or else a default will be copied.
import './docstrings.css' // You could setup your own, or else a default will be copied.
import './overrides.css' // You could setup your own, or else a default will be copied.
import './masque-embed.css'
import { setupMasqueEmbeds } from './masque-embed'
import { setupLazyLoops } from './masque-loops'
// The Home hero's loop, the README's: hover Tokyo, click three cities, box-select Europe, undo.
// An MP4 of the README's WebP (docs/dev/readme-demo/hero_mp4.py), a fifth of its size, since it
// loads alongside the "Try it" notebook.
import heroLoop from '../../assets/home/hero.mp4'
import heroPoster from '../../assets/home/hero-poster.webp'

// `v-exec-scripts` runs the <script> tags inside a `v-html`'d block: innerHTML never executes
// scripts, so we re-create each one. `src` scripts are awaited so order holds (bundle before
// its callers). Used on `@example` output with scripts, such as a WebGL widget.
async function activateScripts(container: Element): Promise<void> {
  for (const old of Array.from(container.querySelectorAll('script'))) {
    const fresh = document.createElement('script')
    for (const attr of Array.from(old.attributes)) fresh.setAttribute(attr.name, attr.value)
    fresh.textContent = old.textContent
    const hasSrc = old.hasAttribute('src')
    const ran = hasSrc
      ? new Promise<void>((resolve) => {
          fresh.addEventListener('load', () => resolve(), { once: true })
          fresh.addEventListener('error', () => resolve(), { once: true })
        })
      : Promise.resolve()
    old.replaceWith(fresh) // inserting is what runs it; inline scripts run synchronously
    await ran
  }
}

export const Theme: ThemeConfig = {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'nav-bar-content-after': () => [
        h(NolebaseEnhancedReadabilitiesMenu), // Enhanced Readabilities menu
      ],
      // A enhanced readabilities menu for narrower screens (usually smaller than iPad Mini)
      'nav-screen-content-after': () => h(NolebaseEnhancedReadabilitiesScreenMenu),
      // Sidebar drawer toggle button (to the left of search bar)
      'nav-bar-content-before': () => h(SidebarDrawerToggle),
      'home-hero-image': () => h('video', {
        class: 'masque-hero-loop',
        src: heroLoop,
        poster: heroPoster,
        width: 1448,
        height: 834,
        autoplay: true,
        muted: true,
        loop: true,
        playsinline: true,
        disablepictureinpicture: true,
        disableremoteplayback: true,
        // After a client-side navigation back to Home, Vue sets only the `muted` property, and a
        // browser autoplays only a muted video: mute and start it once it is mounted. If play()
        // is refused (iOS Low Power Mode), the poster stays.
        onVnodeMounted: (vnode: { el: HTMLVideoElement | null }) => {
          const v = vnode.el
          if (!v) return
          v.muted = true
          if (v.paused) v.play().catch(() => {})
        },
        'aria-label': 'A map of world cities in Pluto: hovering over Tokyo shows its population, clicking Lagos, São Paulo and Tokyo selects them while the other cities fade, dragging a box over Europe adds its seven cities, and Ctrl-Z takes the box back; the cell below lists the selected cities each time',
      }),
    })
  },
  enhanceApp({ app, router, siteData }) {
    enhanceAppWithTabs(app);
    app.component('VersionPicker', VersionPicker);
    app.component('AuthorBadge', AuthorBadge)
    app.component('Authors', Authors)

    // Execute the scripts inside interactive `text/html` outputs (WGLMakie/Bonito, Plotly, …)
    // once the page is live. `mounted` fires on hydration, on the initial client render, and
    // again whenever a client-side navigation remounts the page component, so figures initialise.
    app.directive('exec-scripts', {
      mounted(el: HTMLElement) {
        activateScripts(el)
      },
    })
    // __DV_PLUGIN_COMPONENT_REGISTRATIONS__
    if (!import.meta.env.SSR) setupMasqueEmbeds(siteData.value.base)
    if (!import.meta.env.SSR) setupLazyLoops()
  }
}
export default Theme