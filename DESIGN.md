---
name: NeoSyringe docs
status: built in docs/.vitepress/theme/ (direction A "Luminous, dark first", ticket #188)
mode: read
comp: https://claude.ai/artifact/KPRiFtVc2yL528XEiLmbLz
---

# NeoSyringe documentation: direction A, Luminous

## Direction contract

- **Thesis.** The logo is a lit glass instrument. The site is set around it at night: deep ink ground, cyan glow, thin circuit traces. Reading pages stay flat and quiet; the light theme is the same world by day.
- **Code panes are dark glass in both themes.** Every code block, the editor demo, the facing panel and the error entry header use the code surface tokens, never the page tokens.
- **Orange is the single accent.** Primary action, the active page dot, active tab underline, pair markers, the marked line in the home demo, the traces' pulse. Nowhere else in the chrome; the warning callout is yellow. Orange-ish strings inside code are syntax colour, not accent.
- **Red is a status, not an accent.** Only for an error squiggle, the error count and the error card in the editor demo.
- **The home proves the product with the user's code, not with generated code.** Your code (container.ts, main.ts) beside the editor catching a deleted registration, with the analyzer's real message. Build output appears only on Guide > In depth > How it works (`/guide/how-it-works`).
- **Refuses.** The default VitePress gradient hero, brand tint on every surface, eyebrow labels, card grids of icon + title + text, gradient text, ligatures in code.

## Colour tokens

Defined on `:root`. Dark repeats under `:root[data-theme="dark"]` (VitePress: `.dark`) and under `@media (prefers-color-scheme: dark)` guarded by `:root:not([data-theme="light"])`.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#f3fafb` | `#060e13` | page ground |
| `--bg2` | `#e7f3f5` | `#09161d` | sidebar, table head, get-started band |
| `--ink` | `#0a1c24` | `#e2f1f4` | text |
| `--mut` | `#46606a` | `#9ab4bd` | secondary text |
| `--line` | `#c9dfe4` | `#1b343e` | rules, borders |
| `--link` | `#0f6b73` | `#5ee0ee` | links, current top nav |
| `--focus` | `#0e7490` | `#67e8f9` | focus ring, 2px, offset 2px |
| `--sel` | `#a5f3fc` | `#155e75` | text selection |
| `--icode` | `#dcedf1` | `#10232c` | inline code fill |
| `--acc` | `#f97316` | `#f97316` | primary button fill |
| `--on-acc` | `#1b0c02` | `#1b0c02` | text on the button |
| `--acc-edge` | `#b13a0a` | `#f97316` | button edge, active dot, pressed legend border (3:1 non-text in light) |
| `--acc-ink` | `#b13a0a` | `#fdba74` | orange used as text or icon |
| `--acc-soft` | `#fff1e6` | `#2a1709` | pressed legend fill |
| `--hero-bg` | `#e3f2f5` | `#060e13` | hero band |
| `--glow` | `rgba(34,211,238,.34)` | `rgba(34,211,238,.30)` | radial glow behind the logo |
| `--trace` / `--trace-o` | `#0e7490` / .38 | `#22d3ee` / .30 | circuit traces |
| `--warn-line` / `--warn-bg` / `--warn-ink` | `#e2c35a` / `#fdf7e1` / `#6b4a00` | `#5e4d12` / `#15120a` / `#fde68a` | warning callout (yellow, kept apart from the orange accent) |
| `--tip-line` / `--tip-bg` / `--tip-ink` | `#9ed7de` / `#e9f7f9` / `#0d555d` | `#1e5560` / `#0a1d24` / `#7ee8f2` | tip callout |

Code surface (same in both themes):

| Token | Value | Use |
|---|---|---|
| `--surf` | `#0b1a22` | code block, panes, editor, error header |
| `--cline2` | `#1e3a46` | borders inside code surfaces |
| `--code-ink` | `#dcecef` | code text |
| `--code-mut` | `#93b3bd` | tab labels, file names |
| `--kw` | `#67e8f9` | keywords, error code heading |
| `--str` / `--num` | `#fdba74` | strings, numbers (syntax only, not an accent use) |
| `--com` | `#86a2ac` italic | comments |
| `--typ` | `#99f6e4` | types, capitalised names, "Build output" label |
| `--err` / `--err-ink` | `#fb7185` / `#fecdd3` | squiggle, error count, error card text |
| `--pin-bg` / `--pin-ink` | `#fb923c` / `#1b0c02` | pair markers, active tab underline |
| `--hl` | `rgba(103,232,249,.14)` | highlighted line pair |
| gutter numbers | `#7d9aa4` | editor line numbers |

Measured contrast (script `contrast.py`, every visible text node of every comp view, both themes, effective background composited): minimum 5.37:1 light, 5.93:1 dark, no text pair under 4.5:1. Non-text: focus ring 5.07:1 on light ground, 3.31:1 on a code pane, 13.4:1 dark; squiggle 6.58:1; button edge `#b13a0a` replaces the raw orange edge (2.65:1) in light.

## Type

Google Fonts: Sora 500/600/700, Figtree 400/500/600/700, JetBrains Mono 400/500/700.

| Role | Face | Size / line-height | Tracking |
|---|---|---|---|
| Hero title | Sora 700 | clamp(36px, 5.2cqi, 60px) / 1.06; 34px at phone | -0.025em, max 14ch, balanced |
| Page h1 | Sora 600 | 40px / 1.12; 32px under 820px | -0.02em |
| h2 | Sora 600 | 24px / 1.25; 22px under 820px | -0.01em |
| Home section title | Sora 600 | 28px / 1.2; 24px at phone | -0.015em |
| h3, sidebar group | Sora 600 | 18px / 14px | 0 |
| Body | Figtree 400 | 16.5px / 1.65, measure 68ch | 0 |
| Lead | Figtree 400 | 1.1em, `--mut` | 0 |
| Small, nav, captions | Figtree | 13 to 15px; never under 13px | 0 |
| Code | JetBrains Mono 400 | 14px / 1.7 blocks; 13px panes and error fields; 0.86em inline | ligatures off: `font-variant-ligatures:none; font-feature-settings:"liga" 0,"calt" 0` |

Labels in sentence case. No uppercase tracked eyebrows.

## Spacing and radii

- Base step 4px. Common values: 8, 12, 14, 16, 20, 24, 28, 32, 44, 48, 56.
- Page gutters: 48px desktop content, 32px under 1100px, 16px under 820px.
- Doc grid: sidebar 260px, column max 720px, outline 200px; the How it works page drops the outline and takes a 960px column so the panes get room; outline hides under 1100px, sidebar becomes a Menu drawer under 960px (the breakpoint of VitePress).
- h2: 44px above, 8px below.
- Radii: 10px blocks, panes, callouts, cards; 8px small buttons; 4px inline code; 999px pills and primary button.
- Shadow, code surfaces on the home only: light `0 1px 2px rgba(6,14,19,.06), 0 10px 28px rgba(6,14,19,.12)`; dark `inset 0 1px 0 rgba(255,255,255,.05), 0 14px 34px rgba(0,0,0,.45)`.

## Code block

- Dark surface, 1px `--cline2` border, 10px radius.
- Header row 42px: code-group tabs (13.5px Figtree, `--code-mut`, active `--code-ink` with a 2px `--pin-bg` underline) or a file name in mono; copy button 36px on the right, check icon for 1.6s after copy.
- Tabs: `role="tablist"`, arrow keys move between tabs, tabs scroll sideways on narrow screens.
- **Every line wraps under its own indent.** Each line is a block with `white-space:pre-wrap; overflow-wrap:break-word; padding-left:calc((indent + 2) * 1ch); text-indent:-2ch`. A wrapped line continues 2ch right of where it started. The highlighter adds `<wbr>` after `.`, `(` and `,` outside strings and comments, so lines break at member access and arguments, not inside an identifier or an operator such as `??=`. No code is cut and no block scrolls sideways at 375px. Copy copies the source text, not the rendered spans.

## Facing panel (Guide > In depth > How it works (`/guide/how-it-works`, the generated code page) only)

- Two panes, "Your code" (container.ts) and "Build output" (excerpt), 1fr / 1.3fr; stacked under 900px.
- Pair markers: orange 17px discs in a 36px left gutter on the first line of each pair. Highlight `--hl` on all lines of the pair, across both panes.
- Legend buttons below (`aria-pressed`), hover on a paired line selects it too.
- Lines wrap with the same hanging indent as code blocks. This fixes the 375px defect: `{ token: useInterface<ILogger>(), provider: ConsoleLogger },` now wraps after `useInterface<ILogger>()` and stays readable.
- Never on the home or the Quick start.

## Home demo: editor view

- Left: "You write", container.ts and main.ts code blocks.
- Right: "Your editor, with the ILogger line deleted": tab strip (container.ts with a red count), gutter numbers, the file with line 9 removed (gutter mark `#c2410c`), wavy `--err` underline on `token: UserService` at 11:7, an inline error card under line 11, a status bar ("1 error", "Ln 11, Col 7").
- Error card text is the analyzer's, verbatim: message `[NeoSyringe] NEO_MISSING_PROVIDER: Missing injection: 'ILogger' required by 'UserService' is not registered in this builder nor its parents/extends`, then `Dependency chain: UserService -> ILogger` and `Fix: Register 'ILogger' in the same container as 'UserService', in a parent container (useContainer) or in an extended partial.` Source: `packages/core/src/analyzer/tsDiagnostic.ts` (message prefix), `validators/MissingDependencyValidator.ts:191`, `errors/actionableDiagnostic.ts:47`; position 11:7 measured with `neosyringe-check` on that exact file.
- Implement as static HTML in a Vue component; do not run an editor.

## Callouts

- Warning: `--warn-*`, triangle icon, bold title "Warning". Tip: `--tip-*`, info icon, "Tip". 1px full border, tinted fill, 10px radius, 12px 16px padding. No side bar.
- A code block inside a callout keeps the dark code surface.

## Error entry (Reference > Errors)

- Bordered card, 10px radius. Header on the code surface: code as h2 in JetBrains Mono 600 18px `--kw`, a "Build time" or "Run time" badge (pill, `#2b4a56` border, `#c3dbe1` text), a "Since" badge, only with a Since line (pill like the kind badge, label `--code-mut`, value `--code-ink`), Copy link button at the right (40px, icon only under 820px, "Copied" for 1.6s).
- The anchor id is the code in lower case (`#neo-missing-provider`).
- Since: the badge shows only when the entry carries a line `- **Since:** <value>` directly under its heading; it shows the value as text. With no such line the header has no Since badge. Do not invent a version.
- Body: title in Sora 600 17px, then a definition list (Reported, Cause, Message, Fix); 100px label column, stacked under 820px.
- Message shows the real CLI output. The Fix example fixes the error in the Message (same token).

## Sidebar

- `--bg2` fill, right rule. Groups: Guide (Getting started, Essentials, In depth), Set up by toolchain, Migrating, Tools, Recipes, Reference.
- Group title Sora 600 14px; subgroup Figtree 600 13px `--mut`; items 14px `--mut`.
- Current page: `--ink`, 600, a 7px dot in `--acc-edge` hung in the left padding.
- Under 960px: a local bar with Menu and On this page (44px targets, `aria-expanded`); Menu opens the sidebar as a drawer, On this page opens the outline as a dropdown.
- No breadcrumb label above the h1: the sidebar dot already says where the reader is.

## Header, home and footer

- Home at phone width keeps the nav (Guide, Tools, Reference, Recipes, Releases) as a second header row (the home has no sidebar).
- Header 62px: logo 34px + "NeoSyringe" (Sora 600 18px), the nav (Guide, Tools, Reference, Recipes, Releases), search (40px, Ctrl K), version (mono 13px), theme button 40px.
- Hero: `--hero-bg`, logo at 78% of a 7:6 box with the radial glow and nine traces; text column h1, lead, primary button (orange pill) + secondary (outline pill), install line with copy. Phone: logo first at max 300px, then text.
- Get started band on `--bg2`: install code group, primary button, toolchain list (rows 48px, name + setup call + chevron).
- Footer: license and links, one rule above.

## Kept from VitePress

What the theme does not restyle or replace. It stays as the default theme ships it, under the tokens above.

- Sidebar drawer under 960px: the Menu button of the local bar opens it, and the local bar is there under the same width.
- Default footer: the license message and the copyright line of the config, one rule above.
- Five nav entries (Guide, Tools, Reference, Recipes, Releases), search, version and theme button in the header.
- View on GitHub: the action of the home hero, a link to the repository, as the default home layout renders it.

## Motion

- One authored moment: the orange pulse along the hero traces, `stroke-dasharray:16 900`, 4.8s `cubic-bezier(.16,1,.3,1)`, staggered 1.6s and 3.1s, transform-free.
- Everything else is state change only (hover, tab switch, copy confirmation), no entrance animations.
- `prefers-reduced-motion: reduce`: the pulse is removed (`animation:none; display:none`), transitions off. The page is complete at rest.

## Logo usage

- Use the real logo file. Never redraw, trace or recolour it. The logo stays the real raster, served resized: `docs/public/logo-hero.webp` (480 px), `docs/public/logo-header.webp` (68 px, shown at 34px), `docs/public/logo.png` (favicon and `og:image`).
- Header: 34px. Hero: large, centred in its box with the cyan glow behind and a drop shadow `0 18px 30px rgba(0,0,0,.35)`.
- Hero alt text: "NeoSyringe logo, a glass syringe". Header logo is decorative (`alt=""`) next to the name.
- No traces or glow anywhere but the home hero.

## Callouts: when to use each

- **Tip** (`::: tip`): a shortcut or a better way that the reader can skip. Cyan tokens, info icon, title "Tip".
- **Warning** (`::: warning`): a step that fails the build, loses data or breaks a contract if missed. Yellow tokens, triangle icon, title "Warning".
- **Details** (`::: details`): an aside the reader opens on purpose, such as a long output or a rare case. Closed by default, the title says what is inside.
- No other callout. One callout holds one idea; a page does not stack them.
- The icon is part of the callout, drawn by the theme. A page never adds an icon or an emoji to a callout title.

## Icons

- No emoji in a heading, a hero or feature entry, or a list item. A status is written in words.
- Inline SVG icons only in controls (copy, theme, menu, search, chevrons) and in callouts. They are drawn by the theme, not by a page.
- An icon never stands alone: a control has an accessible name, a callout has its title.

## Accessibility

- WCAG 2.2 AA. Text pairs measured (see Colour). Targets 40px minimum, 44px on phone controls.
- Focus visible on every control, 2px `--focus`, offset 2px.
- Theme follows the system until the reader picks one.
