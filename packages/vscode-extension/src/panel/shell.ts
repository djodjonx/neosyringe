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
<header>${button('back', 'Back', 'Back (Alt+Left)')}${button('forward', 'Forward', 'Forward (Alt+Right)')}
<label class="find"><i class="ci ci-search" aria-hidden="true"></i><input id="query" type="search" placeholder="Find a service" aria-label="Find a service" title="Find a service ( / )" autocomplete="off" spellcheck="false"></label>
<label class="chk" title="Show only what the selected service uses and what uses it"><input id="related" type="checkbox" disabled>Related only</label>${button('refresh', 'Analyse again', 'Analyse again')}
<div id="busy" role="progressbar" aria-label="Analysing the project"></div></header>
<nav id="crumbs" aria-label="Containers" hidden></nav>
<div id="alerts" role="region" aria-label="Errors"></div>
<main id="body" class="alone"><div id="map" tabindex="-1" role="region" aria-label="Map of the services. The arrow keys go from box to box."><p class="hint">Analysing the project…</p></div><aside id="sheet" aria-label="Details"></aside></main>
<div id="live" class="vh" role="status"></div>
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
}
