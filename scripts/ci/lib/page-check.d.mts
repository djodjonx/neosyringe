import type { Browser } from 'playwright';

export type FailureKind = 'overlay' | 'request' | 'page-error' | 'no-answer' | 'missing-value';

export interface PageFailure {
  kind: FailureKind;
  text: string;
}

export interface PageExpectation {
  /** The element that shows the value resolved from the container. */
  selector: string;
  expected: string;
  /** How long the page has to answer, then to show the value. */
  timeout?: number;
}

export declare function checkPage(browser: Browser, url: string, expectation: PageExpectation): Promise<PageFailure[]>;
