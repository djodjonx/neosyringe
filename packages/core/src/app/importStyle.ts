import type { ProgramView, SourceFileRef } from '../compiler';

/** `moduleResolution` and `jsx` as the options of a program hold them: the numbers of the public enums, the same from 5.9 to 7.1. */
const NODE_RESOLUTIONS: readonly unknown[] = [3, 99];
const JSX_PRESERVE = 1;
/** `module`: `node16` to `nodenext`, which resolve as node when `moduleResolution` is not written. */
const isNodeModule = (kind: unknown): boolean => typeof kind === 'number' && kind >= 100 && kind <= 199;

const SCRIPT_EXTENSION = /\.[cm]?[jt]sx?$/;

function resolvesAsNode(options: object): boolean {
  const resolution: unknown = Reflect.get(options, 'moduleResolution');
  return resolution === undefined ? isNodeModule(Reflect.get(options, 'module')) : NODE_RESOLUTIONS.includes(resolution);
}

/** What the relative imports of a file say: one names a script with its extension, or one names a file of the project without. */
function writtenStyle({ syntax, semantics, rootOf }: ProgramView, file: SourceFileRef): 'extension' | 'bare' | undefined {
  let style: 'bare' | undefined;
  for (const statement of syntax.childrenOf(rootOf(file), 'statements')) {
    if (!syntax.is(statement, 'ImportDeclaration') && !syntax.is(statement, 'ExportDeclaration')) continue;
    const specifier = syntax.childOf(statement, 'moduleSpecifier');
    if (specifier === undefined || !syntax.is(specifier, 'StringLiteral')) continue;
    const text = syntax.literalTextOf(specifier);
    if (text === undefined || !text.startsWith('.')) continue;
    if (SCRIPT_EXTENSION.test(text)) return 'extension';
    // `./data.json` and a stylesheet keep their extension in every project: they say nothing.
    const module = semantics.symbolAt(specifier);
    const target = module && semantics.declarationsOf(module)[0]?.node;
    if (target !== undefined && syntax.is(target, 'SourceFile') && SCRIPT_EXTENSION.test(syntax.fileNameOf(syntax.sourceFileOf(target)))) style = 'bare';
  }
  return style;
}

/**
 * The extension generated imports take in a file `tsc` compiles, `undefined` for none. An ES module of `node16` and `nodenext` needs
 * the name of the emitted file, so does an output node runs as it is: the file is asked first, it already imports the way its project
 * needs. A file with no relative import of its own follows the resolution. `jsx`: a `.tsx` is emitted as `.jsx`.
 */
export function importExtension(view: ProgramView, file: SourceFileRef, options: unknown): 'js' | 'jsx' | undefined {
  if (typeof options !== 'object' || options === null) return undefined;
  const style = writtenStyle(view, file) ?? (resolvesAsNode(options) ? 'extension' : 'bare');
  if (style === 'bare') return undefined;
  return Reflect.get(options, 'jsx') === JSX_PRESERVE ? 'jsx' : 'js';
}
