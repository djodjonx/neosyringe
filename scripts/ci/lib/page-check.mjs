// scripts/ci/lib/page-check.mjs
// Opens a page in Chromium and reports what a reader of the page would see go wrong: the Vite error overlay, a failed
// request, a page error, no answer, or the value resolved from the container that never shows. A healthy page: nothing.

/** The message of the Vite overlay, or undefined with no overlay. Read inside the page. */
function overlayText() {
  const overlay = globalThis.document.querySelector('vite-error-overlay');
  if (overlay === null) return undefined;
  const shadow = overlay.shadowRoot;
  return (shadow?.querySelector('.message')?.textContent ?? shadow?.textContent ?? overlay.textContent ?? '').trim();
}

/** Whether the page has something to report: the value, or an overlay that hides it. Read inside the page. */
function settled({ selector, expected }) {
  const { document } = globalThis;
  return document.querySelector('vite-error-overlay') !== null || (document.querySelector(selector)?.textContent ?? '').includes(expected);
}

/** The text of the expected element, else of the whole body. Read inside the page. */
function shownText(selector) {
  const element = globalThis.document.querySelector(selector) ?? globalThis.document.body;
  return (element?.textContent ?? '').trim().slice(0, 500);
}

export async function checkPage(browser, url, { selector, expected, timeout = 30_000 }) {
  const failures = [];
  const page = await browser.newPage();
  // Chromium also aborts the script an error status answered: one failure per request.
  const refused = new Set();
  page.on('response', (response) => {
    if (response.status() < 400) return;
    refused.add(response.request());
    failures.push({ kind: 'request', text: `${response.url()} answered ${response.status()}` });
  });
  page.on('requestfailed', (request) => {
    if (refused.has(request)) return;
    failures.push({ kind: 'request', text: `${request.url()} failed: ${request.failure()?.errorText ?? 'no reason'}` });
  });
  page.on('pageerror', (error) => failures.push({ kind: 'page-error', text: error.message }));
  try {
    try {
      await page.goto(url, { timeout, waitUntil: 'load' });
    } catch (error) {
      // The failed navigation is also a failed request: one answer is missing, one failure.
      return [{ kind: 'no-answer', text: `${url}: ${error.message.split('\n')[0]}` }];
    }
    // The dev server sends its error over a socket after the load: the network must settle before the overlay is read.
    await page.waitForLoadState('networkidle', { timeout }).catch(() => {});
    // A page that already failed shows no value for that reason: no wait, and no second failure.
    const shown = failures.length > 0 || await page.waitForFunction(settled, { selector, expected }, { timeout }).then(() => true, () => false);
    const overlay = await page.evaluate(overlayText);
    if (overlay !== undefined) failures.unshift({ kind: 'overlay', text: overlay });
    else if (!shown) {
      const found = await page.evaluate(shownText, selector);
      failures.push({ kind: 'missing-value', text: `"${expected}" not found in "${selector}" after ${timeout} ms; found: "${found}"` });
    }
    return failures;
  } finally {
    await page.close();
  }
}
