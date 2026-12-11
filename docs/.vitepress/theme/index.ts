/**
 * Customize VitePress theme with NeoSyringe colors
 * Primary: Teal/Cyan (#0d9488)
 * Accent: Orange (#f97316)
 */
import { h } from 'vue'
import { inBrowser, type Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import { REDIRECTS } from '../redirects'
import './custom.css'

/**
 * Where a link to an old URL should land, or undefined when `to` is not a map key.
 * `to` is a path with the base, as the router gives it (`/neosyringe/guide/old.html#x`).
 */
function redirectFor(to: string, base: string): string | undefined {
  const url = new URL(to, 'https://site.invalid')
  if (!url.pathname.startsWith(base)) return undefined
  const key = `/${url.pathname.slice(base.length)}`.replace(/\.html$/, '')
  if (!Object.hasOwn(REDIRECTS, key)) return undefined
  const target = REDIRECTS[key] as string
  if (target.startsWith('https://')) return target
  const hashAt = target.indexOf('#')
  const page = hashAt === -1 ? target : target.slice(0, hashAt)
  const hash = hashAt === -1 ? url.hash : target.slice(hashAt)
  return `${base}${page.slice(1)}${page.endsWith('/') ? '' : '.html'}${hash}`
}

export default {
  extends: DefaultTheme,
  Layout: () => {
    return h(DefaultTheme.Layout, null, {})
  },
  enhanceApp({ router, siteData }) {
    if (!inBrowser) return
    const base = siteData.value.base
    // The stub answers a direct load. This hook answers a click inside the site, which never reloads the page.
    router.onBeforeRouteChange = (to) => {
      const target = redirectFor(to, base)
      if (target === undefined) return true
      if (target.startsWith('https://')) location.assign(target)
      else void router.go(target)
      return false
    }
  },
} satisfies Theme
