// Looks at the built docs at 375 px and 1440 px, light and dark: one full-page PNG each, and the pages that overflow sideways.
// Local use (after `pnpm docs:build`, from the repository root):
//   node scripts/docs/visual-check.mjs docs/.vitepress/dist [--out docs-visual] [--report]
// Needs Chromium: `pnpm exec playwright install chromium`. The site is served under `/neosyringe/`.
// Output on stdout, one line per (page, width, mode):
//   measure <page> <width> <mode> <scrollWidth> <viewportWidth>
//   overflow <page> <width> <mode> <scrollWidth>      in addition, when scrollWidth > viewportWidth
// PNGs: `<out>/<slug>-<width>-<mode>.png`, `/` is `index`, `/api/errors` is `api-errors`. `--out` defaults to `docs-visual`, made if missing.
// Exit 0 no overflow (or `--report`), 1 an overflow, 2 usage, a missing dir or a missing page.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { SITE_BASE } from '../../docs/.vitepress/redirect-stubs.ts'

const PAGES = ['/', '/api/errors', '/guide/quick-start', '/guide/how-it-works']
const WIDTHS = [375, 1440]
const MODES = ['light', 'dark']
const HEIGHT = 900
const APPEARANCE_KEY = 'vitepress-theme-appearance'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}

function isFile(file) {
  return existsSync(file) && statSync(file).isFile()
}

/** The built file that answers the site path, or undefined. `/` and `/x/` are index.html, `/x` is x.html or x/index.html. */
function pageFile(dist, sitePath) {
  const relative = sitePath.slice(1)
  const candidates = sitePath.endsWith('/')
    ? [path.join(dist, relative, 'index.html')]
    : [path.join(dist, `${relative}.html`), path.join(dist, relative, 'index.html')]
  return candidates.find(isFile)
}

function slug(page) {
  return page === '/' ? 'index' : page.slice(1).replaceAll('/', '-')
}

/** Serves the built site under SITE_BASE. A path outside the base, or with no file, is a 404. */
function serve(dist) {
  return createServer((request, response) => {
    const url = decodeURIComponent((request.url ?? '/').split(/[?#]/)[0])
    const inside = url.startsWith(SITE_BASE) ? `/${url.slice(SITE_BASE.length)}` : undefined
    const file = inside === undefined || inside.includes('..') ? undefined : path.extname(inside) ? [path.join(dist, inside)].find(isFile) : pageFile(dist, inside)
    if (!file) {
      response.writeHead(404, { 'content-type': 'text/plain' })
      response.end('not found')
      return
    }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' })
    response.end(readFileSync(file))
  })
}

async function main(args, cwd) {
  const usage = 'usage: node scripts/docs/visual-check.mjs <dist> [--out <dir>] [--report]'
  const positional = []
  let out = 'docs-visual'
  let report = false
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--report') report = true
    else if (args[index] === '--out') out = args[++index] ?? ''
    else positional.push(args[index])
  }
  if (positional.length !== 1 || !out) {
    console.error(usage)
    return 2
  }
  const dist = path.resolve(cwd, positional[0])
  if (!existsSync(dist) || !statSync(dist).isDirectory()) {
    console.error(`${usage}\n${dist} is not a directory`)
    return 2
  }
  const missing = PAGES.filter((page) => !pageFile(dist, page))
  if (missing.length > 0) {
    for (const page of missing) console.error(`missing page ${page} in ${dist}`)
    return 2
  }
  const outDir = path.resolve(cwd, out)
  mkdirSync(outDir, { recursive: true })

  const { chromium } = await import('playwright')
  const server = serve(dist)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  const browser = await chromium.launch()
  let overflowed = false
  try {
    for (const mode of MODES) {
      for (const width of WIDTHS) {
        const context = await browser.newContext({ viewport: { width, height: HEIGHT }, colorScheme: mode })
        await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [APPEARANCE_KEY, mode])
        try {
          for (const page of PAGES) {
            const tab = await context.newPage()
            const response = await tab.goto(`${origin}${SITE_BASE.replace(/\/$/, '')}${page}`, { waitUntil: 'load' })
            if (!response || response.status() !== 200) throw new Error(`${page} answered ${response?.status()}`)
            // The web fonts decide the line breaks: measure and shoot once they are in.
            await tab.evaluate(() => document.fonts.ready)
            const scrollWidth = await tab.evaluate(() => document.documentElement.scrollWidth)
            console.log(`measure ${page} ${width} ${mode} ${scrollWidth} ${width}`)
            if (scrollWidth > width) {
              console.log(`overflow ${page} ${width} ${mode} ${scrollWidth}`)
              overflowed = true
            }
            await tab.evaluate(() => document.fonts.ready)
            await tab.screenshot({ path: path.join(outDir, `${slug(page)}-${width}-${mode}.png`), fullPage: true })
            await tab.close()
          }
        } finally {
          await context.close()
        }
      }
    }
  } finally {
    await browser.close()
    server.close()
  }
  return overflowed && !report ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2), process.cwd())
}
