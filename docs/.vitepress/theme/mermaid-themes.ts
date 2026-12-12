/**
 * Mermaid variables from the colour tokens of DESIGN.md, one set per theme.
 * Every colour is a token value of that theme (the test reads DESIGN.md), and each text is on its fill at 4.5:1 or more.
 * `components/Mermaid.vue` renders through `renderDiagram`, which picks the set from the `dark` class of the page.
 */

const font = "'Figtree', ui-sans-serif, system-ui, sans-serif"

/** Light: --bg #f3fafb, --bg2 #e7f3f5, --ink #0a1c24, --mut #46606a, --link #0f6b73, --icode #dcedf1, --tip-*. */
export const mermaidLight = {
  darkMode: false,
  fontFamily: font,
  background: '#f3fafb',
  textColor: '#0a1c24',
  titleColor: '#0a1c24',
  primaryColor: '#dcedf1',
  primaryTextColor: '#0a1c24',
  primaryBorderColor: '#0f6b73',
  secondaryColor: '#e7f3f5',
  tertiaryColor: '#f3fafb',
  mainBkg: '#dcedf1',
  nodeBorder: '#0f6b73',
  clusterBkg: '#e7f3f5',
  clusterBorder: '#c9dfe4',
  lineColor: '#46606a',
  edgeLabelBackground: '#f3fafb',
  actorBkg: '#dcedf1',
  actorBorder: '#0f6b73',
  actorTextColor: '#0a1c24',
  actorLineColor: '#46606a',
  signalColor: '#0a1c24',
  signalTextColor: '#0a1c24',
  labelBoxBkgColor: '#e7f3f5',
  labelBoxBorderColor: '#0f6b73',
  labelTextColor: '#0a1c24',
  // Drawn on the page ground, not on a box.
  loopTextColor: '#46606a',
  noteBkgColor: '#e9f7f9',
  noteBorderColor: '#9ed7de',
  noteTextColor: '#0d555d',
}

/** Dark: --bg #060e13, --bg2 #09161d, --ink #e2f1f4, --mut #9ab4bd, --link #5ee0ee, --icode #10232c, --tip-*. */
export const mermaidDark = {
  darkMode: true,
  fontFamily: font,
  background: '#060e13',
  textColor: '#e2f1f4',
  titleColor: '#e2f1f4',
  primaryColor: '#10232c',
  primaryTextColor: '#e2f1f4',
  primaryBorderColor: '#5ee0ee',
  secondaryColor: '#09161d',
  tertiaryColor: '#060e13',
  mainBkg: '#10232c',
  nodeBorder: '#5ee0ee',
  clusterBkg: '#09161d',
  clusterBorder: '#1b343e',
  lineColor: '#9ab4bd',
  edgeLabelBackground: '#060e13',
  actorBkg: '#10232c',
  actorBorder: '#5ee0ee',
  actorTextColor: '#e2f1f4',
  actorLineColor: '#9ab4bd',
  signalColor: '#e2f1f4',
  signalTextColor: '#e2f1f4',
  labelBoxBkgColor: '#09161d',
  labelBoxBorderColor: '#5ee0ee',
  labelTextColor: '#e2f1f4',
  loopTextColor: '#9ab4bd',
  noteBkgColor: '#0a1d24',
  noteBorderColor: '#1e5560',
  noteTextColor: '#7ee8f2',
}

/** The part of Mermaid the theme uses. */
export interface MermaidLike {
  initialize(config: Record<string, unknown>): void
  render(id: string, code: string): Promise<{ svg: string }>
}

/** The Mermaid configuration of a theme. The `base` theme reads the variables, it derives nothing from its own presets. */
export function mermaidConfig(dark: boolean): Record<string, unknown> {
  return {
    securityLevel: 'loose',
    startOnLoad: false,
    theme: 'base',
    themeVariables: dark ? mermaidDark : mermaidLight,
  }
}

/** Renders one diagram with the set of the theme the page shows now: the `dark` class of `root` picks the dark set. */
export async function renderDiagram(
  mermaid: MermaidLike,
  id: string,
  code: string,
  root: { classList: { contains(name: string): boolean } },
): Promise<string> {
  mermaid.initialize(mermaidConfig(root.classList.contains('dark')))
  const { svg } = await mermaid.render(id, code)
  return svg
}
