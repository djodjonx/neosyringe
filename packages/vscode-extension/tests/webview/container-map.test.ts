import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { bigContainer, box, missing, reg, SHOP_NEEDS, stateOf } from '../helpers/states';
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
  box('app', [reg('Pool'), reg('Audit', ['Pool']), reg('Clock')]),
  box('requests', [reg('Api', ['Pool', 'Audit']), reg('Host', ['Api'])], { parent: 'app', inherited: ['Pool', 'Audit'] }),
]);

/** 300 services in 10 folders; each asks for the next one, and 60 of them for `Hub`. */
const BIG = (() => {
  const container = bigContainer('app', 300, 10);
  container.registrations.slice(0, 60).forEach((registration) => registration.needs.push('Hub'));
  container.registrations.push(reg('Hub', [], { source: 'src/core/hub.ts' }), reg('Lonely', [], { source: 'src/core/lonely.ts' }));
  return stateOf([container]);
})();

const BROKEN = stateOf([box('app', [...['A', 'B', 'C'].map((name) => reg(name, ['Lost'])), reg('Fine')], { diagnostics: ['A', 'B', 'C'].map((name) => missing('Lost', name)) })]);

/** The four containers of `examples/shop`, with names long enough to be under the lines. */
const FOUR = (() => {
  const parents: Record<string, string> = { backoffice: 'store', checkout: 'store', store: 'app' };
  const namesIn = (...containers: string[]): string[] => containers.flatMap((container) => Object.keys(SHOP_NEEDS[container] ?? {}));
  return stateOf(Object.entries(SHOP_NEEDS).reverse().map(([name, services]) => box(name, Object.entries(services).map(([service, needs]) => reg(service, needs)), {
    variable: name,
    name: 'A name long enough to be under the lines',
    ...(name in parents ? { parent: parents[name], inherited: name === 'store' ? namesIn('app') : namesIn('app', 'store') } : {}),
  })));
})();

const node = (name: string) => panel.page.locator('.box', { hasText: new RegExp(`^${name}$`) });
const go = async (text: string): Promise<void> => {
  await panel.page.fill('#query', text);
  await panel.page.keyboard.press('Enter');
};
const names = (selector: string): Promise<string[]> => panel.page.evaluate((at) => [...document.querySelectorAll<HTMLElement>(at)].map((element) => element.innerText.trim()), selector);
const scrollOf = (pane = '#map'): Promise<number> => panel.page.locator(pane).evaluate((element) => element.scrollTop);
/** Whether a box is on the screen, in the part of the map the reader sees. */
const seen = (name: string): Promise<boolean> => node(name).evaluate((element) => {
  const [inside, around] = [element.getBoundingClientRect(), document.querySelector('#map')?.getBoundingClientRect()];
  return around !== undefined && inside.top >= around.top && inside.bottom <= around.bottom;
});

/** Each line of the picture as `from > to`, read from where it starts and ends on the screen. */
function linesDrawn(): string[] {
  const boxes = [...document.querySelectorAll<HTMLElement>('.picture .box')];
  const origin = document.querySelector('.picture')?.getBoundingClientRect();
  const at = (x: number, y: number): string => boxes.find((element) => {
    const rect = element.getBoundingClientRect();
    const [left, top] = [rect.left - (origin?.left ?? 0), rect.top - (origin?.top ?? 0)];
    return x > left && x < left + rect.width && y >= top - 1 && y <= top + rect.height + 1;
  })?.innerText ?? `nothing at ${x}, ${y}`;
  return [...document.querySelectorAll<SVGPathElement>('.picture path.ln')].map((path) => {
    const numbers = (path.getAttribute('d') ?? '').match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    return `${at(numbers[0] ?? 0, numbers[1] ?? 0)} > ${at(numbers.at(-2) ?? 0, numbers.at(-1) ?? 0)}`;
  }).sort();
}

describe('a small container', () => {
  it('says it listens, then draws one line per dependency, from its box to the other', { timeout: SLOW }, async () => {
    panel = await openPanel();
    expect(await panel.sent()).toEqual([{ command: 'ready' }]);
    await panel.state(SHOP);
    expect(await panel.page.evaluate(linesDrawn)).toEqual(['Api > Audit', 'Api > Pool', 'Audit > Pool', 'Host > Api']);
    expect(await names('.lane h2')).toEqual(['requests child of app', 'app']);
    expect(await panel.sheet()).toContain('5 services. Select one to see its links.');
  });

  it('a selected service lights its whole path, and the details name its links', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP);
    await node('Audit').click();
    expect(await panel.page.locator('path.ln.lit').count()).toBe(3);
    expect(await names('.box.dim')).toEqual(['Clock']);
    expect(await panel.sheet()).toContain('Used by 1 Api in requests Needs 1 Pool');
    expect(await panel.page.locator('#live').textContent()).toBe('Audit: used by 1 service, needs 1 service');
    expect(await panel.focused()).toBe('box:app\nAudit');
  });

  it('a line that enters another container goes through a port', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP);
    const [top, ports] = await panel.page.evaluate(() => [document.querySelectorAll<HTMLElement>('.lane')[1]?.offsetTop, [...document.querySelectorAll('circle.port')].map((port) => Number(port.getAttribute('cy')))] as const);
    expect(ports.length).toBeGreaterThan(0);
    expect(new Set(ports)).toEqual(new Set([top]));
  });

  it('two ports side by side do not touch', { timeout: SLOW }, async () => {
    panel = await openPanel({ width: 900, height: 900 });
    await panel.state(FOUR);
    const near = await panel.page.evaluate(() => {
      const ports = [...document.querySelectorAll('circle.port')].map((port) => port.getBoundingClientRect());
      return ports.flatMap((port, index) => ports.slice(index + 1).filter((other) => other.top === port.top).map((other) => Math.max(other.left - port.right, port.left - other.right)));
    });
    expect(near.length).toBeGreaterThan(0);
    expect(Math.min(...near)).toBeGreaterThanOrEqual(0);
  });

  it('the title of a container is read over the lines', { timeout: SLOW }, async () => {
    panel = await openPanel({ width: 560, height: 1100 });
    await panel.state(FOUR);
    // What is on top along each title, once the lines answer the pointer: a line, or the title.
    const [over, under] = await panel.page.evaluate(() => {
      const svg = document.querySelector<SVGElement>('.picture svg');
      if (svg === null) throw new Error('no line');
      svg.style.pointerEvents = 'none';
      for (const path of svg.querySelectorAll<SVGPathElement>('path.ln')) path.style.pointerEvents = 'stroke';
      const titles = [...document.querySelectorAll<HTMLElement>('.lane h2')];
      const lines = (): number => titles.flatMap((title) => {
        const [first, last] = [title.firstElementChild, title.lastElementChild].map((part) => part?.getBoundingClientRect());
        if (first === undefined || last === undefined) return [];
        return Array.from({ length: Math.floor(last.right - first.left) * 2 }, (_, index) => document.elementFromPoint(first.left + index / 2, (first.top + first.bottom) / 2));
      }).filter((element) => element?.matches('path.ln')).length;
      const above = lines();
      for (const title of titles) title.style.zIndex = '-1';
      return [above, lines()];
    });
    expect(under).toBeGreaterThan(0);
    expect(over).toBe(0);
    // Its ground hides the line behind it, and is the one of its band.
    expect(await panel.page.evaluate(() => [...document.querySelectorAll('.lane')].map((lane, index) => {
      const [title, band] = [lane.querySelector('h2') ?? lane, index === 0 ? document.body : lane].map((element) => getComputedStyle(element).backgroundColor);
      return title === band ? 'same' : `${title} on ${band}`;
    }))).toEqual(['same', 'same', 'same', 'same']);
  });

  it('related only leaves the services linked to the selected one', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP);
    expect(await panel.page.locator('#related').isDisabled()).toBe(true);
    await node('Clock').click();
    await panel.page.locator('#related').check();
    expect(await names('.box')).toEqual(['Clock']);
    await panel.page.locator('#related').uncheck();
    expect(await panel.page.locator('.box').count()).toBe(5);
  });

  it('the registrations of one multi token are one box, and the details list each of them', { timeout: SLOW }, async () => {
    panel = await openPanel();
    const hook = (provider: string) => reg('Hook', [], { multi: true, provider, providerPlace: { file: `/w/src/${provider}.ts`, start: 3 } });
    await panel.state(stateOf([box('app', [reg('Router', ['Hook']), hook('Trace'), hook('Audit')])]), { container: 'app', registration: 'Hook#1' });
    expect(await panel.page.locator('.box').count()).toBe(2);
    expect(await panel.sheet()).toContain('2 registrations, singleton in app');
    await panel.page.locator('#sheet').getByRole('button', { name: 'Generated code' }).nth(1).click();
    expect((await panel.sent()).at(-1)).toEqual({ command: 'generated', container: 'app', registration: 'Hook#1' });
  });
});

describe('what is wrong', () => {
  it('the panel opens on the missing service, with its fix and everyone who needs it', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(BROKEN);
    expect(await panel.selected()).toBe('Lost');
    expect(await panel.page.locator('.box.lost').count()).toBe(1);
    expect(await panel.page.locator('path.ln.lost').count()).toBe(3);
    expect(await names('.box.stopped')).toEqual(['A', 'B', 'C']);
    expect(await panel.sheet()).toContain("Register 'Lost' in the same container as 'A'");
    expect(await panel.sheet()).toContain('One registration clears all 3 errors.');
  });

  it('the error stays above the map wherever the reader goes, and leads back to it', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(BROKEN);
    await node('Fine').click();
    expect(await panel.alerts()).toBe('Lost is not registered. 3 services need it. Show');
    await panel.page.locator('#alerts').getByRole('button', { name: 'Show' }).click();
    expect(await panel.selected()).toBe('Lost');
  });
});

describe('a big container', () => {
  it('has no line at rest: its boxes are sorted by folder', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(stateOf([bigContainer('app', 60, 3)]));
    expect(await panel.page.locator('path.ln').count()).toBe(0);
    expect(await panel.page.locator('.box').count()).toBe(60);
    expect(await names('.fold > b')).toEqual(['area0', 'area1', 'area2']);
  });

  it('above 300 services the folders are closed, and open one by one', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(BIG);
    expect(await panel.page.locator('.box').count()).toBe(0);
    const folder = panel.page.locator('.fold[title="src/area3"]');
    await folder.click();
    expect(await panel.page.locator('.box').count()).toBe(30);
    expect(await folder.getAttribute('aria-expanded')).toBe('true');
    expect(await panel.focused()).toBe(await folder.getAttribute('data-key'));
    await folder.click();
    expect(await panel.page.locator('.box').count()).toBe(0);
  });

  it('a service with many users is between one frame per folder, each with one line', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(BIG);
    await go('hub');
    expect(await panel.page.locator('[data-side=users] .frame').count()).toBe(10);
    expect(await panel.page.locator('[data-side=users] .box').count()).toBe(60);
    expect(await panel.page.locator('.frames path.ln').count()).toBe(10);
    expect(await seen('Hub')).toBe(true);
  });

  it('the whole map with a selection says which folders are linked to it', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(BIG);
    await go('hub');
    await panel.page.locator('#related').uncheck();
    expect(await names('.hit')).toEqual(Array.from({ length: 10 }, () => '6 related'));
    // Its own folder is open: the reader sees where it is.
    expect(await names('.box')).toEqual(['Hub', 'Lonely']);
    expect(await seen('Hub')).toBe(true);
  });

  it('the services nobody asks for are one click away', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(BIG);
    await panel.page.getByRole('button', { name: '2 services that no service asks for' }).click();
    expect(await names('.box')).toEqual(['Service0', 'Lonely']);
  });
});

describe('the page and the host', () => {
  it('the controls tell the host what to open, and what is selected', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP, { container: 'requests', registration: 'Api' });
    expect(await panel.selected()).toBe('Api');
    const sheet = panel.page.locator('#sheet');
    await sheet.getByRole('button', { name: 'container.ts' }).click();
    await sheet.getByRole('button', { name: 'Generated code' }).click();
    await panel.page.getByRole('button', { name: 'Analyse again' }).click();
    expect((await panel.sent()).slice(1)).toEqual([
      { command: 'selected', container: 'requests', registration: 'Api' },
      { command: 'openFile', path: '/w/src/container.ts', start: 10, end: 20 },
      { command: 'generated', container: 'requests', registration: 'Api' },
      { command: 'refresh' },
    ]);
  });

  it('opening on a container shows its band, and the errors stay in sight', { timeout: SLOW }, async () => {
    panel = await openPanel({ height: 360 });
    const many = (letter: string, needs: string[] = []) => Array.from({ length: 12 }, (_, index) => reg(`${letter}${index}`, index === 0 ? needs : []));
    const two = (needs: string[]) => stateOf([box('app', many('P')), box('requests', many('R', needs), { parent: 'app', diagnostics: needs.map((name) => missing(name, 'R0')) })]);
    await panel.state(two([]), { container: 'app' });
    expect(await scrollOf()).toBeGreaterThan(0);
    await panel.state(two(['Lost']));
    await panel.give({ command: 'select', target: { container: 'requests', registration: 'R1' } });
    await panel.give({ command: 'select', target: { container: 'app' } });
    expect(await panel.page.locator('#alerts .cause').isVisible()).toBe(true);
  });

  it('containers with nothing in common are a list, and each one leads back to it', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(stateOf([box('shop', [reg('Cart')]), box('jobs', [reg('Mailer')])]));
    expect(await names('.page .row')).toEqual(['shop\n1 service', 'jobs\n1 service']);
    await panel.page.locator('.row', { hasText: 'jobs' }).click();
    expect(await names('.box')).toEqual(['Mailer']);
    await panel.page.fill('#query', 'cart');
    await panel.page.getByRole('button', { name: '1 in other containers' }).click();
    expect(await names('.page .row')).toEqual(['Cart\nin shop']);
    await panel.page.keyboard.press('Enter');
    expect(await panel.selected()).toBe('Cart');
    await panel.page.locator('#crumbs').getByRole('button', { name: 'Containers' }).click();
    expect(await panel.page.locator('.page .row').count()).toBe(2);
  });
});

describe('moving in the page', () => {
  it('back gives the scroll, the open lists and the focus again', { timeout: SLOW }, async () => {
    panel = await openPanel({ height: 420 });
    await panel.state(BIG);
    await go('hub');
    const box = panel.page.locator('[data-side=users] .box').nth(40);
    await box.scrollIntoViewIfNeeded();
    const key = await box.getAttribute('data-key');
    const top = await scrollOf();
    expect(top).toBeGreaterThan(0);
    await box.click();
    expect(await panel.selected()).not.toBe('Hub');
    await panel.page.keyboard.press('Alt+ArrowLeft');
    expect(await panel.selected()).toBe('Hub');
    expect(await scrollOf()).toBe(top);
    expect(await panel.focused()).toBe(key);
    await panel.page.locator('#forward').click();
    expect(await panel.selected()).not.toBe('Hub');
  });

  it('a save keeps the page, its scroll and its focus, and shows it is working', { timeout: SLOW }, async () => {
    panel = await openPanel({ height: 420 });
    const wide = stateOf([box('app', [reg('Hub'), ...Array.from({ length: 70 }, (_, index) => reg(`U${index}`, ['Hub'], { source: `src/a${index % 3}/u.ts` }))])]);
    await panel.state(wide);
    await go('hub');
    await panel.page.locator('#sheet summary').click();
    await panel.page.locator('#map').evaluate((map) => { map.scrollTop = 60; });
    await panel.page.locator('#sheet').evaluate((sheet) => { sheet.scrollTop = 90; });
    const key = await panel.focused();
    await panel.give({ command: 'analysing' });
    expect(await panel.page.locator('#busy').isVisible()).toBe(true);
    expect(await panel.selected()).toBe('Hub');
    await panel.state(wide);
    expect(await panel.page.locator('#busy').isVisible()).toBe(false);
    expect(await panel.selected()).toBe('Hub');
    expect(await panel.page.locator('#sheet details[open]').count()).toBe(1);
    expect([await scrollOf(), await scrollOf('#sheet')]).toEqual([60, 90]);
    expect(await panel.focused()).toBe(key);
  });

  it('a click on a service in sight moves nothing', { timeout: SLOW }, async () => {
    panel = await openPanel({ height: 420 });
    await panel.state(stateOf([box('app', Array.from({ length: 40 }, (_, index) => reg(`S${index}`)))]));
    await panel.page.locator('#map').evaluate((map) => { map.scrollTop = 70; });
    await node('S10').click();
    expect(await panel.selected()).toBe('S10');
    expect(await scrollOf()).toBe(70);
  });

  it('a save that breaks the project loses the page, and the next good one gives it back', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP, { container: 'app', registration: 'Pool' });
    await panel.state({ projects: [], failures: [{ tsconfig: '/w/tsconfig.json', name: 'tsconfig.json', error: 'must be assigned' }] });
    expect(await panel.alerts()).toContain('must be assigned');
    await panel.state({ projects: [], failures: [], problem: 'Analysis worker exited (1)' });
    expect(await names('.page pre')).toEqual(['Analysis worker exited (1)']);
    await panel.state(SHOP);
    expect(await panel.selected()).toBe('Pool');
    await panel.page.locator('#back').click();
    expect(await panel.selected()).toBe('');
    expect(await panel.page.locator('.box').count()).toBe(5);
  });

  it('a save on a page seen twice keeps the way back', { timeout: SLOW }, async () => {
    panel = await openPanel();
    const state = stateOf([box('app', [reg('A', ['B']), reg('B')])]);
    await panel.state(state);
    for (const registration of ['A', 'B', 'A']) await panel.give({ command: 'select', target: { container: 'app', registration } });
    await panel.state(state);
    await panel.page.locator('#back').click();
    expect(await panel.selected()).toBe('B');
    await panel.page.locator('#back').click();
    expect(await panel.selected()).toBe('A');
  });

  it('a missing service that is registered stays selected', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(BROKEN);
    await panel.state(stateOf([box('app', [...['A', 'B', 'C'].map((name) => reg(name, ['Lost'])), reg('Lost')])]));
    expect(await panel.selected()).toBe('Lost');
    expect(await panel.sheet()).toContain('Class, singleton in app');
    expect(await panel.alerts()).toBe('');
  });

  it('the page takes no focus when a state comes while the reader types', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP);
    await panel.page.locator('#query').focus();
    await panel.page.keyboard.type('po');
    await panel.state(SHOP);
    expect(await panel.page.evaluate(() => document.activeElement?.id)).toBe('query');
    expect(await panel.page.inputValue('#query')).toBe('po');
    expect(await names('.box:not(.dim)')).toEqual(['Pool']);
  });
});

describe('the keyboard', () => {
  it('finds a service on the map, and opens the best one', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP);
    await panel.page.locator('body').press('/');
    await panel.page.keyboard.type('a');
    expect((await names('.box:not(.dim)')).sort()).toEqual(['Api', 'Audit']);
    await panel.page.keyboard.type('u');
    await panel.page.keyboard.press('Enter');
    expect(await panel.selected()).toBe('Audit');
    expect(await panel.focused()).toBe('box:app\nAudit');
    expect(await panel.page.inputValue('#query')).toBe('');
  });

  it('a big container shows only what is found, by name or by folder', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(BIG);
    await panel.page.fill('#query', 'service29');
    expect(await panel.page.locator('.box').count()).toBe(11);
    await panel.page.fill('#query', 'core');
    expect(await names('.box')).toEqual(['Hub', 'Lonely']);
    await panel.page.keyboard.press('ArrowDown');
    expect(await panel.focused()).toBe('box:app\nHub');
  });

  it('says nothing was found, and escape gives the map back', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(BIG);
    await panel.page.fill('#query', 'zzz');
    expect(await names('.hint')).toEqual(['No service matches “zzz”.']);
    await panel.page.keyboard.press('Enter');
    expect(await panel.selected()).toBe('');
    await panel.page.keyboard.press('Escape');
    expect(await panel.page.inputValue('#query')).toBe('');
    expect(await panel.page.locator('.fold').count()).toBe(11);
  });

  it('chooses the two ends of a path, in the field or on the map', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP, { container: 'requests', registration: 'Host' });
    await panel.page.getByRole('button', { name: 'Path to…' }).click();
    expect(await panel.page.locator('#query').getAttribute('placeholder')).toBe('Path from Host to…');
    await go('pool');
    expect(await panel.sheet()).toContain('Host needs Pool through 1 service');
    expect(await names('.box')).toEqual(['Host', 'Api', 'Pool']);
    expect(await panel.page.evaluate(linesDrawn)).toEqual(['Api > Pool', 'Host > Api']);
    expect(await panel.page.locator('#query').getAttribute('placeholder')).toBe('Find a service');
    await panel.page.locator('#back').click();
    await panel.page.getByRole('button', { name: 'Path to…' }).click();
    await node('Audit').click();
    expect(await panel.sheet()).toContain('Host needs Audit through 1 service');
  });

  it('goes from box to box with the arrows, and one of them answers the Tab key', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(SHOP);
    await node('Host').focus();
    await panel.page.keyboard.press('ArrowDown');
    expect(await panel.focused()).toBe('box:requests\nApi');
    await panel.page.keyboard.press('Enter');
    expect(await panel.selected()).toBe('Api');
    expect(await names('.box[tabindex="0"]')).toEqual(['Api']);
    await panel.page.keyboard.press('Tab');
    expect(await panel.page.evaluate(() => document.querySelector('#sheet')?.contains(document.activeElement))).toBe(true);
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
  return [...document.querySelectorAll<HTMLElement>('body *')].filter((element) => element.offsetParent !== null && !element.closest('.vh, svg, :disabled, :has(> :disabled)')
    && [...element.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim())).map((element) => {
    const grounds: string[] = [];
    for (let at: HTMLElement | null = element; at !== null; at = at.parentElement) grounds.unshift(getComputedStyle(at).backgroundColor);
    // The ground of a lane is beside its boxes, not above them.
    const lane = [...document.querySelectorAll<HTMLElement>('.lane')].findLast((candidate) => element.closest('.picture') !== null && candidate.getBoundingClientRect().top <= element.getBoundingClientRect().top);
    if (lane !== undefined) grounds.unshift(getComputedStyle(lane).backgroundColor);
    const ground = light(mix(grounds));
    const text = light(mix([...grounds, getComputedStyle(element).color]));
    return { text: element.textContent?.trim().slice(0, 40) ?? '', ratio: (Math.max(ground, text) + 0.05) / (Math.min(ground, text) + 0.05) };
  });
}

describe('every theme and width', () => {
  for (const theme of Object.keys(THEMES) as Array<keyof typeof THEMES>) {
    it(`${theme}: every text keeps a contrast of 4.5`, { timeout: SLOW }, async () => {
      panel = await openPanel({ theme });
      for (const [state, target] of [[SHOP, undefined], [SHOP, 'Audit'], [BROKEN, undefined], [BIG, 'Hub'], [stateOf([bigContainer('app', 60, 3)]), 'Service4']] as const) {
        await panel.state(state);
        if (target !== undefined) await panel.give({ command: 'select', target: { container: 'app', registration: target } });
        expect(await panel.page.locator('.box').count()).toBeGreaterThan(0);
        expect((await panel.page.evaluate(contrasts)).filter(({ ratio }) => ratio < 4.5)).toEqual([]);
        await panel.page.locator('#related').evaluate((control: HTMLInputElement) => control.disabled || control.click());
        expect((await panel.page.evaluate(contrasts)).filter(({ ratio }) => ratio < 4.5)).toEqual([]);
      }
    });
  }

  for (const width of [360, 720, 1200]) {
    it(`${width} px: nothing is wider than its pane, and every control is 24 px high`, { timeout: SLOW }, async () => {
      panel = await openPanel({ width });
      const long = stateOf([box('app', [reg('AnExtremelyLongServiceNameThatNoPanelCanShowOnOneLineWithoutBreakingIt', ['Other']), reg('Other', [], { provider: 'AnotherExtremelyLongImplementationNameForTheSameService' })])]);
      for (const [state, search] of [[long, undefined], [long, 'other'], [BIG, undefined], [BIG, 'hub'], [BIG, 'service3'], [BROKEN, undefined], [SHOP, 'api']] as const) {
        await panel.state(state);
        if (search !== undefined) await go(search);
        const wide = await panel.page.evaluate(() => ['header', '#alerts', '#map', '#sheet'].flatMap((pane) => {
          const element = document.querySelector<HTMLElement>(pane);
          const right = (element?.getBoundingClientRect().left ?? 0) + (element?.clientWidth ?? 0);
          return [...document.querySelectorAll<HTMLElement>(`${pane} *`)].filter((inside) => inside.getClientRects().length > 0 && !inside.closest('.nm > *, pre *, #busy, svg') && inside.getBoundingClientRect().right > right + 1).map((inside) => `${pane} ${inside.outerHTML.slice(0, 80)}`);
        }));
        expect(wide).toEqual([]);
        const low = await panel.page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, a[href], summary, input')].filter((element) => element.offsetParent !== null && element.getBoundingClientRect().height < 24).map((element) => element.outerHTML.slice(0, 80)));
        expect(low).toEqual([]);
      }
    });
  }

  it('the details are beside the map in a wide panel, and under it in a narrow one', { timeout: SLOW }, async () => {
    panel = await openPanel({ width: 1200 });
    await panel.state(SHOP);
    const places = () => panel.page.evaluate(() => {
      const [map, sheet] = ['#map', '#sheet'].map((pane) => document.querySelector(pane)?.getBoundingClientRect());
      return map === undefined || sheet === undefined ? '' : sheet.left >= map.right ? 'beside' : sheet.top >= map.bottom ? 'under' : 'over';
    });
    expect(await places()).toBe('beside');
    await panel.page.setViewportSize({ width: 500, height: 600 });
    expect(await places()).toBe('under');
  });

  it('the picture follows the width of the panel', { timeout: SLOW }, async () => {
    panel = await openPanel({ width: 1200 });
    await panel.state(SHOP);
    await panel.page.setViewportSize({ width: 380, height: 600 });
    await expect.poll(() => panel.page.evaluate(() => [...document.querySelectorAll('.box')].every((element) => element.getBoundingClientRect().right <= innerWidth))).toBe(true);
    expect(await panel.page.evaluate(linesDrawn)).toEqual(['Api > Audit', 'Api > Pool', 'Audit > Pool', 'Host > Api']);
  });

  it('2,464 services are filtered while the reader types', { timeout: SLOW }, async () => {
    panel = await openPanel();
    await panel.state(stateOf([bigContainer('app', 2464, 80)]));
    await panel.page.locator('#query').focus();
    await panel.page.keyboard.type('service1234');
    expect(await names('.box')).toEqual(['Service1234']);
  });
});
