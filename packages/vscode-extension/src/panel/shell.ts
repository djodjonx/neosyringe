/** What the page needs from the host, already as addresses of the webview. */
export interface ShellParts {
  nonce: string;
  /** `webview.cspSource`. */
  source: string;
  script: string;
  style: string;
}

/** The page, written once. All it shows comes later, in messages: a save never reloads it. */
export function shellHtml({ nonce, source, script, style }: ShellParts): string {
  return `${nonce}${source}${script}${style}` === '' ? '' : '<!DOCTYPE html>';
}
