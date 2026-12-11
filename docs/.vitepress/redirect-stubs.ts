import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** Where the site is served. `base` in `config.ts` is the same `SITE_BASE`. */
export const SITE_ORIGIN = 'https://djodjonx.github.io'
export const SITE_BASE = '/neosyringe/'

function isExternal(target: string): boolean {
  return target.startsWith('https://')
}

/** The URL of a site target, with the base and `.html`: `/guide/cli#a` is `/neosyringe/guide/cli.html#a`. A path that ends with `/` keeps it and takes no `.html`. */
function sitePathOf(target: string): string {
  const hashAt = target.indexOf('#')
  const pagePath = hashAt === -1 ? target : target.slice(0, hashAt)
  const hash = hashAt === -1 ? '' : target.slice(hashAt)
  return `${SITE_BASE}${pagePath.slice(1)}${pagePath.endsWith('/') ? '' : '.html'}${hash}`
}

function stubHtml(target: string): string {
  const canonical = isExternal(target) ? target : `${SITE_ORIGIN}${sitePathOf(target)}`.split('#')[0]
  // A site target without an anchor of its own keeps the hash of the old URL.
  const destination = isExternal(target) ? JSON.stringify(target) : JSON.stringify(sitePathOf(target))
  const keepsHash = !isExternal(target) && !target.includes('#')
  const jump = keepsHash ? `${destination} + location.hash` : destination
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Redirecting</title>
<link rel="canonical" href="${canonical}">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=${canonical}">
<script>location.replace(${jump})</script>
</head>
<body><p>This page moved to <a href="${canonical}">${canonical}</a>.</p></body>
</html>
`
}

/** Writes `<outDir><from>.html` for each entry of the map: GitHub Pages serves it with status 200. */
export function writeRedirectStubs(outDir: string, redirects: Readonly<Record<string, string>>): void {
  for (const [from, target] of Object.entries(redirects)) {
    const file = path.join(outDir, `${from}.html`)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, stubHtml(target))
  }
}
