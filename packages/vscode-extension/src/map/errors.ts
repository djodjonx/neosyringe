import type { PanelDiagnostic, PanelFailure } from '../panel/protocol';
import { button, fold, h, icon, plural, wrap } from './html';
import { errorsOf, type Cause, type Family, type Model } from './model';

const GUIDE = 'https://djodjonx.github.io/neosyringe/api/errors';
/** The causes shown before the reader asks for the others. */
const SHOWN = 3;

export const placeValue = (place: { file: string; start: number; end?: number }): string => JSON.stringify([place.file, place.start, place.end ?? place.start]);

export const baseName = (file: string): string => file.split(/[\\/]/).at(-1) ?? file;

/** The first line of what is wrong: the missing service, else the words of the analyzer. */
function titleOf(cause: Cause, model: Model): string {
  const item = cause.item === undefined ? undefined : model.items.get(cause.item);
  return item === undefined ? wrap(cause.diagnostics[0]?.message ?? '') : `${wrap(item.name)} is not registered.`;
}

/** What is wrong, in the words of the analyzer, what it proposes, and where the rule is explained. */
export function causeBlock(cause: Cause): string {
  const [first] = cause.diagnostics;
  if (first === undefined) return '';
  const parts = [`<p>${wrap(first.message)}</p>`];
  if (first.code === 'NEO_CYCLE' && first.chain.length > 0) parts.push(`<p>${first.chain.map(wrap).join(' → ')}</p>`);
  if (first.hint !== undefined) parts.push(`<p><b>Fix:</b> ${wrap(first.hint)}</p>`);
  if (cause.item !== undefined && cause.diagnostics.length > 1) parts.push(`<p>One registration clears all ${cause.diagnostics.length} errors.</p>`);
  return `<div class="diag ${cause.severity}">${guideOf(first)}${parts.join('')}</div>`;
}

function guideOf({ code }: PanelDiagnostic): string {
  if (code === undefined) return '';
  return `<a class="code" href="${GUIDE}#${h(code.toLowerCase().replaceAll('_', '-'))}">${h(code)}</a>`;
}

/** The button that goes to the line of a diagnostic. */
export function placeOf(cause: Cause): string {
  const [first] = cause.diagnostics;
  return first === undefined ? '' : button(`${icon('goto')}${h(baseName(first.place.file))}:${first.line}`, 'open', placeValue(first.place));
}

/** One line per cause above the map, whatever is selected. `shown`: the cause the details already show. */
export function alertsOf(family: Family | undefined, failures: readonly PanelFailure[], model: Model, open: ReadonlySet<string>, shown?: string): string {
  const line = (cause: Cause): string => {
    const users = cause.item === undefined ? undefined : model.items.get(cause.item)?.users.length;
    const note = users === undefined ? '' : ` <span>${users === 1 ? '1 service needs' : `${plural(users, 'service')} need`} it.</span>`;
    return `<div class="cause ${cause.severity}">${icon(cause.severity)}<p><b>${titleOf(cause, model)}</b>${note}</p>${cause.id === shown ? '' : button('Show', 'cause', cause.id)}</div>`;
  };
  const errors = family === undefined ? [] : errorsOf(family);
  const warnings = family?.causes.filter((cause) => cause.severity === 'warning') ?? [];
  const rest = errors.slice(SHOWN);
  return [
    ...failures.map((failure) => fold(`failure:${failure.name}`, `${icon('error')}<b>${wrap(failure.name)} could not be read</b>`, `<pre>${h(failure.error)}</pre>`, failures.length === 1 ? new Set([`failure:${failure.name}`]) : open)),
    ...errors.slice(0, SHOWN).map(line),
    rest.length > 0 ? fold('causes', `${plural(rest.length, 'other error')}`, rest.map(line).join(''), open) : '',
    warnings.length > 0 ? fold('warnings', `${icon('warning')}${plural(warnings.length, 'warning')}`, warnings.map(line).join(''), open) : '',
  ].join('');
}
