// Narrowing for JSON read by the tests of tests/ci: `JSON.parse` gives `unknown`, and a field is checked before it is used.

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseJson(text: string): unknown {
  return JSON.parse(text);
}

/** The JSON `text` as an object, or a thrown error that names `what`. */
export function recordOf(text: string, what: string): Record<string, unknown> {
  const parsed = parseJson(text);
  if (!isRecord(parsed)) throw new Error(`${what} is not a JSON object`);
  return parsed;
}

export function stringsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function stringField(value: Record<string, unknown>, key: string): string {
  const field = value[key];
  if (typeof field !== 'string') throw new Error(`${key} is not a string`);
  return field;
}

export function boolField(value: Record<string, unknown>, key: string): boolean {
  const field = value[key];
  if (typeof field !== 'boolean') throw new Error(`${key} is not a boolean`);
  return field;
}

/** The array held by `key`, each item narrowed by `item` (which returns undefined for a bad one). */
export function listField<T>(value: Record<string, unknown>, key: string, item: (entry: unknown) => T | undefined): T[] {
  const field = value[key];
  if (!Array.isArray(field)) throw new Error(`${key} is not an array`);
  return field.map((entry) => {
    const narrowed = item(entry);
    if (narrowed === undefined) throw new Error(`an item of ${key} has the wrong shape`);
    return narrowed;
  });
}
