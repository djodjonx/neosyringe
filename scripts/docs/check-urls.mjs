// Checks the built docs site: every published URL answers, every README link lands on a page and none on a redirect key, every redirect is sound.
// Usage: node scripts/docs/check-urls.mjs <dist>   (run from the repository root)
// Output: one line per problem on stdout, `<kind> <path> [<file:line>]`. Exit 0 none, 1 any, 2 usage.
// The lists come from `docs/.vitepress/public-urls.ts` and `redirects.ts`, loaded by Node type stripping (Node 22.18+).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { SITE_BASE, SITE_ORIGIN } from '../../docs/.vitepress/redirect-stubs.ts'

const SITE_URL = `${SITE_ORIGIN}${SITE_BASE.replace(/\/$/, '')}`

/** The built file that answers the site path, or undefined. `/` and `/x/` are index.html, `/x` is x.html or x/index.html. */
function pageFile(dist, sitePath) {
  const relative = sitePath.slice(1)
  const candidates = sitePath.endsWith('/')
    ? [path.join(dist, relative, 'index.html')]
    : [path.join(dist, `${relative}.html`), path.join(dist, relative, 'index.html')]
  return candidates.find((file) => existsSync(file))
}

function splitAnchor(url) {
  const at = url.indexOf('#')
  return at === -1 ? [url, undefined] : [url.slice(0, at), url.slice(at + 1)]
}

function hasId(file, id) {
  const html = readFileSync(file, 'utf8')
  return html.includes(`id="${id}"`) || html.includes(`id='${id}'`)
}

/** The READMEs: `README.md`, then `packages/<name>/README.md` in name order. */
function readmeFiles(root) {
  const files = ['README.md']
  const packages = path.join(root, 'packages')
  if (existsSync(packages)) {
    for (const entry of readdirSync(packages).sort()) files.push(path.posix.join('packages', entry, 'README.md'))
  }
  return files.filter((file) => existsSync(path.join(root, file)))
}

/** Every site URL of the READMEs as `{ file, line, sitePath }`, line 1-based. */
function readmeLinks(root) {
  const pattern = new RegExp(`${SITE_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])(/[^\\s)\\]>"'\`#<]*)?(#[^\\s)\\]>"'\`<]*)?`, 'g')
  const links = []
  for (const file of readmeFiles(root)) {
    readFileSync(path.join(root, file), 'utf8').split('\n').forEach((text, index) => {
      for (const match of text.matchAll(pattern)) {
        const sitePath = (match[1] ?? '/').replace(/[.,;:!?]+$/, '').replace(/\.html$/, '') || '/'
        links.push({ file, line: index + 1, sitePath })
      }
    })
  }
  return links
}

export function checkUrls({ dist, root, publicUrls, redirects }) {
  const problems = new Set()
  const isKey = (sitePath) => Object.hasOwn(redirects, sitePath)
  const listed = new Set(publicUrls.map((url) => splitAnchor(url)[0]))

  /** The anchor must exist on the page the URL ends on: a redirect source ends on its target. */
  const checkAnchor = (sitePath, anchor) => {
    const final = isKey(sitePath) && !redirects[sitePath].startsWith('https://') ? splitAnchor(redirects[sitePath])[0] : sitePath
    const file = isKey(final) ? undefined : pageFile(dist, final)
    if (file && !hasId(file, anchor)) problems.add(`anchor-missing ${final}#${anchor}`)
  }

  for (const url of publicUrls) {
    const [sitePath, anchor] = splitAnchor(url)
    // A map key has no page of its own: its missing stub is `stub-missing`, below.
    if (isKey(sitePath)) {
      if (anchor) checkAnchor(sitePath, anchor)
    } else if (!pageFile(dist, sitePath)) problems.add(`missing-page ${sitePath}`)
    else if (anchor) checkAnchor(sitePath, anchor)
  }

  for (const { file, line, sitePath } of readmeLinks(root)) {
    // A key answers with a stub, not with the page: the README must link where the key leads.
    if (isKey(sitePath)) problems.add(`readme-link-redirect ${sitePath} ${file}:${line}`)
    else if (!pageFile(dist, sitePath)) problems.add(`readme-link ${sitePath} ${file}:${line}`)
  }

  for (const [key, target] of Object.entries(redirects)) {
    if (!listed.has(key)) problems.add(`redirect-unlisted ${key}`)
    const source = `docs${key}.md`
    if (existsSync(path.join(root, source))) problems.add(`redirect-source-exists ${key} ${source}`)
    if (!existsSync(path.join(dist, `${key.slice(1)}.html`))) problems.add(`stub-missing ${key}`)
    if (target.startsWith('https://')) continue
    const [targetPath, anchor] = splitAnchor(target)
    if (isKey(targetPath)) problems.add(`redirect-chain ${key} -> ${targetPath}`)
    else if (!pageFile(dist, targetPath)) problems.add(`redirect-target-missing ${key} -> ${targetPath}`)
    else if (anchor) checkAnchor(targetPath, anchor)
  }

  return [...problems]
}

async function main(args, cwd) {
  const usage = 'usage: node scripts/docs/check-urls.mjs <dist>'
  if (args.length !== 1) {
    console.error(usage)
    return 2
  }
  const dist = path.resolve(cwd, args[0])
  if (!existsSync(dist) || !statSync(dist).isDirectory()) {
    console.error(`${usage}\n${dist} is not a directory`)
    return 2
  }
  let publicUrls
  let redirects
  try {
    const lists = path.join(cwd, 'docs/.vitepress')
    publicUrls = (await import(pathToFileURL(path.join(lists, 'public-urls.ts')).href)).PUBLIC_URLS
    redirects = (await import(pathToFileURL(path.join(lists, 'redirects.ts')).href)).REDIRECTS
  } catch (error) {
    console.error(`${usage}\ncannot load docs/.vitepress/public-urls.ts and redirects.ts from ${cwd}: ${error instanceof Error ? error.message : error}`)
    return 2
  }
  const problems = checkUrls({ dist, root: cwd, publicUrls, redirects })
  for (const problem of problems) console.log(problem)
  return problems.length === 0 ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2), process.cwd())
}
