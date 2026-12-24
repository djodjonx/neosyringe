import type { PanelDiagnostic } from '../panel/protocol';
import { button, fold, h, icon, plural, wrap } from './html';
import type { Cause, Family, Model } from './model';

const GUIDE = 'https://djodjonx.github.io/neosyringe/api/errors';
/** The causes shown before the reader asks for the others. */
const SHOWN = 3;

export const placeValue = (place: { file: string; start: number; end?: number }): string => JSON.stringify([place.file, place.start, place.end ?? place.start]);

const baseName = (file: string): string => file.split(/[\\/]/).at(-1) ?? file;

export const isMissing = (cause: Cause): boolean => cause.item !== undefined;

/** The title of a cause: the missing service, else the words of the analyzer. */
function titleOf(cause: Cause, model: Model): string {
  const item = cause.item === undefined ? undefined : model.items.get(cause.item);
  return item === undefined ? wrap(cause.diagnostics[0]?.message ?? '') : `${wrap(item.name)} is not registered`;
}

/** What is wrong, in the words of the analyzer, what it proposes, and where to go. */
export function causeBody(cause: Cause, model: Model, onItsPage = false): string {
  const [first] = cause.diagnostics;
  if (first === undefined) return '';
  const band = cause.band === undefined ? undefined : model.bands.get(cause.band);
  const item = cause.item === undefined ? undefined : model.items.get(cause.item);
  const others = cause.diagnostics.length - 1;
  const parts: string[] = [];
  if (item !== undefined) parts.push(`<p>${wrap(first.message)}</p>`);
  if (item !== undefined && others > 0) parts.push(`<p>${plural(others, 'other error')} with the same cause.</p>`);
  if (first.code === 'NEO_CYCLE' && first.chain.length > 0) parts.push(`<p>${first.chain.map(wrap).join(' → ')}</p>`);
  if (first.hint !== undefined) parts.push(`<p class="hint">${wrap(first.hint)}</p>`);
  const actions = [button(`Go to ${h(baseName(first.place.file))}, line ${first.line}`, 'open', placeValue(first.place), true)];
  if (item !== undefined && band?.container !== undefined) actions.push(button(`Go to ${h(band.name)}`, 'open', placeValue(band.container.place)));
  if (item !== undefined && !onItsPage) actions.push(button(`Show the ${plural(item.users.length, 'service')} that ask${item.users.length === 1 ? 's' : ''} for it`, 'service', item.id));
  actions.push(guideOf(first));
  return `${parts.join('')}<p class="acts">${actions.join('')}</p>`;
}

function guideOf({ code }: PanelDiagnostic): string {
  if (code === undefined) return '';
  return `<a class="lnk" href="${GUIDE}#${h(code.toLowerCase().replaceAll('_', '-'))}">${h(code)}</a>`;
}

/** One cause is written in full. Several are a list, the widest first, each opened by the reader. */
export function errorBlock(family: Family, model: Model, open: ReadonlySet<string>): string {
  const errors = family.causes.filter((cause) => cause.severity === 'error');
  const warnings = family.causes.filter((cause) => cause.severity === 'warning');
  const [first] = errors;
  const row = (cause: Cause): string => fold(`cause:${cause.id}`, titleOf(cause, model), isMissing(cause) ? plural(cause.diagnostics.length, 'error') : '', `<div class="in">${causeBody(cause, model)}</div>`, open);
  const parts: string[] = [];
  if (first !== undefined && errors.length === 1) {
    parts.push(`<section class="err"><h3 class="bad">${icon('error')}<span>${titleOf(first, model)}</span></h3><p>The build stops.</p>${causeBody(first, model)}</section>`);
  } else if (errors.length > 1) {
    const rest = errors.slice(SHOWN);
    parts.push(`<section class="err"><h3 class="bad">${icon('error')}<span>${titleOfMany(errors)}</span></h3>${errors.slice(0, SHOWN).map(row).join('')}${rest.length > 0 ? fold('causes', `${rest.length} more`, '', `<div class="in">${rest.map(row).join('')}</div>`, open) : ''}</section>`);
  }
  if (warnings.length > 0) parts.push(`<section class="warn">${fold('warnings', `${icon('warning')} ${plural(warnings.length, 'warning')}`, '', `<div class="in">${warnings.map(row).join('')}</div>`, open)}</section>`);
  return parts.join('');
}

function titleOfMany(errors: readonly Cause[]): string {
  const missing = errors.filter(isMissing).length;
  return missing === errors.length ? `${plural(missing, 'service')} ${missing === 1 ? 'is' : 'are'} not registered. The build stops.` : `${plural(errors.length, 'thing')} to fix. The build stops.`;
}

export function failuresBlock(failures: ReadonlyArray<{ name: string; error: string }>, open: ReadonlySet<string>): string {
  if (failures.length === 0) return '';
  const [first] = failures;
  if (failures.length === 1 && first !== undefined) return `<section class="err"><h3 class="bad">${icon('error')}<span>${wrap(first.name)} could not be read</span></h3><pre>${h(first.error)}</pre></section>`;
  const rows = failures.map((failure) => fold(`failure:${failure.name}`, wrap(failure.name), '', `<div class="in"><pre>${h(failure.error)}</pre></div>`, open));
  return `<section class="err"><h3 class="bad">${icon('error')}<span>${plural(failures.length, 'project')} could not be read</span></h3>${rows.join('')}</section>`;
}
