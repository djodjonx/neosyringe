// scripts/ci/lib/archive-audit.mjs
// What a packed package may and may not carry, read from the extracted folder of an archive (not from the source):
// every runtime import is a declared dependency or peer, no file names a path of the machine that built it, and no
// runtime import reaches the tooling of this repository. The imports are those `ts.preProcessFile` finds in the
// JavaScript files, so a string such as '@djodjonx/neosyringe/plugin' inside a template is not an import. Three more forms
// are read from the syntax tree: `require.resolve('x')`, `import.meta.resolve('x')` and a call of what `createRequire(...)`
// returned (`const r = createRequire(import.meta.url); r('x')`, `r.resolve('x')`).
// One thing is let through, by name (AUDIT_EXCEPTIONS): a package that resolves a module from the project it runs in,
// through a `createRequire` of that project, for two named specifiers. Anything else about that package, and the same
// specifier in any other package or by a static import, is audited as for every package.
// Not audited: a specifier that is not a string literal (`import(name)`, `require(path.join(...))`), a `createRequire`
// result that is renamed again, passed to another function or reached through a property, and a local path that no
// pattern of LOCAL_PATH names.
import { builtinModules } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import { QualificationRefused } from './candidate.mjs';

/** Packages a published runtime must never import, whatever its manifest declares. */
export const TOOLING = [
  'vitest',
  'tsdown',
  'esbuild',
  'rollup',
  'vite',
  'webpack',
  '@rspack/core',
  'oxlint',
  'vitepress',
  'verdaccio',
  'husky',
];

/**
 * What the audit lets through, and only that. `via` is the way the specifier is reached: a call or `.resolve` of a name
 * that was assigned `createRequire(...)`. A static import, a `require(...)` or `import(...)` is never excepted.
 */
export const AUDIT_EXCEPTIONS = [
  {
    package: '@djodjonx/neosyringe-cli',
    via: 'createRequire',
    specifiers: ['esbuild', '@djodjonx/neosyringe-plugin'],
    reason: 'doctor --probe-build resolves the plugin and one bundler from the project it checks, never from the CLI',
  },
];

const SCRIPT = /\.(?:[cm]?js)$/;
const TEXT = /\.(?:[cm]?[jt]s|map|json|md|txt|css|html|svg|yml|yaml)$/;
const LOCAL_PATH = [
  /\/Users\/[^/\s"'`\\]+\//,
  /\/home\/[^/\s"'`\\]+\//,
  /\/var\/folders\//,
  /\/private\/var\//,
  /\b[A-Za-z]:\\{1,2}Users\\{1,2}/,
  // A folder of the machine that built it, not one that a longer path merely contains (`a/tmp/`, `https://host/opt/`).
  /(?<![\w.\-/])\/(?:tmp|root|opt)\//,
];
const BUILTINS = new Set(builtinModules);

function filesUnder(dir) {
  const found = [];
  const pending = [dir];
  while (pending.length > 0) {
    const current = pending.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(full);
      else if (entry.isFile()) found.push(full);
    }
  }
  return found.sort();
}

/** The text of a string literal node, or undefined for anything else. */
function literalOf(node) {
  return node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined;
}

function isCreateRequireCall(node) {
  if (!node || !ts.isCallExpression(node)) return false;
  const callee = node.expression;
  return (ts.isIdentifier(callee) && callee.text === 'createRequire')
    || (ts.isPropertyAccessExpression(callee) && callee.name.text === 'createRequire');
}

/**
 * The specifiers that `ts.preProcessFile` does not report: `require.resolve('x')`, `import.meta.resolve('x')` and a call
 * (or `.resolve`) of a name that was assigned `createRequire(...)` in the file. Each one carries `via`: `createRequire`
 * for the last, `require` and `import.meta` for the others.
 */
function resolvedSpecifiers(text, file) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const created = new Set();
  const found = [];
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && isCreateRequireCall(node.initializer)) created.add(node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  const walk = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const specifier = literalOf(node.arguments[0]);
      if (specifier !== undefined) {
        const viaAlias = ts.isIdentifier(callee) && callee.text !== 'require' && created.has(callee.text);
        const resolves = ts.isPropertyAccessExpression(callee) && callee.name.text === 'resolve';
        const onName = resolves && ts.isIdentifier(callee.expression) ? callee.expression.text : undefined;
        const onCreated = onName !== undefined && created.has(onName);
        const onRequire = onName === 'require';
        const onMeta = resolves && ts.isMetaProperty(callee.expression);
        if (viaAlias || onCreated) found.push({ specifier, via: 'createRequire' });
        else if (onRequire) found.push({ specifier, via: 'require' });
        else if (onMeta) found.push({ specifier, via: 'import.meta' });
      }
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  return found;
}

/** The package an import specifier names, or undefined for a relative path, a `#` import or a Node builtin. */
export function packageOf(specifier) {
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('#')) return undefined;
  if (specifier.startsWith('node:')) return undefined;
  const parts = specifier.split('/');
  const name = specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
  return BUILTINS.has(name) ? undefined : name;
}

/**
 * The audit of an extracted package folder: `undeclared` imports (not a dependency, peer or optional dependency, not
 * the package itself), `localPaths` (file and line), `tooling` imports, the imports `excepted` by name (with the reason of the
 * exception, see AUDIT_EXCEPTIONS), and what was `scanned` (text files, scripts,
 * package imports found), so a clean result can be told from an audit that looked at nothing.
 */
export function auditPackage(dir, { exceptions = AUDIT_EXCEPTIONS } = {}) {
  const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const declared = new Set([
    manifest.name,
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
  ]);
  const undeclared = [];
  const localPaths = [];
  const tooling = [];
  const excepted = [];
  const scanned = { files: 0, scripts: 0, imports: 0 };
  for (const full of filesUnder(dir)) {
    const file = path.relative(dir, full).split(path.sep).join('/');
    if (!TEXT.test(file)) continue;
    scanned.files += 1;
    const text = readFileSync(full, 'utf8');
    text.split('\n').forEach((line, index) => {
      if (LOCAL_PATH.some((pattern) => pattern.test(line))) localPaths.push({ file, line: index + 1 });
    });
    if (!SCRIPT.test(file)) continue;
    scanned.scripts += 1;
    const seen = new Set();
    const specifiers = [
      ...ts.preProcessFile(text, true, true).importedFiles.map((imported) => ({ specifier: imported.fileName, via: 'static' })),
      ...resolvedSpecifiers(text, file),
    ];
    for (const { specifier, via } of specifiers) {
      const name = packageOf(specifier);
      if (name === undefined || seen.has(`${via}\0${specifier}`)) continue;
      seen.add(`${via}\0${specifier}`);
      scanned.imports += 1;
      const exception = exceptions.find((item) => item.package === manifest.name && item.via === via && item.specifiers.includes(specifier));
      if (exception !== undefined) excepted.push({ file, specifier, reason: exception.reason });
      else if (TOOLING.includes(name)) tooling.push({ file, specifier });
      else if (!declared.has(name)) undeclared.push({ file, specifier });
    }
  }
  return { undeclared, localPaths, tooling, excepted, scanned };
}

/** Throws a QualificationRefused for the first thing in the extracted package that a clean archive may not carry. */
export function assertPackedClean(dir, options) {
  const { undeclared, localPaths, tooling } = auditPackage(dir, options);
  const [bad] = undeclared;
  if (bad) throw new QualificationRefused('UNDECLARED_IMPORT', `undeclared import: ${bad.specifier} in ${bad.file}`);
  const [local] = localPaths;
  if (local) throw new QualificationRefused('LOCAL_PATH', `local path in ${local.file}:${local.line}`);
  const [tool] = tooling;
  if (tool) throw new QualificationRefused('TOOLING_IMPORT', `tooling import: ${tool.specifier} in ${tool.file}`);
}
