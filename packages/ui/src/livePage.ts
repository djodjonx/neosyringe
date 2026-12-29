import { buildProjectHtml, buildStandaloneHtml as buildFilePage } from './html';
import type { SerializableDiagnostic, SerializableGraph } from './types';

/** Where the live page reads what changed: a stream of server events of its own origin. */
const EVENTS_URL = '/__neosyringe/events';

/** A container with no box has no tab: its errors are in the panel. */
function drawn(graph: SerializableGraph): boolean {
  return graph.nodes.length > 0 || (graph.multiNodes?.length ?? 0) > 0;
}

/** Each blocking error of the graphs once: two containers of a file may both be listed with it. */
function errorsOf(graphs: readonly SerializableGraph[]): SerializableDiagnostic[] {
  const found = new Map<string, SerializableDiagnostic>();
  for (const { code, message, file, line, column, severity, type } of graphs.flatMap((graph) => graph.diagnostics ?? [])) {
    if (severity !== 'error') continue;
    found.set(JSON.stringify([code, message, file, line, column]), { code, message, file, line, column, severity, type });
  }
  return [...found.values()];
}

/** The one project of the page. `buildProjectHtml` leaves out a project with no container. */
function projectsOf(graphs: readonly SerializableGraph[]) {
  return [{ projectName: 'Containers', graphs: graphs.filter(drawn) }];
}

/** The JSON of a script tag: no `<`, so a message never closes the tag. */
function errorData(graphs: readonly SerializableGraph[]): string {
  return JSON.stringify(errorsOf(graphs)).replace(/</g, '\\u003c');
}

const ERROR_STYLE = `<style>
    #live-errors{background:#181825;color:#f38ba8;font-size:12px;max-height:35%;overflow:auto;flex-shrink:0}
    #live-errors div{padding:6px 16px;border-bottom:1px solid #313244}
    #live-errors pre{color:#cdd6f4;font-family:monospace;white-space:pre-wrap}
  </style>`;

/** Runs after the script of the page: it reads its `DATA`, `render` and `esc`. */
const LIVE_SCRIPT = `let shownErrors = JSON.parse(document.getElementById('neosyringe-errors').textContent || '[]');

function renderErrors() {
  document.getElementById('live-errors').innerHTML = shownErrors.map(d =>
    '<div><b>' + esc(d.file) + ':' + esc(d.line) + ':' + esc(d.column) + '</b> ' + esc(d.code || '') + '<pre>' + esc(d.message) + '</pre></div>'
  ).join('');
}

function showState(state) {
  if (JSON.stringify([state.projects, state.errors]) === JSON.stringify([DATA, shownErrors])) return;
  const chosen = DATA[activePkg] && DATA[activePkg].containers[activeTab];
  DATA.splice(0, DATA.length, ...state.projects);
  shownErrors = state.errors;
  const containers = DATA[0] ? DATA[0].containers : [];
  const kept = chosen ? containers.findIndex(c => c.sourcePath === chosen.sourcePath && c.name === chosen.name) : -1;
  activePkg = 0;
  activeTab = Math.max(kept, 0);
  document.querySelector('.topbar-meta').textContent = DATA.length + ' package' + (DATA.length !== 1 ? 's' : '') +
    ' · ' + containers.length + ' container' + (containers.length !== 1 ? 's' : '');
  if (!DATA[0]) document.getElementById('tabs').innerHTML = '';
  render();
  renderErrors();
}

renderErrors();
new EventSource('${EVENTS_URL}').onmessage = e => showState(JSON.parse(e.data));
`;

/**
 * The page a dev server serves: the standalone page, its errors above the graph, and a script that keeps both up to date
 * from the server. Its policy allows its own origin to be connected to and nothing more.
 */
function buildLiveHtml(graphs: readonly SerializableGraph[]): string {
  const nonce = globalThis.crypto.randomUUID().replace(/-/g, '');
  const errorTag = `<script nonce="${nonce}" type="application/json" id="neosyringe-errors">${errorData(graphs)}</script>`;
  const added = `${ERROR_STYLE}\n${errorTag}\n<script nonce="${nonce}">${LIVE_SCRIPT}</script>\n</body>`;
  const page = buildProjectHtml(projectsOf(graphs), nonce)
    // The first of each is the one of the page: the library and the data come after the policy, and hold no tab bar.
    .replace("img-src data: blob:;", () => "img-src data: blob:; connect-src 'self';")
    .replace('<div class="tabs" id="tabs"></div>', (tabs) => `<div id="live-errors"></div>\n    ${tabs}`);
  const end = page.lastIndexOf('</body>');
  return `${page.slice(0, end)}${added}${page.slice(end + '</body>'.length)}`;
}

/**
 * Builds a self-contained HTML page that renders one Cytoscape diagram per graph.
 * Suitable for writing to disk (CLI --graph). With `live`, the page of a dev server: it follows the server.
 */
export function buildStandaloneHtml(graphs: SerializableGraph[], { live = false }: { live?: boolean } = {}): string {
  return live ? buildLiveHtml(graphs) : buildFilePage(graphs);
}
