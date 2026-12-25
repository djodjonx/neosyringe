// Architecture ratchet. `measure(root)` reads `<root>/architecture/map.json` and the production sources
// `<root>/packages/*/src/**/*.ts` (no `*.test.ts`, no `*.d.ts`) and returns an ArchitectureReport. `check(report,
// baseline)` says where the report is not the stored one. The decision record of the layers is named by the map.
//
// What counts as an import, for the layer rules, the typescript rule and the cycles: `import`, `import type`,
// `export ... from`, `import x = require()`, a dynamic `import('x')` and an import type `import('x').T`. A relative
// specifier resolves to a scanned file: the path itself, with `.js`/`.mjs` read as `.ts`, `<path>.ts`, or
// `<path>/index.ts`. A specifier that resolves to no scanned file is not an edge. Entries are repo-relative posix paths.
//
// `package -> package by path` is the one rule read on the path: a relative specifier that enters another folder of
// `packages/` breaks it, whether its target is scanned or not (`dist`, `.js`). `host -> core internals` wins over it.
//
// A run-time load feeds the typescript rule only: a literal `typescript` or `typescript/<sub>` given to `require`, to
// `createRequire(..)` or to a variable initialised with `createRequire(..)` (name matched per file), `createRequire`
// also under an import alias or as a member of a namespace or default import of `module`/`node:module`. A compiler
// read is a `TSContext.ts` property access or a destructuring that takes `ts`.
// Not seen: any other form of load or read, a computed specifier, reflective reads.
//
// `typescriptImports` lists a file that imports or loads `typescript` itself. In the `analyzer` layer it also lists a
// file that names a compiler type through another module: a re-export (plain, renamed, chained, `export *`,
// `import type`, a namespace, `import('./x').T`) or an exported alias that is a compiler type or a union with one as a
// member. A module is followed by a relative specifier only. Outside `analyzer` the direct rule stays.
// Not seen: an object, function, array or interface type that only holds a compiler type, an intersection or a generic
// alias of one, a bare `export *` (it names nothing), a module reached by a package name or a dynamic `import()`.
//
// `casts.analyzer` counts the type assertions of the files of the `analyzer` layer: `x as T` and `<T>x` whose `T` is not
// `const`, nested ones each. `satisfies` and `!` are not assertions.
//
// `casts.analyzerHelpers` counts the calls, in the `analyzer` layer, of a helper whose type argument names a compiler
// type. A helper is found by its shape, whatever its name: a top-level function that asserts to its own type parameter
// (`x as T`, `T | undefined`, `readonly T[]`). It is followed through imports, their aliases and re-exports.
// Not seen: a type argument left to inference, a type argument that is itself a type parameter or a type declared
// inside a function, a declared type that only holds a compiler type (written inline, the compiler type is named and
// counts), a method, and a helper passed around as a value.
//
// `testImports` counts, per test folder, the files that import another package's source by path. A test folder is
// `packages/<name>/tests` or `tests/<name>`; its `.ts .tsx .mts .cts .js .mjs .cjs` files are read, helpers included,
// declaration files and the folders `node_modules`, `dist` and `fixtures` out. A file counts once, when one import (the
// forms above) has a relative specifier that leads into `packages/<other>/src`, read on the path; for `tests/<name>`
// every package is another one. Not counted: `vi.mock` or `vi.doMock` of a public name (the `paths` of the root
// tsconfig and the entries of the map) whose factory returns, directly, the import of the source file of that name.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import { compilerTypes, isTypescriptSpecifier } from './architecture-compiler-types.mjs';

const TS_CONTEXT = 'packages/core/src/TSContext.ts';
const AMBIENT_MEMBERS = new Set(['projectRoot', 'knownProjectRoot', 'runWithProjectRoot']);
const MAX_LINES = 100;
const MAX_PARAMETERS = 5;
const MAX_FILE_LINES = 900;
const BASELINE = 'architecture/baseline.json';

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const underPath = (file, prefix) => file === prefix || file.startsWith(`${prefix}/`);

function readMap(root) {
  return JSON.parse(readFileSync(path.join(root, 'architecture/map.json'), 'utf8'));
}

/** `packages/<name>/src/**\/*.ts` without tests and declaration files, sorted. */
function scanSources(root) {
  const found = [];
  const walk = (directory) => {
    for (const entry of readdirSync(path.join(root, directory), { withFileTypes: true })) {
      const relative = path.posix.join(directory, entry.name);
      if (entry.isDirectory()) walk(relative);
      else if (entry.isFile() && relative.endsWith('.ts') && !relative.endsWith('.d.ts') && !relative.endsWith('.test.ts')) {
        found.push(relative);
      }
    }
  };
  const packages = path.join(root, 'packages');
  if (!existsSync(packages)) return found;
  for (const pack of readdirSync(packages, { withFileTypes: true })) {
    const source = path.posix.join('packages', pack.name, 'src');
    if (pack.isDirectory() && existsSync(path.join(root, source))) walk(source);
  }
  return found.sort(compare);
}

/** Every module specifier of a file, whatever the form. `skip(node)` leaves out a dynamic `import()`. */
function moduleSpecifiers(sourceFile, skip = () => false) {
  const specifiers = [];
  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isImportEqualsDeclaration(node)
      && ts.isExternalModuleReference(node.moduleReference)
      && ts.isStringLiteral(node.moduleReference.expression)
    ) {
      specifiers.push(node.moduleReference.expression.text);
    } else if (
      ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments.length > 0
      && ts.isStringLiteralLike(node.arguments[0])
    ) {
      if (!skip(node)) specifiers.push(node.arguments[0].text);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      specifiers.push(node.argument.literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return specifiers;
}

const MODULE_SPECIFIERS = new Set(['module', 'node:module']);

/** The local names of `createRequire` in a file, and the namespace and default imports of `module` that hold it. */
function createRequireNames(sourceFile) {
  const functions = new Set(['createRequire']);
  const modules = new Set();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !MODULE_SPECIFIERS.has(statement.moduleSpecifier.text)) continue;
    const { name, namedBindings } = statement.importClause ?? {};
    if (name) modules.add(name.text);
    if (namedBindings && ts.isNamespaceImport(namedBindings)) modules.add(namedBindings.name.text);
    for (const element of namedBindings && ts.isNamedImports(namedBindings) ? namedBindings.elements : []) {
      if ((element.propertyName ?? element.name).text === 'createRequire') functions.add(element.name.text);
    }
  }
  return { functions, modules };
}

/** A file loads `typescript` or `typescript/<sub>` at run time, with a literal specifier. */
function loadsTypescript(sourceFile) {
  const { functions, modules } = createRequireNames(sourceFile);
  const isCreateRequireCall = (node) => {
    if (!node || !ts.isCallExpression(node)) return false;
    const callee = node.expression;
    if (ts.isIdentifier(callee)) return functions.has(callee.text);
    return ts.isPropertyAccessExpression(callee) && callee.name.text === 'createRequire'
      && ts.isIdentifier(callee.expression) && modules.has(callee.expression.text);
  };
  const loaders = new Set(['require']);
  const calls = [];
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && isCreateRequireCall(node.initializer)) loaders.add(node.name.text);
    if (ts.isCallExpression(node) && node.arguments.length > 0 && ts.isStringLiteralLike(node.arguments[0])
      && isTypescriptSpecifier(node.arguments[0].text)) {
      calls.push(node.expression);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return calls.some((callee) => (ts.isIdentifier(callee) ? loaders.has(callee.text) : isCreateRequireCall(callee)));
}

const relativePath = (from, specifier) => path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier));

function resolveRelative(from, specifier, fileSet) {
  const base = relativePath(from, specifier);
  const candidates = [base, base.replace(/\.m?js$/, '.ts'), `${base}.ts`, `${base}/index.ts`];
  return candidates.find((candidate) => fileSet.has(candidate)) ?? null;
}

const parseSource = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

/** The file imports or loads `typescript` itself. */
const importsTypescriptItself = (sourceFile) => loadsTypescript(sourceFile) || moduleSpecifiers(sourceFile).some(isTypescriptSpecifier);

const mayImportTypescript = (map, file) => map.typescript.allowed.some((place) => underPath(file, place));

/** The files, outside the places the map allows, that import or load `typescript` themselves, sorted. */
export function directTypescriptImports(root) {
  const map = readMap(root);
  return scanSources(root).filter((file) => !mayImportTypescript(map, file)
    && importsTypescriptItself(parseSource(file, readFileSync(path.join(root, file), 'utf8'))));
}

function packageOf(file) {
  return file.split('/')[1];
}

function layerOf(map, file) {
  let best = null;
  let bestLength = -1;
  for (const layer of map.layers) {
    for (const prefix of layer.paths) {
      if (underPath(file, prefix) && prefix.length > bestLength) {
        best = layer;
        bestLength = prefix.length;
      }
    }
  }
  return best;
}

/** Strongly connected groups of size > 1 (Tarjan), each sorted, the list sorted. */
function cyclesOf(nodes, edges) {
  const index = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const groups = [];
  let counter = 0;
  const connect = (node) => {
    index.set(node, counter);
    low.set(node, counter);
    counter += 1;
    stack.push(node);
    onStack.add(node);
    for (const next of edges.get(node) ?? []) {
      if (!index.has(next)) {
        connect(next);
        low.set(node, Math.min(low.get(node), low.get(next)));
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node), index.get(next)));
      }
    }
    if (low.get(node) === index.get(node)) {
      const group = [];
      let member;
      do {
        member = stack.pop();
        onStack.delete(member);
        group.push(member);
      } while (member !== node);
      if (group.length > 1) groups.push(group.sort(compare));
    }
  };
  for (const node of nodes) if (!index.has(node)) connect(node);
  return groups.sort((a, b) => compare(a.join('\n'), b.join('\n')));
}

function functionName(node, sourceFile, line) {
  if (ts.isConstructorDeclaration(node)) return 'constructor';
  if (node.name) {
    const text = node.name.getText(sourceFile);
    if (ts.isGetAccessorDeclaration(node)) return `get ${text}`;
    if (ts.isSetAccessorDeclaration(node)) return `set ${text}`;
    return text;
  }
  let parent = node.parent;
  while (
    ts.isParenthesizedExpression(parent)
    || ts.isAsExpression(parent)
    || ts.isSatisfiesExpression(parent)
    || ts.isNonNullExpression(parent)
  ) {
    parent = parent.parent;
  }
  if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text;
  if (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) return parent.name.getText(sourceFile);
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    if (ts.isIdentifier(parent.left)) return parent.left.text;
    if (ts.isPropertyAccessExpression(parent.left)) return parent.left.name.text;
  }
  return `<anonymous>:${line}`;
}

const isFunctionWithBody = (node) =>
  (ts.isFunctionDeclaration(node)
    || ts.isFunctionExpression(node)
    || ts.isArrowFunction(node)
    || ts.isMethodDeclaration(node)
    || ts.isConstructorDeclaration(node)
    || ts.isGetAccessorDeclaration(node)
    || ts.isSetAccessorDeclaration(node))
  && node.body !== undefined;

/** Functions of a file longer than MAX_LINES (start of the node, trivia and JSDoc excluded) or wider than MAX_PARAMETERS. */
function functionSizes(file, sourceFile) {
  const long = [];
  const wide = [];
  const visit = (node) => {
    if (isFunctionWithBody(node)) {
      const startLine = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line;
      const endLine = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line;
      const lines = endLine - startLine + 1;
      const parameters = node.parameters.filter((parameter) => !(ts.isIdentifier(parameter.name) && parameter.name.text === 'this')).length;
      if (lines > MAX_LINES || parameters > MAX_PARAMETERS) {
        const name = functionName(node, sourceFile, startLine + 1);
        if (lines > MAX_LINES) long.push({ file, name, lines });
        if (parameters > MAX_PARAMETERS) wide.push({ file, name, parameters });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return { long, wide };
}

/** The lines of a text as `wc -l` counts them, plus a last line with no newline. */
function lineCount(text) {
  return text.split('\n').length - (text === '' || text.endsWith('\n') ? 1 : 0);
}

/** `x as T` and `<T>x` of a file whose `T` is not `const`. */
function assertionsOf(sourceFile) {
  let count = 0;
  const isConst = (type) => ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && type.typeName.text === 'const';
  const visit = (node) => {
    if ((ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) && !isConst(node.type)) count += 1;
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return count;
}

/** Local names that stand for the `TSContext` class in a file, from any import that resolves to `TSContext.ts`. */
function contextNames(file, sourceFile, map, fileSet) {
  const names = new Set();
  const core = map.hosts.corePackage;
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const specifier = statement.moduleSpecifier.text;
    const target = specifier.startsWith('.')
      ? resolveRelative(file, specifier, fileSet)
      : specifier.startsWith(`${core}/`)
        ? map.hosts.corePublic[specifier.slice(core.length + 1)]
        : null;
    const bindings = statement.importClause?.namedBindings;
    if (target !== TS_CONTEXT || !bindings || !ts.isNamedImports(bindings) || statement.importClause.isTypeOnly) continue;
    for (const element of bindings.elements) {
      if ((element.propertyName ?? element.name).text === 'TSContext' && !element.isTypeOnly) names.add(element.name.text);
    }
  }
  return names;
}

/** A destructuring, declaration or assignment, takes the property `ts` out of one of `names`. */
function destructuresTs(node, names) {
  const takesTs = (name) => name !== undefined && name.text === 'ts';
  const isContext = (value) => value !== undefined && ts.isIdentifier(value) && names.has(value.text);
  if (ts.isObjectBindingPattern(node)) {
    return isContext(node.parent.initializer)
      && node.elements.some((element) => !element.dotDotDotToken && takesTs(element.propertyName ?? element.name));
  }
  return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    && ts.isObjectLiteralExpression(node.left) && isContext(node.right)
    && node.left.properties.some((property) => takesTs(property.name));
}

/** `TSContext.ts` reads and ambient project root reads of a file. */
function contextReads(names, sourceFile) {
  let global = 0;
  let ambient = 0;
  if (names.size === 0) return { global, ambient };
  const visit = (node) => {
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && names.has(node.expression.text)) {
      if (node.name.text === 'ts') global += 1;
      if (AMBIENT_MEMBERS.has(node.name.text)) ambient += 1;
    }
    if (destructuresTs(node, names)) global += 1;
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return { global, ambient };
}

/** A folder under `packages/core/src`, else the package name (a file directly in `core/src` is `core`). */
function areaOf(file) {
  const parts = file.split('/');
  return parts[1] === 'core' && parts.length > 4 ? parts[3] : parts[1];
}

const isCompilerDeclaration = (declaration) => /[\\/]typescript[\\/]lib[\\/]typescript\.d\.ts$/.test(declaration.getSourceFile().fileName);

/** The type of `typescript.d.ts` that declares a member: interface, class, enum, alias or namespace. */
function ownerOf(declaration) {
  for (let node = declaration.parent; node; node = node.parent) {
    if (
      (ts.isInterfaceDeclaration(node)
        || ts.isClassDeclaration(node)
        || ts.isEnumDeclaration(node)
        || ts.isTypeAliasDeclaration(node)
        || ts.isModuleDeclaration(node))
      && node.name
    ) {
      return node.name.text;
    }
  }
  return null;
}

function compilerOptions(root, map) {
  const options = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
  };
  // Workspace packages resolve to their sources, so a built `dist` changes nothing: the paths of the root tsconfig, and
  // the public sub-paths of core from the map.
  const tsconfig = path.join(root, 'tsconfig.json');
  const paths = existsSync(tsconfig) ? ts.readConfigFile(tsconfig, ts.sys.readFile).config?.compilerOptions?.paths : undefined;
  options.paths = { ...paths };
  for (const [sub, file] of Object.entries(map.hosts.corePublic)) {
    options.paths[`${map.hosts.corePackage}/${sub}`] = [`./${file}`];
  }
  options.pathsBasePath = root;
  return options;
}

/** area -> owner -> member -> reads: every property access whose member is declared in `typescript.d.ts`. */
function compilerSurface(root, files, map) {
  const program = ts.createProgram({ rootNames: files.map((file) => path.join(root, file)), options: compilerOptions(root, map) });
  const checker = program.getTypeChecker();
  const counts = new Map();
  for (const file of files) {
    const sourceFile = program.getSourceFile(path.join(root, file));
    if (!sourceFile) continue;
    const area = areaOf(file);
    const visit = (node) => {
      if (ts.isPropertyAccessExpression(node)) {
        const declaration = checker.getSymbolAtLocation(node.name)?.declarations?.[0];
        if (declaration && isCompilerDeclaration(declaration)) {
          const owner = ownerOf(declaration);
          if (owner) {
            const key = `${area}\n${owner}\n${node.name.text}`;
            counts.set(key, (counts.get(key) ?? 0) + 1);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  const surface = {};
  for (const key of [...counts.keys()].sort(compare)) {
    const [area, owner, member] = key.split('\n');
    ((surface[area] ??= {})[owner] ??= {})[member] = counts.get(key);
  }
  return surface;
}

const TEST_SOURCE = /\.(?:[cm]?[jt]s|tsx)$/;
const DECLARATION = /\.d\.[cm]?ts$/;
const SKIPPED_TEST_FOLDERS = new Set(['node_modules', 'dist', 'fixtures']);

const foldersIn = (root, directory) =>
  existsSync(path.join(root, directory))
    ? readdirSync(path.join(root, directory), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
    : [];

/** The test sources under a folder, repo-relative. */
function testSources(root, directory) {
  return readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.posix.join(directory, entry.name);
    if (entry.isDirectory()) return SKIPPED_TEST_FOLDERS.has(entry.name) ? [] : testSources(root, relative);
    return entry.isFile() && TEST_SOURCE.test(entry.name) && !DECLARATION.test(entry.name) ? [relative] : [];
  });
}

/** `packages/<name>/tests` and `tests/<name>`, sorted. */
function testFolders(root) {
  const ofPackages = foldersIn(root, 'packages').map((name) => `packages/${name}/tests`);
  const ofRoot = foldersIn(root, 'tests').filter((name) => !SKIPPED_TEST_FOLDERS.has(name)).map((name) => `tests/${name}`);
  return [...ofPackages, ...ofRoot].filter((folder) => existsSync(path.join(root, folder))).sort(compare);
}

/** `node` is the `import()` that the factory of `vi.mock('<name>', ..)` or `vi.doMock` returns directly: `<name>`. */
function redirectedName(node) {
  const factory = node.parent;
  if (!ts.isArrowFunction(factory) || factory.body !== node) return null;
  const call = factory.parent;
  if (!ts.isCallExpression(call) || call.arguments[1] !== factory || !ts.isStringLiteralLike(call.arguments[0])) return null;
  const callee = call.expression;
  const isMock = ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === 'vi'
    && (callee.name.text === 'mock' || callee.name.text === 'doMock');
  return isMock ? call.arguments[0].text : null;
}

/** An import of a test file that leads into the source of another package. `publicFile(name)` is its source file. */
function entersAnotherSource(file, text, fileSet, publicFile) {
  const sourceFile = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const isAllowedRedirect = (node) => {
    const name = redirectedName(node);
    if (name === null) return false;
    const target = resolveRelative(file, node.arguments[0].text, fileSet);
    return target !== null && target === publicFile(name);
  };
  const own = file.startsWith('packages/') ? packageOf(file) : null;
  return moduleSpecifiers(sourceFile, isAllowedRedirect).some((specifier) => {
    if (!specifier.startsWith('.')) return false;
    const [top, pack, folder] = relativePath(file, specifier).split('/');
    return top === 'packages' && folder === 'src' && pack !== own;
  });
}

/** `{folder, files}` of each test folder with a file that imports another package's source by path. */
function testImportsOf(root, map, fileSet) {
  const { paths } = compilerOptions(root, map);
  const publicFile = (name) => (Object.hasOwn(paths, name) ? resolveRelative('tsconfig.json', paths[name][0], fileSet) : null);
  return testFolders(root).flatMap((folder) => {
    const files = testSources(root, folder)
      .filter((file) => entersAnotherSource(file, readFileSync(path.join(root, file), 'utf8'), fileSet, publicFile)).length;
    return files > 0 ? [{ folder, files }] : [];
  });
}

export function measure(root) {
  const map = readMap(root);
  const files = scanSources(root);
  const fileSet = new Set(files);
  const core = map.hosts.corePackage;
  const publicFiles = new Set(Object.values(map.hosts.corePublic));
  const layerViolations = [];
  const typescriptImports = [];
  const unlayeredFiles = [];
  const longFiles = [];
  const longFunctions = [];
  const wideFunctions = [];
  const edgesByPackage = new Map();
  let globalCompilerReads = 0;
  let ambientRootReads = 0;
  const casts = { analyzer: 0, analyzerHelpers: 0 };
  const parsed = new Map();
  const sourceOf = (file) => {
    if (!parsed.has(file)) parsed.set(file, parseSource(file, readFileSync(path.join(root, file), 'utf8')));
    return parsed.get(file);
  };
  const types = compilerTypes(sourceOf, (from, specifier) => (specifier.startsWith('.') ? resolveRelative(from, specifier, fileSet) : null));

  for (const file of files) {
    const text = readFileSync(path.join(root, file), 'utf8');
    const lines = lineCount(text);
    if (lines > MAX_FILE_LINES) longFiles.push({ file, lines });
    const sourceFile = sourceOf(file);
    const pack = packageOf(file);
    const isCore = pack === 'core';
    const isHost = map.hosts.packages.includes(pack);
    const layer = isCore ? layerOf(map, file) : null;
    if (isCore && !layer) unlayeredFiles.push(file);

    // Targets of the path rule: two spellings of one module are one entry.
    const byPath = new Set();
    // One edge per imported module, however many statements import it.
    for (const specifier of new Set(moduleSpecifiers(sourceFile))) {
      if (specifier.startsWith('.')) {
        const target = resolveRelative(file, specifier, fileSet);
        const reached = target ?? relativePath(file, specifier);
        const coreInternals = isHost && target !== null && packageOf(target) === 'core' && !publicFiles.has(target);
        const [top, folder] = reached.split('/');
        if (top === 'packages' && folder !== undefined && folder !== pack && !coreInternals) byPath.add(reached);
        if (!target) continue;
        if (packageOf(target) === pack) {
          if (!edgesByPackage.has(pack)) edgesByPackage.set(pack, new Map());
          const edges = edgesByPackage.get(pack);
          if (target !== file) edges.set(file, [...(edges.get(file) ?? []), target]);
        }
        if (isCore && packageOf(target) === 'core') {
          const targetLayer = layerOf(map, target);
          // An edge from or to a file that is in no layer is a violation too: no rule says it is allowed.
          if (!layer || !targetLayer || (targetLayer !== layer && !layer.imports.includes(targetLayer.name))) {
            layerViolations.push({ from: file, to: target, rule: `${layer?.name ?? 'unlayered'} -> ${targetLayer?.name ?? 'unlayered'}` });
          }
        } else if (coreInternals) {
          layerViolations.push({ from: file, to: target, rule: 'host -> core internals' });
        }
      } else if (isHost && (specifier === core || specifier.startsWith(`${core}/`))) {
        const sub = specifier.slice(core.length + 1);
        if (!Object.hasOwn(map.hosts.corePublic, sub)) layerViolations.push({ from: file, to: specifier, rule: 'host -> core internals' });
      }
    }
    for (const to of byPath) layerViolations.push({ from: file, to, rule: 'package -> package by path' });
    const namesCompiler = importsTypescriptItself(sourceFile)
      || (layer?.name === 'analyzer' && types.namesCompilerThroughModules(file));
    if (namesCompiler && !mayImportTypescript(map, file)) typescriptImports.push(file);

    const reads = contextReads(contextNames(file, sourceFile, map, fileSet), sourceFile);
    globalCompilerReads += reads.global;
    ambientRootReads += reads.ambient;
    if (layer?.name === 'analyzer') {
      casts.analyzer += assertionsOf(sourceFile);
      casts.analyzerHelpers += types.compilerHelperCalls(file);
    }

    const sizes = functionSizes(file, sourceFile);
    longFunctions.push(...sizes.long);
    wideFunctions.push(...sizes.wide);
  }

  const importCycles = [];
  for (const [pack, edges] of edgesByPackage) {
    importCycles.push(...cyclesOf(files.filter((file) => packageOf(file) === pack), edges));
  }

  return {
    layerViolations: layerViolations.sort((a, b) => compare(`${a.from}\n${a.to}\n${a.rule}`, `${b.from}\n${b.to}\n${b.rule}`)),
    typescriptImports: typescriptImports.sort(compare),
    unlayeredFiles: unlayeredFiles.sort(compare),
    globalCompilerReads,
    ambientRootReads,
    casts,
    longFiles,
    longFunctions: longFunctions.sort((a, b) => compare(`${a.file}\n${a.name}\n${String(a.lines).padStart(8)}`, `${b.file}\n${b.name}\n${String(b.lines).padStart(8)}`)),
    wideFunctions: wideFunctions.sort((a, b) => compare(`${a.file}\n${a.name}\n${String(a.parameters).padStart(8)}`, `${b.file}\n${b.name}\n${String(b.parameters).padStart(8)}`)),
    importCycles: importCycles.sort((a, b) => compare(a.join('\n'), b.join('\n'))),
    testImports: testImportsOf(root, map, fileSet),
    compilerSurface: compilerSurface(root, files, map),
  };
}

// Identity of a stored entry: all its fields, so a function whose size changed is one stale and one new entry.
const LISTS = {
  layerViolations: {
    key: (entry) => `${entry.from}\n${entry.to}\n${entry.rule}`,
    text: (entry) => `${entry.from} -> ${entry.to} (${entry.rule})`,
  },
  typescriptImports: { key: (entry) => entry, text: (entry) => entry },
  unlayeredFiles: { key: (entry) => entry, text: (entry) => `${entry} (in no layer)` },
  longFiles: {
    key: (entry) => `${entry.file}\n${entry.lines}`,
    text: (entry) => `${entry.file} (${entry.lines} lines)`,
  },
  longFunctions: {
    key: (entry) => `${entry.file}\n${entry.name}\n${entry.lines}`,
    text: (entry) => `${entry.file} ${entry.name} (${entry.lines} lines)`,
  },
  wideFunctions: {
    key: (entry) => `${entry.file}\n${entry.name}\n${entry.parameters}`,
    text: (entry) => `${entry.file} ${entry.name} (${entry.parameters} parameters)`,
  },
  importCycles: { key: (entry) => entry.join('\n'), text: (entry) => entry.join(' <-> ') },
};
/** name of a counter -> its value in a report. */
const COUNTERS = {
  globalCompilerReads: (report) => report.globalCompilerReads,
  ambientRootReads: (report) => report.ambientRootReads,
  'casts.analyzer': (report) => report.casts?.analyzer,
  'casts.analyzerHelpers': (report) => report.casts?.analyzerHelpers,
};

function tally(entries, key) {
  const counts = new Map();
  for (const entry of entries) counts.set(key(entry), { entry, count: (counts.get(key(entry))?.count ?? 0) + 1 });
  return counts;
}

/**
 * Messages where `report` is not `baseline`: one per new entry, one per stale entry (a duplicate counts once per copy),
 * one per counter that differs, the count of a test folder included. `compilerSurface` is stored for review and not
 * compared here.
 */
export function check(report, baseline) {
  const messages = [];
  for (const [field, { key, text }] of Object.entries(LISTS)) {
    const measured = tally(report[field], key);
    const stored = tally(baseline[field], key);
    for (const [id, { entry, count }] of measured) {
      for (let copy = (stored.get(id)?.count ?? 0); copy < count; copy += 1) messages.push(`new ${field}: ${text(entry)}`);
    }
    for (const [id, { entry, count }] of stored) {
      for (let copy = (measured.get(id)?.count ?? 0); copy < count; copy += 1) {
        messages.push(`stale ${field}: ${text(entry)}, remove it from ${BASELINE}`);
      }
    }
  }
  for (const [counter, read] of Object.entries(COUNTERS)) {
    if (read(report) !== read(baseline)) {
      messages.push(`${counter}: stored ${read(baseline)}, measured ${read(report)}`);
    }
  }
  return [...messages, ...testImportDifferences(report.testImports, baseline.testImports)];
}

/** One message per test folder whose count differs. A folder that one side does not list counts zero there. */
function testImportDifferences(measured = [], stored = []) {
  const counts = (entries) => new Map(entries.map(({ folder, files }) => [folder, files]));
  const now = counts(measured);
  const before = counts(stored);
  return [...new Set([...before.keys(), ...now.keys()])]
    .sort(compare)
    .filter((folder) => (before.get(folder) ?? 0) !== (now.get(folder) ?? 0))
    .map((folder) => `testImports ${folder}: stored ${before.get(folder) ?? 0}, measured ${now.get(folder) ?? 0}`);
}

/** The body rows of the table of `text` whose header cells are `header`, each row as its cells. */
function tableRows(text, header) {
  const lines = text.split('\n');
  const cells = (line) => line.split('|').slice(1, -1).map((cell) => cell.trim());
  const start = lines.findIndex((line) => cells(line).join('|') === header.join('|'));
  const rows = [];
  for (let at = start + 2; start !== -1 && lines[at]?.startsWith('|'); at += 1) rows.push(cells(lines[at]));
  return rows;
}

const codeSpans = (cell = '') => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
const listOf = (values) => [...values].sort(compare).join(', ') || 'none';

/**
 * One message per difference between the rows of a table of the record and the map. A row is a name, then one cell per
 * field; `expected` is name -> the values of those cells. A second row for a name is a difference too.
 */
function tableDifferences(kind, fields, rows, expected) {
  const messages = [];
  const seen = new Set();
  for (const [first, ...cells] of rows) {
    const name = codeSpans(first)[0] ?? first;
    if (!Object.hasOwn(expected, name)) {
      messages.push(`the map has no ${kind} ${name}`);
    } else if (seen.has(name)) {
      messages.push(`the ${kind} ${name} has a second row`);
    } else {
      seen.add(name);
      for (const [column, field] of fields.entries()) {
        const listed = listOf(codeSpans(cells[column]));
        const wanted = listOf(expected[name][column]);
        if (listed !== wanted) messages.push(`${kind} ${name}: ${field} ${listed}, the map says ${wanted}`);
      }
    }
  }
  const missing = Object.keys(expected).filter((name) => !seen.has(name));
  return [...messages, ...missing.map((name) => `the ${kind} ${name} of the map has no row`)];
}

/**
 * The decision record named by the map exists, its `| Entry | File |` table is `hosts.corePublic` and the rows of its
 * layer table are the layers of the map. The order of the paths and of the imports of a row does not count.
 */
export function checkRecord(root) {
  const map = readMap(root);
  const record = path.join(root, map.record);
  if (!existsSync(record)) return [`decision record missing: ${map.record}`];
  const text = readFileSync(record, 'utf8');
  const entries = Object.fromEntries(Object.entries(map.hosts.corePublic).map(([entry, file]) => [entry, [[file]]]));
  const layers = Object.fromEntries(map.layers.map((layer) => [layer.name, [layer.paths, layer.imports]]));
  return [
    ...tableDifferences('entry', ['file'], tableRows(text, ['Entry', 'File']), entries),
    ...tableDifferences('layer', ['paths', 'imports'], tableRows(text, ['Layer', 'Folder', 'May import']), layers),
  ].map((difference) => `decision record ${map.record}: ${difference}`);
}

/** One row per read member: `area owner member reads`, separated by one space, one row per line. */
export function formatSurface(surface) {
  const rows = [];
  for (const [area, owners] of Object.entries(surface)) {
    for (const [owner, members] of Object.entries(owners)) {
      for (const [member, reads] of Object.entries(members)) rows.push(`${area} ${owner} ${member} ${reads}\n`);
    }
  }
  return rows.join('');
}
