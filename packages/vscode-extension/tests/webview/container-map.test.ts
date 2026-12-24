import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { bigContainer, box, missing, reg, stateOf } from '../helpers/states';
import { closeBrowser, openBrowser, openPanel, THEMES, type Opened } from './panel';

const SLOW = 60_000;

beforeAll(openBrowser, SLOW);
afterAll(closeBrowser);

let panel: Opened;

afterEach(async () => {
  const { problems } = panel;
  await panel.page.close();
  expect(problems).toEqual([]);
});

const SHOP = stateOf([
  box('app', [reg('Pool'), reg('Audit', ['Pool'])]),
  box('requests', [reg('Api', ['Pool', 'Audit']), reg('Host', ['Api'])], { parent: 'app', inherited: ['Pool', 'Audit'] }),
]);

/** 300 services in 10 folders; each asks for the next one, and 60 of them for `Hub`. */
const BIG = (() => {
  const container = bigContainer('app', 300, 10);
  container.registrations.slice(0, 60).forEach((registration) => registration.needs.push('Hub'));
  container.registrations.push(reg('Hub', [], { source: 'src/core/hub.ts' }));
  return stateOf([container]);
})();

const BROKEN = stateOf([box('app', ['A', 'B', 'C'].map((name) => reg(name, ['Lost'])), { diagnostics: ['A', 'B', 'C'].map((name) => missing('Lost', name)) })]);

const row = (name: string) => panel.page.locator('.fr', { hasText: name });
const go = async (text: string): Promise<void> => {
  await panel.page.fill('#query', text);
  await panel.page.keyboard.press('Enter');
};

describe('the map in the browser', () => {
  it('says it listens, then draws one arc per link, each from its row to the other', { timeout: SLOW }, async () => {
    panel = await openPanel();
    expect(await panel.sent()).toEqual([{ command: 'ready' }]);
    await panel.state(SHOP);
    expect(await panel.page.locator('path[data-link]').count()).toBe(4);
    const ends = await panel.page.evaluate(() => [...document.querySelectorAll('path[data-link]')].map((path) => {
      const [, start, end] = /^M\S+ (\S+)C.* (\S+)$/.exec(path.getAttribute('d') ?? '') ?? [];
      const top = document.querySelector('.map')?.getBoundingClientRect().top ?? 0;
      const rowAt = (y: number) => [...document.querySelectorAll('.fr')].find((element) => {
        const rect = element.getBoundingClientRect();
        return y + top >= rect.top && y + top <= rect.bottom;
      })?.querySelector('.nm')?.textContent;
      return `${rowAt(Number(start))} > ${rowAt(Number(end))}`;
    }));
    expect(ends.sort()).toEqual(['Api > Audit', 'Api > Pool', 'Audit > Pool', 'Host > Api']);
  });

  it('a click keeps the links of a service, a second one lets them go', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP);
    await row('Api').locator('.pick').click();
    expect(await panel.page.locator('path.on').count()).toBe(3);
    expect(await row('Host').locator('em').innerText()).toBe('uses it');
    expect(await row('Pool').locator('em').innerText()).toBe('needed');
    expect(await panel.page.locator('#live').textContent()).toBe('Api: used by 1 service, needs 2 services');
    expect(await row('Api').locator('.opn').isVisible()).toBe(true);
    await row('Api').locator('.pick').click();
    expect(await panel.page.locator('path.on').count()).toBe(0);
    expect(await row('Pool').locator('em').innerText()).toBe('borrowed');
  });

  it('a missing service is drawn, and its error is above the map', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(BROKEN);
    expect(await row('Lost').locator('em').innerText()).toBe('not registered');
    expect(await panel.text()).toContain('2 other errors with the same cause.');
    await panel.page.getByRole('button', { name: 'Show the 3 services that ask for it' }).click();
    expect(await panel.text()).toContain('Used by 3 in app');
  });

  it('the controls tell the host what to open', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP, { container: 'requests', registration: 'Api' });
    expect(await panel.crumbs()).toBe('app › requests › Api');
    await panel.page.getByRole('button', { name: 'Go to registration' }).click();
    await panel.page.getByRole('button', { name: 'Generated code' }).click();
    await panel.page.getByRole('button', { name: 'Analyse again' }).click();
    expect((await panel.sent()).slice(1)).toEqual([
      { command: 'openFile', path: '/w/src/container.ts', start: 10, end: 20 },
      { command: 'generated', container: 'requests', registration: 'Api' },
      { command: 'refresh' },
    ]);
  });
});

describe('moving in the page', () => {
  it('back gives the scroll, the open lists and the focus again', { timeout: SLOW }, async () => {
    panel = await openPanel({ height: 260 });
    await panel.state(BIG);
    await go('hub');
    expect(await panel.crumbs()).toBe('app › src › core › Hub');
    const list = panel.page.locator('details').nth(3);
    await list.locator('summary').click();
    const target = list.locator('.row').nth(2);
    await target.scrollIntoViewIfNeeded();
    const top = await panel.page.locator('#body').evaluate((body) => body.scrollTop);
    expect(top).toBeGreaterThan(0);
    const key = await target.getAttribute('data-key');
    await target.click();
    expect(await panel.crumbs()).not.toContain('Hub');
    await panel.page.keyboard.press('Alt+ArrowLeft');
    expect(await panel.crumbs()).toContain('Hub');
    expect(await panel.page.locator('details[open]').count()).toBe(1);
    expect(await panel.page.locator('#body').evaluate((body) => body.scrollTop)).toBe(top);
    expect(await panel.focused()).toBe(key);
    await panel.page.locator('#forward').click();
    expect(await panel.crumbs()).not.toContain('Hub');
  });

  it('a save keeps the page, its scroll and its focus, and shows it is working', { timeout: SLOW }, async () => {
    panel = await openPanel({ height: 420 });
    await panel.state(BIG);
    await go('hub');
    await panel.page.locator('summary').nth(3).click();
    await panel.page.locator('#body').evaluate((body) => { body.scrollTop = 60; });
    const key = await panel.focused();
    await panel.give({ command: 'analysing' });
    expect(await panel.page.locator('#busy').isVisible()).toBe(true);
    expect(await panel.text()).toContain('Hub');
    await panel.state(BIG);
    expect(await panel.page.locator('#busy').isVisible()).toBe(false);
    expect(await panel.crumbs()).toContain('Hub');
    expect(await panel.page.locator('details[open]').count()).toBe(1);
    expect(await panel.page.locator('#body').evaluate((body) => body.scrollTop)).toBe(60);
    expect(await panel.focused()).toBe(key);
  });

  it('a save that breaks the project loses the page, and the next good one gives it back', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP, { container: 'app', registration: 'Pool' });
    await panel.state({ projects: [], failures: [{ tsconfig: '/w/tsconfig.json', name: 'tsconfig.json', error: 'must be assigned' }] });
    expect(await panel.text()).toContain('must be assigned');
    await panel.state({ projects: [], failures: [], problem: 'Analysis worker exited (1)' });
    expect(await panel.text()).toContain('Analysis worker exited (1)');
    await panel.state(SHOP);
    expect(await panel.crumbs()).toBe('app › Pool');
    await panel.page.locator('#back').click();
    expect(await panel.crumbs()).toBe('app');
  });

  it('a save on a page seen twice keeps the way back', { timeout: SLOW }, async () => {
    panel = await openPanel();
    const state = stateOf([box('app', [reg('A', ['B']), reg('B')])]);
    await panel.state(state);
    for (const registration of ['A', 'B', 'A']) await panel.give({ command: 'select', target: { container: 'app', registration } });
    await panel.state(state);
    await panel.page.locator('#back').click();
    expect(await panel.crumbs()).toContain('B');
    await panel.page.locator('#back').click();
    expect(await panel.crumbs()).toContain('A');
  });

  it('opening on a container shows it, and never hides an error above it', { timeout: SLOW }, async () => {
    panel = await openPanel({ height: 260 });
    const top = () => panel.page.locator('#body').evaluate((body) => body.scrollTop);
    const lines = (diagnostics: ReturnType<typeof missing>[]) => stateOf([
      box('app', Array.from({ length: 12 }, (_, index) => reg(`P${index}`))),
      box('requests', Array.from({ length: 12 }, (_, index) => reg(`R${index}`, index === 0 && diagnostics.length > 0 ? ['Lost'] : [])), { parent: 'app', diagnostics }),
    ]);
    await panel.state(lines([]), { container: 'app' });
    expect(await top()).toBeGreaterThan(0);
    await panel.state(lines([missing('Lost', 'R0')]));
    await panel.give({ command: 'select', target: { container: 'requests', registration: 'R1' } });
    await panel.give({ command: 'select', target: { container: 'app' } });
    expect(await top()).toBe(0);
  });

  it('a missing service that is registered becomes its page', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(BROKEN);
    await panel.page.getByRole('button', { name: 'Show the 3 services that ask for it' }).click();
    await panel.state(stateOf([box('app', [...['A', 'B', 'C'].map((name) => reg(name, ['Lost'])), reg('Lost')])]));
    expect(await panel.crumbs()).toBe('app › Lost');
    expect(await panel.text()).toContain('singleton');
  });

  it('the page takes no focus when a state comes while the reader types elsewhere', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP);
    await panel.page.locator('#query').focus();
    await panel.state(SHOP);
    expect(await panel.page.evaluate(() => document.activeElement?.id)).toBe('query');
  });
});

describe('the keyboard', () => {
  it('finds a service, and opens it', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP);
    await panel.page.locator('body').press('/');
    await panel.page.keyboard.type('a');
    const options = panel.page.locator('[role=option]');
    expect(await options.count()).toBe(2);
    await panel.page.keyboard.press('ArrowDown');
    expect(await panel.page.locator('[aria-selected=true]').getAttribute('id')).toBe(await panel.page.locator('#query').getAttribute('aria-activedescendant'));
    const name = (await panel.page.locator('[aria-selected=true] span').innerText()).split('\n')[0];
    await panel.page.keyboard.press('Enter');
    expect(await panel.page.locator('.card h3').innerText()).toBe(name);
    expect(await panel.focused()).toBe('card');
    expect(await panel.page.locator('#pop').isVisible()).toBe(false);
  });

  it('escape closes the search and says nothing was found before', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP);
    await panel.page.fill('#query', 'zzz');
    expect(await panel.page.locator('#note').innerText()).toBe('Nothing matches “zzz”.');
    await panel.page.keyboard.press('Enter');
    expect(await panel.crumbs()).toBe('app');
    await panel.page.keyboard.press('Escape');
    expect(await panel.page.locator('#pop').isVisible()).toBe(false);
    expect(await panel.page.inputValue('#query')).toBe('');
  });

  it('chooses the two ends of a path', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP, { container: 'requests', registration: 'Host' });
    await panel.page.getByRole('button', { name: 'Find a path to…' }).click();
    expect(await panel.page.locator('#query').getAttribute('placeholder')).toBe('Path from Host to…');
    await go('pool');
    expect(await panel.text()).toContain('Host needs Pool through 1 service');
    expect(await panel.page.locator('.step').allInnerTexts()).toEqual(['Host', 'Api', 'Pool']);
    expect(await panel.page.locator('#query').getAttribute('placeholder')).toContain('Go to a service');
  });

  it('goes from row to row with the arrows, and opens the one it is on', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP);
    await panel.page.keyboard.press('ArrowDown');
    await panel.page.keyboard.press('ArrowDown');
    expect(await panel.focused()).toBe('pick:srequests\nApi');
    await panel.page.keyboard.press('Enter');
    await panel.page.keyboard.press('ArrowRight');
    await panel.page.keyboard.press('Enter');
    expect(await panel.crumbs()).toBe('app › requests › Api');
  });
});

/** Every text of the page with its colour and the ground under it, as the browser computes them. */
function contrasts(): Array<{ text: string; ratio: number }> {
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (canvas === null) throw new Error('no canvas');
  const mix = (colors: string[]): number[] => {
    canvas.clearRect(0, 0, 1, 1);
    for (const color of colors) {
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
    }
    return [...canvas.getImageData(0, 0, 1, 1).data];
  };
  const light = (color: number[]): number => {
    const [red = 0, green = 0, blue = 0] = color.slice(0, 3).map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  return [...document.querySelectorAll<HTMLElement>('body *')].filter((element) => element.offsetParent !== null && !element.closest('.vh, svg, :disabled')
    && [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())).map((element) => {
    const grounds: string[] = [];
    for (let at: HTMLElement | null = element; at !== null; at = at.parentElement) grounds.unshift(getComputedStyle(at).backgroundColor);
    const ground = light(mix(grounds));
    const text = light(mix([...grounds, getComputedStyle(element).color]));
    return { text: element.textContent?.trim().slice(0, 40) ?? '', ratio: (Math.max(ground, text) + 0.05) / (Math.min(ground, text) + 0.05) };
  });
}

describe('every theme and width', () => {
  for (const theme of Object.keys(THEMES) as Array<keyof typeof THEMES>) {
    it(`${theme}: every text keeps a contrast of 4.5`, { timeout: SLOW }, async () => {
      panel = await openPanel({ theme });
      for (const [state, target] of [[SHOP, undefined], [BROKEN, undefined], [BIG, 'Hub'], [BROKEN, '?Lost'], [SHOP, 'Pool']] as const) {
        await panel.state(state);
        if (target === '?Lost') await panel.page.getByRole('button', { name: 'Show the 3 services that ask for it' }).click();
        else if (target !== undefined) await panel.give({ command: 'select', target: { container: 'app', registration: target } });
        else await panel.page.locator('.pick').nth(1).click();
        expect((await panel.page.evaluate(contrasts)).filter(({ ratio }) => ratio < 4.5)).toEqual([]);
      }
    });
  }

  for (const width of [360, 720]) {
    it(`${width} px: nothing is wider than the panel, and every control is 24 px high`, { timeout: SLOW }, async () => {
      panel = await openPanel({ width });
      const long = stateOf([box('app', [reg('AnExtremelyLongServiceNameThatNoPanelCanShowOnOneLineWithoutBreakingIt', ['Other']), reg('Other', [], { provider: 'AnotherExtremelyLongImplementationNameForTheSameService' })])]);
      for (const [state, search] of [[long, undefined], [long, 'other'], [BIG, undefined], [BIG, 'hub'], [BIG, 'area3'], [BROKEN, undefined]] as const) {
        await panel.state(state);
        if (search !== undefined) await go(search);
        const wide = await panel.page.evaluate(() => {
          const limit = document.querySelector('#body')?.clientWidth ?? 0;
          return [...document.querySelectorAll<HTMLElement>('#body *, header *')].filter((element) => element.getClientRects().length > 0 && !element.closest('.nm, .vh, #busy') && element.getBoundingClientRect().right > limit + 1).map((element) => element.outerHTML.slice(0, 80));
        });
        expect(wide).toEqual([]);
        const low = await panel.page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, a[href], summary, input')].filter((element) => element.offsetParent !== null && element.getBoundingClientRect().height < 24).map((element) => element.outerHTML.slice(0, 80)));
        expect(low).toEqual([]);
      }
    });
  }

  it('the arcs follow the width of the panel', { timeout: SLOW }, async () => {
    panel = await openPanel({ width: 720 });
    await panel.state(SHOP);
    await panel.page.setViewportSize({ width: 400, height: 600 });
    await expect.poll(() => panel.page.evaluate(() => {
      const right = Math.max(...[...document.querySelectorAll('.fr')].map((element) => element.getBoundingClientRect().right));
      return Number(/^M(\S+) /.exec(document.querySelector('path[data-link]')?.getAttribute('d') ?? '')?.[1]) - right;
    })).toBe(0);
  });

  it('2,464 services are on the screen without a wait the reader sees', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(stateOf([bigContainer('app', 2464, 80)]));
    expect(await panel.page.locator('.fr').count()).toBe(22);
    expect(await panel.page.locator('path[data-link]:not(.hid)').count()).toBe(12);
  });
});
