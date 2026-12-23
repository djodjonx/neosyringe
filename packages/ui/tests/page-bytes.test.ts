import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { buildProjectHtml, buildWebviewScript, type ProjectGraphs } from '../src/html';
import type { SerializableNode } from '../src/types';

// The page is compared with the bytes the source wrote before it was split (`fixtures/page-bytes`): one character changed
// in a template fails here. A change of the page on purpose replaces the fixtures in the same pull request.

const NONCE = 'fixed-nonce';
const NOW = 1_700_000_001_234;
const LIBRARY = '<<GRAPH-LIBRARY>>';

function node(tokenId: string, fields: Partial<SerializableNode> = {}): SerializableNode {
  return { tokenId, lifecycle: 'singleton', type: 'explicit', dependencies: [], optionalDependencies: [], ...fields };
}

// `Logger` has no node: one ghost, asked for twice. `Shared` is a parent node, `Config` a value, the repository a factory.
const APP_NODES: SerializableNode[] = [
  node('a1b2c3d4_UserService', {
    dependencies: ['UserRepository_d6f15683', 'Config', 'Logger', 'Repo<User>'],
    optionalDependencies: ['Logger'],
  }),
  node('UserRepository_d6f15683', { type: 'factory', lifecycle: 'transient', dependencies: ['Config', 'Logger'] }),
  node('Config', { type: 'value' }),
  node('Repo<User>', { type: 'autowire', lifecycle: 'transient' }),
  node('Shared', { type: 'parent' }),
  node('ILogger', { type: 'alias', dependencies: ['Shared'] }),
];

const TWO_PROJECTS: ProjectGraphs[] = [
  {
    projectName: '@scope/<web>',
    graphs: [
      {
        containerId: 'c1',
        containerName: 'App<Main>',
        exportedVariableName: 'appContainer',
        sourceFileName: '/repo/packages/web/src/<di>.ts',
        nodes: APP_NODES,
        roots: ['a1b2c3d4_UserService'],
      },
      { containerId: 'c2', containerName: 'NamedOnly', nodes: [node('Alone')], roots: ['Alone'] },
      { containerId: 'c3', nodes: [node('Bare')], roots: [] },
      { containerId: 'c4', containerName: 'Empty', nodes: [], roots: [] },
    ],
  },
  { projectName: 'api', graphs: [{ containerId: 'c5', nodes: [node('Server')], roots: ['Server'] }] },
  { projectName: 'no-graph', graphs: [] },
];

const ONE_CONTAINER: ProjectGraphs[] = [
  { projectName: 'solo', graphs: [{ containerId: 'c1', nodes: [node('Only')], roots: ['Only'] }] },
];

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/page-bytes/${name}.txt`, import.meta.url), 'utf8');
}

function uriPage(projects: ProjectGraphs[]): string {
  return buildProjectHtml(projects, NONCE, 'vscode-resource:', 'https://host/webview.js', 'https://host/cytoscape.js');
}

/** The page with the library inlined, the 565 KB of the library replaced by a marker. */
function inlinedPage(projects: ProjectGraphs[]): string {
  const library = readFileSync(new URL('../dist/graph-library.js', import.meta.url), 'utf8');
  const parts = buildProjectHtml(projects, NONCE).split(library);
  expect(parts).toHaveLength(2);
  return parts.join(LIBRARY);
}

afterEach(() => {
  vi.restoreAllMocks();
});

it('the page equals the bytes of the unchanged source', () => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  const pages = {
    'uri-two-projects': uriPage(TWO_PROJECTS),
    'uri-one-container': uriPage(ONE_CONTAINER),
    'uri-no-project': uriPage([]),
    'inline-two-projects': inlinedPage(TWO_PROJECTS),
    'webview-script': buildWebviewScript(),
  };
  for (const [name, page] of Object.entries(pages)) expect(page, name).toBe(fixture(name));
});
