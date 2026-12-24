import { describe, expect, it } from 'vitest';
import { modelOf } from '../src/map/model';
import { commonEnd, labelOf, sectionsOf, type Section } from '../src/map/sections';
import { box, reg, stateOf } from './helpers/states';

/** `folders`: how many services each folder has. `needs`: from the first service of a folder to the first of another. */
function sections(folders: Record<string, number>, needs: Array<[string, string]> = []): Section[] {
  const name = (folder: string, index: number): string => `${folder.replaceAll('/', '_') || 'top'}${index}`;
  const registrations = Object.entries(folders).flatMap(([folder, count]) => Array.from({ length: count }, (_, index) =>
    reg(name(folder, index), index === 0 ? needs.filter(([from]) => from === folder).map(([, to]) => name(to, 0)) : [], { source: `${folder === '' ? '' : `${folder}/`}f${index}.ts` })));
  return sectionsOf('app', modelOf(stateOf([box('app', registrations)])).families[0]?.items ?? []);
}
const shown = (all: Section[]): string[] => all.map((section) => {
  const { name, above } = labelOf(section, all);
  return `${name}${above === '' ? '' : ` in ${above}`}: ${section.items.length}`;
});

describe('the folders of a big container', () => {
  it('each folder is a section, the ones that ask before the ones that are asked', () => {
    const all = sections({ 'src/a-store': 20, 'src/jobs': 20, 'src/z-http': 20 }, [['src/z-http', 'src/jobs'], ['src/jobs', 'src/a-store'], ['src/z-http', 'src/a-store']]);
    expect(shown(all)).toEqual(['z-http: 20', 'jobs: 20', 'a-store: 20']);
    expect(all[0]?.needs.map(({ path }) => path).sort()).toEqual(['src/a-store', 'src/jobs']);
    expect(all[2]?.needs).toEqual([]);
  });

  it('sixty services stay together, sixty-one are shown by sub-folder', () => {
    expect(shown(sections({ 'src/a/x': 30, 'src/a/y': 30, 'src/b': 30 }))).toEqual(['a: 60', 'b: 30']);
    expect(shown(sections({ 'src/a/x': 30, 'src/a/y': 31, 'src/b': 30 }))).toEqual(['x in a: 30', 'y in a: 31', 'b: 30']);
  });

  it('the services directly in a folder have a section of their own beside its sub-folders', () => {
    expect(shown(sections({ 'src/a': 10, 'src/a/x': 60, 'src/b': 30 }))).toEqual(['a: 10', 'x in a: 60', 'b: 30']);
  });

  it('folders of three services share a section, the last one; a folder of four keeps its own', () => {
    expect(shown(sections({ 'src/a': 30, 'src/b': 4, 'src/c': 3, 'src/d': 2 }))).toEqual(['a: 30', 'b: 4', '2 small folders: 5']);
  });

  it('one small folder alone keeps its name', () => {
    expect(shown(sections({ 'src/a': 30, 'src/b': 30, 'src/c': 30, 'src/d': 1 }))).toEqual(['a: 30', 'b: 30', 'c: 30', 'd: 1']);
  });

  it('two folders with one name say what is above them', () => {
    expect(shown(sections({ 'src/a/x': 40, 'src/a/services': 40, 'src/b/y': 40, 'src/b/services': 40 })).filter((label) => label.startsWith('services'))).toEqual(['services in a: 40', 'services in b: 40']);
  });

  it('every service is in one section, once, and no service gives no section', () => {
    const all = sections({ 'src/a/x': 70, 'src/a/y/z': 80, 'src/a': 1, 'src/b/c/d': 2, src: 1, '': 1 });
    const names = all.flatMap(({ items }) => items.map(({ name }) => name));
    expect(names).toHaveLength(155);
    expect(new Set(names).size).toBe(155);
    expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
    expect(sectionsOf('app', [])).toEqual([]);
  });

  it('a container of one folder has the name of the folder', () => {
    expect(shown(sections({ 'src/services': 50 }))).toEqual(['services in src: 50']);
    expect(shown(sections({ '': 50 }))).toEqual(['top folder: 50']);
  });
});

describe('the end the names of a list share', () => {
  it('is the last word of six names in ten, from four names', () => {
    const names = (shared: number, other: number): string[] => [...Array.from({ length: shared }, (_, index) => `A${index}Repository`), ...Array.from({ length: other }, (_, index) => `B${index}Guard`)];
    expect(commonEnd(names(3, 0))).toBe('');
    expect(commonEnd(names(4, 0))).toBe('Repository');
    expect(commonEnd(names(6, 4))).toBe('Repository');
    expect(commonEnd(names(5, 5))).toBe('');
  });

  it('is never a whole name', () => {
    expect(commonEnd(['Logger', 'Logger', 'Logger', 'Logger'])).toBe('');
  });
});
