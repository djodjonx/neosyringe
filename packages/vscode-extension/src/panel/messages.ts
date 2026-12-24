import type { PageMessage } from './protocol';

/** A message of the page, or `undefined` for anything else: what comes from a webview is checked field by field. */
export function pageMessage(value: unknown): PageMessage | undefined {
  if (typeof value !== 'object' || value === null || !('command' in value)) return undefined;
  if (value.command === 'ready' || value.command === 'refresh') return { command: value.command };
  if (value.command === 'openFile' && 'path' in value && typeof value.path === 'string') {
    const start = offsetOf(value, 'start');
    const end = offsetOf(value, 'end');
    return { command: 'openFile', path: value.path, ...(start !== undefined ? { start, end: Math.max(start, end ?? start) } : {}) };
  }
  if (value.command === 'generated' && 'container' in value && 'registration' in value && typeof value.container === 'string' && typeof value.registration === 'string') {
    return { command: 'generated', container: value.container, registration: value.registration };
  }
  if (value.command === 'selected' && 'container' in value && typeof value.container === 'string') {
    const registration: unknown = Reflect.get(value, 'registration');
    return { command: 'selected', container: value.container, ...(typeof registration === 'string' ? { registration } : {}) };
  }
  return undefined;
}

function offsetOf(value: object, key: string): number | undefined {
  const offset: unknown = Reflect.get(value, key);
  return typeof offset === 'number' && Number.isSafeInteger(offset) && offset >= 0 ? offset : undefined;
}
