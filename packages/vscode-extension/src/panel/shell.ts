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
  const button = (id: string, label: string, title: string): string =>
    `<button class="ic" id="${id}"${id === 'refresh' ? ' data-act="refresh"' : ' disabled'} title="${title}" aria-label="${label}"><i class="ci ci-${id}" aria-hidden="true"></i></button>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${source}; font-src ${source}; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${style}">
<title>NeoSyringe Graph</title>
</head>
<body>
<header>${button('back', 'Back', 'Back (Alt+Left)')}${button('forward', 'Forward', 'Forward (Alt+Right)')}<nav id="crumbs" aria-label="Location"></nav>${button('refresh', 'Analyse again', 'Analyse again')}
<input id="query" type="text" role="combobox" aria-expanded="false" aria-controls="hits" aria-autocomplete="list" autocomplete="off" spellcheck="false">
<div id="pop" hidden><div id="hits" role="listbox" aria-label="Matches" tabindex="-1"></div><p id="note"></p></div>
<div id="busy" role="progressbar" aria-label="Analysing the project"></div></header>
<main id="body" tabindex="-1"><p class="key">Analysing the project…</p></main>
<div id="live" class="vh" role="status"></div>
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
}
