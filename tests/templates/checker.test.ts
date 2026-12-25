// The page checker of `templates:check`, on small pages served over HTTP and opened in Chromium.
import { createServer, type Server } from 'node:http';
import { chromium, type Browser } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { checkPage } from '../../scripts/ci/lib/page-check.mjs';

/** A body, a connection closed with no answer, or no answer at all. */
type Route = { type: 'html' | 'js'; body: string } | 'close' | 'silent';

let browser: Browser;
let server: Server | undefined;

beforeAll(async () => {
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser.close();
});

afterEach(async () => {
  const running = server;
  server = undefined;
  if (running === undefined) return;
  running.closeAllConnections();
  await new Promise((resolve) => running.close(resolve));
});

/** Serves `routes` on a free port; any other path is a 404. Returns the origin. */
async function serve(routes: Record<string, Route>): Promise<string> {
  const started = createServer((request, response) => {
    const route = routes[request.url ?? ''];
    if (route === 'silent') return;
    if (route === 'close') return void request.socket.destroy();
    response.writeHead(route === undefined ? 404 : 200, { 'content-type': route?.type === 'js' ? 'text/javascript' : 'text/html' });
    response.end(route?.body ?? '');
  });
  server = started;
  await new Promise<void>((resolve) => started.listen(0, '127.0.0.1', resolve));
  const address = started.address();
  if (typeof address !== 'object' || address === null) throw new Error('no port');
  return `http://127.0.0.1:${address.port}`;
}

const page = (body: string): Route => ({ type: 'html', body: `<!doctype html><link rel="icon" href="data:,">${body}` });
const VALUE = '<p id="value">John Doe</p>';
const expectation = { selector: '#value', expected: 'John Doe', timeout: 5000 };

describe('page checker', () => {
  it('an overlay is an error', async () => {
    const overlay = `<script>
      const element = document.createElement('vite-error-overlay');
      element.attachShadow({ mode: 'open' }).innerHTML = '<style>.message{color:red}</style><pre class="message">[plugin] boom in deps</pre>';
      document.body.append(element);
    </script>`;
    const origin = await serve({ '/': page(`<body>${overlay}`) });
    expect(await checkPage(browser, `${origin}/`, expectation)).toEqual([{ kind: 'overlay', text: '[plugin] boom in deps' }]);
  });

  it('a missing script is a failed request', async () => {
    const origin = await serve({ '/': page(`${VALUE}<script src="/missing.js"></script>`) });
    expect(await checkPage(browser, `${origin}/`, expectation)).toEqual([{ kind: 'request', text: `${origin}/missing.js answered 404` }]);
  });

  it('a script whose connection is closed is one failed request', async () => {
    const origin = await serve({ '/': page(`${VALUE}<script src="/closed.js"></script>`), '/closed.js': 'close' });
    expect(await checkPage(browser, `${origin}/`, expectation)).toEqual([
      { kind: 'request', text: expect.stringContaining(`${origin}/closed.js failed: net::`) },
    ]);
  });

  it('a throwing page is an error', async () => {
    const origin = await serve({ '/': page(`${VALUE}<script>throw new Error('kaboom')</script>`) });
    expect(await checkPage(browser, `${origin}/`, expectation)).toEqual([{ kind: 'page-error', text: 'kaboom' }]);
  });

  it('silence is no answer', async () => {
    const origin = await serve({ '/': 'silent' });
    expect(await checkPage(browser, `${origin}/`, { ...expectation, timeout: 1000 })).toEqual([
      { kind: 'no-answer', text: expect.stringContaining(`${origin}/`) },
    ]);
  });

  it('a page without the expected value is one error', async () => {
    const origin = await serve({ '/': page('<p id="value">nothing here</p>') });
    expect(await checkPage(browser, `${origin}/`, { ...expectation, timeout: 1000 })).toEqual([
      { kind: 'missing-value', text: '"John Doe" not found in "#value" after 1000 ms; found: "nothing here"' },
    ]);
  });

  it('a healthy page passes', async () => {
    const origin = await serve({ '/': page(`<p id="value"></p><script src="/ok.js"></script>`), '/ok.js': { type: 'js', body: `document.querySelector('#value').textContent = 'John Doe';` } });
    expect(await checkPage(browser, `${origin}/`, expectation)).toEqual([]);
  });
});
