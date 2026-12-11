import { readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// The built asset is for a browser: it only asks the document whether modulepreload is supported.
globalThis.document = { createElement: () => ({ relList: { supports: () => true } }), querySelectorAll: () => [] };

const assets = readdirSync('dist/assets').filter((file) => file.endsWith('.js'));
await import(pathToFileURL(`dist/assets/${assets[0]}`).href);
