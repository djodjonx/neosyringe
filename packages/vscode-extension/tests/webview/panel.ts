import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import type { HostMessage, PageMessage, PanelState, PanelTarget } from '../../src/panel/protocol';
import { shellHtml } from '../../src/panel/shell';

/**
 * The real page of the extension in Chromium: its shell, its script, its style and its policy. Only what VS Code gives is
 * replaced: `acquireVsCodeApi` and the colours of the theme.
 */

const extension = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ORIGIN = 'https://webview.test';

/** The colours of the default themes of VS Code the page reads. */
export const THEMES = {
  dark: {
    className: 'vscode-dark',
    colors: { foreground: '#cccccc', descriptionForeground: '#9d9d9d', 'editor-background': '#1f1f1f', 'sideBar-background': '#181818', 'panel-border': '#2b2b2b', 'editorWidget-background': '#202020', focusBorder: '#0078d4', 'list-hoverBackground': '#2a2d2e', 'textLink-foreground': '#4daafc', 'editorError-foreground': '#f14c4c', 'editorWarning-foreground': '#cca700', 'textCodeBlock-background': '#2b2b2b', 'input-background': '#313131', 'input-foreground': '#cccccc', 'input-border': '#3c3c3c', 'input-placeholderForeground': '#989898', 'button-background': '#0078d4', 'button-foreground': '#ffffff', 'button-hoverBackground': '#026ec1' },
  },
  light: {
    className: 'vscode-light',
    colors: { foreground: '#3b3b3b', descriptionForeground: '#3b3b3b', 'editor-background': '#ffffff', 'sideBar-background': '#f8f8f8', 'panel-border': '#e5e5e5', 'editorWidget-background': '#f8f8f8', focusBorder: '#005fb8', 'list-hoverBackground': '#f2f2f2', 'textLink-foreground': '#005fb8', 'editorError-foreground': '#e51400', 'editorWarning-foreground': '#bf8803', 'textCodeBlock-background': '#f8f8f8', 'input-background': '#ffffff', 'input-foreground': '#3b3b3b', 'input-border': '#cecece', 'input-placeholderForeground': '#767676', 'button-background': '#005fb8', 'button-foreground': '#ffffff', 'button-hoverBackground': '#0258a8' },
  },
  contrast: {
    className: 'vscode-high-contrast',
    colors: { foreground: '#ffffff', descriptionForeground: '#b3b3b3', 'editor-background': '#000000', 'sideBar-background': '#000000', 'panel-border': '#6fc3df', contrastBorder: '#6fc3df', 'editorWidget-background': '#0c141f', focusBorder: '#f38518', 'textLink-foreground': '#21a6ff', 'editorError-foreground': '#f48771', 'editorWarning-foreground': '#ffd370', 'textCodeBlock-background': '#000000', 'input-background': '#000000', 'input-foreground': '#ffffff', 'input-border': '#6fc3df', 'button-background': '#000000', 'button-foreground': '#ffffff', 'button-border': '#6fc3df' },
  },
} as const;

let browser: Browser | undefined;
let script = '';

/** `NEOSYRINGE_CHROMIUM` names a browser that is already on the machine. */
export async function openBrowser(): Promise<void> {
  const { buildSync } = createRequire(path.join(extension, 'package.json'))('esbuild') as { buildSync(options: object): { outputFiles: Array<{ text: string }> } };
  const built = buildSync({ entryPoints: [path.join(extension, 'src/map/main.ts')], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2022' });
  script = built.outputFiles[0]?.text ?? '';
  const executablePath = process.env['NEOSYRINGE_CHROMIUM'];
  browser = await chromium.launch(executablePath === undefined ? {} : { executablePath });
}

export async function closeBrowser(): Promise<void> {
  await browser?.close();
  browser = undefined;
}

export interface Opened {
  page: Page;
  /** What the browser complained of: an error, a refused style. */
  problems: string[];
  give: (message: HostMessage) => Promise<void>;
  state: (state: PanelState, target?: PanelTarget) => Promise<void>;
  sent: () => Promise<PageMessage[]>;
  /** The text of the details of what is selected. */
  sheet: () => Promise<string>;
  /** The text of what is wrong, above the map. */
  alerts: () => Promise<string>;
  /** The name of the selected box. */
  selected: () => Promise<string>;
  /** The key of the control that has the focus. */
  focused: () => Promise<string>;
}

const textOf = (page: Page, selector: string): Promise<string> =>
  page.evaluate((at) => document.querySelector<HTMLElement>(at)?.innerText ?? '', selector).then((text) => text.replace(/\s+/g, ' ').trim());

export async function openPanel(options: { theme?: keyof typeof THEMES; width?: number; height?: number } = {}): Promise<Opened> {
  if (browser === undefined) throw new Error('openBrowser() first');
  const page = await browser.newPage({ viewport: { width: options.width ?? 500, height: options.height ?? 600 } });
  page.setDefaultTimeout(5000);
  const problems: string[] = [];
  page.on('console', (line) => {
    if (line.type() === 'error' || line.type() === 'warning') problems.push(line.text());
  });
  page.on('pageerror', (error) => problems.push(String(error)));
  await page.addInitScript(({ className, colors }) => {
    const sent: unknown[] = [];
    Reflect.set(window, 'sent', sent);
    Reflect.set(window, 'acquireVsCodeApi', () => ({ postMessage: (message: unknown) => sent.push(message) }));
    document.addEventListener('DOMContentLoaded', () => {
      for (const [name, color] of Object.entries(colors)) document.documentElement.style.setProperty(`--vscode-${name}`, color);
      document.body.classList.add(className);
    });
  }, THEMES[options.theme ?? 'dark']);
  const files: Record<string, [string, () => string | Buffer]> = {
    '/': ['text/html', () => shellHtml({ nonce: 'n0nce', source: ORIGIN, script: `${ORIGIN}/map.js`, style: `${ORIGIN}/map.css` })],
    '/map.js': ['text/javascript', () => script],
    '/map.css': ['text/css', () => readFileSync(path.join(extension, 'src/map/map.css'))],
    '/codicon.ttf': ['font/ttf', () => readFileSync(createRequire(path.join(extension, 'package.json')).resolve('@vscode/codicons/dist/codicon.ttf'))],
  };
  await page.route('**/*', async (route) => {
    const file = files[new URL(route.request().url()).pathname];
    await (file === undefined ? route.fulfill({ status: 204 }) : route.fulfill({ contentType: file[0], body: file[1]() }));
  });
  await page.goto(`${ORIGIN}/`);
  const sent = (): Promise<PageMessage[]> => page.evaluate(() => Reflect.get(window, 'sent') as PageMessage[]);
  const give = async (message: HostMessage): Promise<void> => {
    await page.evaluate((value) => new Promise<void>((resolve) => {
      window.addEventListener('message', () => setTimeout(resolve, 0), { once: true });
      window.postMessage(value, '*');
    }), message);
  };
  return {
    page,
    problems,
    give,
    sent,
    state: (state, target) => give({ command: 'state', state, ...(target === undefined ? {} : { target }) }),
    sheet: () => textOf(page, '#sheet'),
    alerts: () => textOf(page, '#alerts'),
    selected: () => page.locator('.box[aria-pressed=true]').first().innerText({ timeout: 1000 }).catch(() => ''),
    focused: () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.key ?? document.activeElement?.className ?? ''),
  };
}
