/**
 * The NeoSyringe theme: the default VitePress theme under the tokens of DESIGN.md (direction A, Luminous).
 * Every `styles/*.css` and every `components/*.vue` is loaded by glob, so a new file needs no edit here.
 */
import { h } from 'vue'
import { inBrowser, type Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import { REDIRECTS } from '../redirects'
import { installCodeUi, syncTabs } from './panels/code-ui'
import { registerComponents } from './register'
import CopySprite from './components/CopySprite.vue'
import NavVersion from './components/NavVersion.vue'

import.meta.glob('./styles/*.css', { eager: true })
const components = import.meta.glob('./components/*.vue', { eager: true })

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
    return h(DefaultTheme.Layout, null, {
      'nav-bar-content-before': () => h(NavVersion),
      'layout-bottom': () => h(CopySprite),
    })
  },
  enhanceApp({ app, router, siteData }) {
    registerComponents(app, components)
    if (!inBrowser) return
    installCodeUi()
    router.onAfterRouteChanged = () => setTimeout(() => syncTabs(), 0)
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
