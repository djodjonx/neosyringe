/**
 * The browser side of the code blocks (DESIGN.md "Code block"), installed once by the theme.
 *
 * - Copy: the click handler of VitePress clears the copied state after 2 s. This one replaces it (it runs first, in the
 *   capture phase, and stops the click there): same text as VitePress (the source of the block, a `$ ` prompt removed from a
 *   shell block), same `copied` class on `button.copy`, cleared after 1.6 s.
 * - Tabs: a code group is a tablist, its buttons are the tabs. A click on a tab clicks its radio input (`data-for`), which is
 *   what VitePress listens to to show the block. ArrowRight and ArrowLeft move focus and selection to the next
 *   or the previous tab (and wrap), Home and End to the first and the last. `aria-selected` and `tabindex` follow the radio
 *   input that VitePress checks.
 */

const COPIED_MS = 1600

const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>()

/** What a copy puts on the clipboard: the text of the `pre`, with the lines that the page marks as not code left out. */
export function copyText(block: Element, pre: Element): string {
  const clone = pre.cloneNode(true) as Element
  clone.querySelectorAll('.vp-copy-ignore, .diff.remove').forEach((node) => node.remove())
  const text = clone.textContent ?? ''
  return /language-(shellscript|shell|sh|bash|zsh)/.test(block.className) ? text.replace(/^ *(\$|>) /gm, '').trim() : text
}

async function writeClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const area = document.createElement('textarea')
    const previous = document.activeElement as HTMLElement | null
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    document.execCommand('copy')
    area.remove()
    previous?.focus()
  }
}

function onCopyClick(event: MouseEvent): void {
  const button = (event.target as Element | null)?.closest?.('div[class*="language-"] > button.copy')
  if (!button) return
  event.stopImmediatePropagation()
  const block = button.parentElement
  const pre = button.nextElementSibling?.nextElementSibling
  if (!block || !pre) return
  void writeClipboard(copyText(block, pre)).then(() => {
    button.classList.add('copied')
    clearTimeout(timers.get(button))
    timers.set(
      button,
      setTimeout(() => {
        button.classList.remove('copied')
        ;(button as HTMLElement).blur()
        timers.delete(button)
      }, COPIED_MS),
    )
  })
}

/** Makes `aria-selected` and `tabindex` of every code group tell which radio input is checked. */
export function syncTabs(scope: ParentNode = document): void {
  for (const group of scope.querySelectorAll('.vp-code-group')) {
    const inputs = [...group.querySelectorAll<HTMLInputElement>('.tabs > input')]
    const tabs = [...group.querySelectorAll<HTMLElement>('.tabs > [role="tab"]')]
    tabs.forEach((tab, index) => {
      const selected = inputs[index]?.checked === true
      tab.setAttribute('aria-selected', String(selected))
      tab.tabIndex = selected ? 0 : -1
    })
  }
}

/** Checks the radio input of a tab: VitePress shows the block of the checked one. */
function select(tab: HTMLElement): void {
  document.getElementById(tab.dataset.for ?? '')?.click()
  syncTabs()
}

function onTabKey(event: KeyboardEvent): void {
  const tab = (event.target as Element | null)?.closest?.<HTMLElement>('.vp-code-group .tabs > [role="tab"]')
  if (!tab || event.altKey || event.ctrlKey || event.metaKey) return
  const tabs = [...(tab.parentElement?.querySelectorAll<HTMLElement>(':scope > [role="tab"]') ?? [])]
  const at = tabs.indexOf(tab)
  const last = tabs.length - 1
  const target = event.key === 'ArrowRight' ? (at === last ? 0 : at + 1) : event.key === 'ArrowLeft' ? (at === 0 ? last : at - 1) : event.key === 'Home' ? 0 : event.key === 'End' ? last : -1
  if (target < 0) return
  event.preventDefault()
  const next = tabs[target]!
  select(next)
  next.focus()
}

/** Installs the handlers on the window. Call once, in the browser. */
export function installCodeUi(): void {
  window.addEventListener('click', onCopyClick, true)
  document.addEventListener('keydown', onTabKey)
  window.addEventListener('click', (event) => {
    const target = event.target as Element | null
    const tab = target?.closest?.<HTMLElement>('.vp-code-group .tabs > [role="tab"]')
    if (tab) select(tab)
    else if (target?.closest?.('.vp-code-group .tabs')) setTimeout(() => syncTabs(), 0)
  })
}
