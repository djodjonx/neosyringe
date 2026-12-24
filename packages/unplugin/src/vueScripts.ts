/**
 * The TypeScript of a Vue component as one module, without the Vue compiler: the plugin depends on none.
 * The file is read as that compiler reads its top level: a `<template>` nests, every other element is raw text.
 */

/** A comment, an interpolation, or a tag with its name and its attributes. A quoted value may hold `>` or a closing tag. */
const TOKEN = /<!--[\s\S]*?(?:-->|$)|\{\{[\s\S]*?\}\}|<(\/?)([A-Za-z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/g;

const ATTRIBUTE = /([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

/** Inside a template, the elements whose content is text. */
const TEXT_ELEMENTS: ReadonlySet<string> = new Set(['script', 'style', 'textarea', 'title']);

interface ScriptBlock {
  attributes: ReadonlyMap<string, string>;
  /** Where the content starts, and where its closing tag does. */
  start: number;
  end: number;
}

function attributesOf(text: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const [, name = '', double, single, bare] of text.matchAll(ATTRIBUTE)) attributes.set(name, double ?? single ?? bare ?? '');
  return attributes;
}

/** Where the closing tag of the raw text that starts at `from` is, or -1. */
function closingTag(code: string, name: string, from: number): number {
  const closing = new RegExp(`</${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\\s/>])`, 'gi');
  closing.lastIndex = from;
  return closing.exec(code)?.index ?? -1;
}

/** The `<script>` elements at the top level of the component. */
function scriptBlocks(code: string): ScriptBlock[] {
  const blocks: ScriptBlock[] = [];
  const token = new RegExp(TOKEN);
  let templates = 0;
  for (let match = token.exec(code); match !== null; match = token.exec(code)) {
    const [whole, closing, name, rest = ''] = match;
    if (name === undefined) {
      // Braces mean an interpolation in a template only: outside, they hide no tag.
      if (templates === 0 && whole.startsWith('{{')) token.lastIndex = match.index + 2;
    } else if (closing) {
      if (name === 'template' && templates > 0) templates -= 1;
    } else if (!rest.endsWith('/')) {
      const attributes = attributesOf(rest);
      // A template in another language is text, as is every element at the top level but a template.
      if (name === 'template' && (templates > 0 || (attributes.get('lang') ?? 'html') === 'html')) {
        templates += 1;
      } else if (templates === 0 || TEXT_ELEMENTS.has(name)) {
        const end = closingTag(code, name, token.lastIndex);
        if (end === -1) break;
        if (templates === 0 && name === 'script') blocks.push({ attributes, start: token.lastIndex, end });
        token.lastIndex = end;
      }
    }
  }
  return blocks;
}

/** Spaces for every character but the line breaks: each offset and each line stays. */
function blank(text: string): string {
  return text.replace(/[^\r\n]/g, ' ');
}

/**
 * The `lang="ts"` and `lang="tsx"` scripts of a component, at their offsets, the rest of the file blank. Vue compiles both
 * blocks as one module, so a name one imports is known to the other. `undefined` when there is none.
 */
export function componentScript(code: string): { text: string; lang: 'ts' | 'tsx' } | undefined {
  const blocks = scriptBlocks(code).filter(({ attributes }) => !attributes.has('src') && /^tsx?$/.test(attributes.get('lang') ?? ''));
  if (blocks.length === 0) return undefined;
  let text = '';
  let at = 0;
  for (const { start, end } of blocks) {
    // The `;` takes the place of the `<` of the closing tag: the next block never continues the last statement of this one.
    text += `${blank(code.slice(at, start))}${code.slice(start, end)};`;
    at = end + 1;
  }
  text += blank(code.slice(at));
  return { text, lang: blocks.some(({ attributes }) => attributes.get('lang') === 'tsx') ? 'tsx' : 'ts' };
}
