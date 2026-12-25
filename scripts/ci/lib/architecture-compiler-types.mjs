// What a source names of the compiler through other modules. Read on the syntax, with no type checker: the top level of
// each file says what a name stands for, and relative specifiers lead from a file to the next one.
import * as ts from 'typescript';

export const isTypescriptSpecifier = (specifier) => specifier === 'typescript' || specifier.startsWith('typescript/');

/** A name stands for this, `{module}` (a namespace), `{helper}` (the indexes of its asserted type parameters) or null. */
const COMPILER = Object.freeze({ compiler: true });
/** A module exports the name, and it stands for nothing above: no `export *` is asked further. */
const OTHER = Object.freeze({});
/** Only an `export * from 'typescript'` answers for the name: a guess, that a declaration of another star beats. */
const GUESS = Object.freeze({});

const isExported = (node) => ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false;
const isDefault = (node) => ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword) ?? false;

/** The names of type parameters that a type is, alone, in a union, or as the element of an array. */
function assertedNames(type) {
  if (ts.isParenthesizedTypeNode(type) || ts.isTypeOperatorNode(type)) return assertedNames(type.type);
  if (ts.isArrayTypeNode(type)) return assertedNames(type.elementType);
  if (ts.isUnionTypeNode(type)) return type.types.flatMap(assertedNames);
  if (!ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) return [];
  const name = type.typeName.text;
  return name === 'Array' || name === 'ReadonlyArray' ? (type.typeArguments ?? []).flatMap(assertedNames) : [name];
}

/** `{helper}` for a function that asserts to one of its own type parameters, else null. */
function helperOf(node) {
  const parameters = (node.typeParameters ?? []).map((parameter) => parameter.name.text);
  if (parameters.length === 0 || !node.body) return null;
  const asserted = new Set();
  const visit = (child) => {
    if (ts.isAsExpression(child) || ts.isTypeAssertionExpression(child)) {
      for (const name of assertedNames(child.type)) if (parameters.includes(name)) asserted.add(parameters.indexOf(name));
    }
    ts.forEachChild(child, visit);
  };
  visit(node.body);
  return asserted.size > 0 ? { helper: asserted } : null;
}

/** True when `test` holds for `node` or for a node under it. */
function some(node, test) {
  return test(node) || (ts.forEachChild(node, (child) => (some(child, test) ? true : undefined)) ?? false);
}

/**
 * `sourceOf(file)` is the parsed file, `resolve(file, specifier)` the scanned file a specifier leads to, or null.
 * Returns the two questions of the ratchet on a file.
 */
export function compilerTypes(sourceOf, resolve) {
  const tables = new Map();
  const visiting = new Set();

  const moduleOf = (file, specifier) => {
    if (isTypescriptSpecifier(specifier)) return COMPILER;
    const target = resolve(file, specifier);
    return target ? { module: target } : null;
  };

  /** A cycle of names stands for nothing. */
  const once = (key, read) => {
    if (visiting.has(key)) return null;
    visiting.add(key);
    const found = read();
    visiting.delete(key);
    return found;
  };

  const local = (file, name) => once(`local\n${file}\n${name}`, () => tableOf(file).locals.get(name)?.() ?? null);

  /** What a module exports under `name`: null when it does not. */
  const exportOf = (file, name) => once(`export\n${file}\n${name}`, () => {
    const { exports, stars } = tableOf(file);
    if (exports.has(name)) return exports.get(name)() ?? OTHER;
    if (name === 'default') return null;
    let guess = null;
    for (const star of stars) {
      const found = star?.module ? exportOf(star.module, name) : star === COMPILER ? GUESS : null;
      if (found && found !== GUESS) return found;
      guess ??= found;
    }
    return guess;
  });

  const member = (symbol, name) => {
    if (symbol === COMPILER) return COMPILER;
    const found = symbol?.module ? exportOf(symbol.module, name) : null;
    return found === GUESS ? COMPILER : found;
  };

  /** `a`, `a.b` in a type (a qualified name) or in a value (a property access). */
  const entity = (file, node) => {
    if (ts.isIdentifier(node)) return local(file, node.text);
    if (ts.isQualifiedName(node)) return member(entity(file, node.left), node.right.text);
    return ts.isPropertyAccessExpression(node) ? member(entity(file, node.expression), node.name.text) : null;
  };

  const importType = (file, node) => {
    if (!ts.isLiteralTypeNode(node.argument) || !ts.isStringLiteral(node.argument.literal)) return null;
    let symbol = moduleOf(file, node.argument.literal.text);
    const names = [];
    for (let at = node.qualifier; at; at = ts.isQualifiedName(at) ? at.left : undefined) {
      names.unshift(ts.isQualifiedName(at) ? at.right.text : at.text);
    }
    for (const name of names) symbol = member(symbol, name);
    return symbol;
  };

  /** What one type node names, without the nodes under it. */
  const named = (file, node) => {
    if (ts.isTypeReferenceNode(node)) return entity(file, node.typeName);
    if (ts.isTypeQueryNode(node)) return entity(file, node.exprName);
    return ts.isImportTypeNode(node) ? importType(file, node) : null;
  };

  /** A compiler type, or a union with one as a member. An object, a function or an array that holds one is not. */
  const isCompilerType = (file, node) => {
    if (ts.isParenthesizedTypeNode(node)) return isCompilerType(file, node.type);
    if (ts.isUnionTypeNode(node)) return node.types.some((type) => isCompilerType(file, type));
    return named(file, node) === COMPILER;
  };

  function tableOf(file) {
    const known = tables.get(file);
    if (known) return known;
    const table = { locals: new Map(), exports: new Map(), stars: [] };
    tables.set(file, table);
    for (const statement of sourceOf(file).statements) declare(file, statement, table);
    return table;
  }

  /** One name may have several declarations, a type and a value: the first that stands for something answers. */
  function add(names, name, read) {
    const earlier = names.get(name);
    names.set(name, earlier ? () => earlier() ?? read() : read);
  }

  /** A local name of a declaration, exported or not. */
  function define(table, statement, name, read) {
    add(table.locals, name, read);
    if (isExported(statement)) add(table.exports, isDefault(statement) ? 'default' : name, read);
  }

  function declareImport(file, statement, table) {
    const target = moduleOf(file, statement.moduleSpecifier.text);
    const { name, namedBindings } = statement.importClause ?? {};
    if (name) table.locals.set(name.text, () => member(target, 'default'));
    if (!namedBindings) return;
    if (ts.isNamespaceImport(namedBindings)) {
      table.locals.set(namedBindings.name.text, () => target);
      return;
    }
    for (const element of namedBindings.elements) {
      table.locals.set(element.name.text, () => member(target, (element.propertyName ?? element.name).text));
    }
  }

  function declareExport(file, statement, table) {
    const target = statement.moduleSpecifier ? moduleOf(file, statement.moduleSpecifier.text) : undefined;
    const clause = statement.exportClause;
    if (!clause) {
      table.stars.push(target);
    } else if (ts.isNamespaceExport(clause)) {
      table.exports.set(clause.name.text, () => target);
    } else {
      for (const element of clause.elements) {
        const taken = (element.propertyName ?? element.name).text;
        table.exports.set(element.name.text, () => (target === undefined ? local(file, taken) : member(target, taken)));
      }
    }
  }

  function declareImportEquals(file, statement, table) {
    const reference = statement.moduleReference;
    define(table, statement, statement.name.text, () => (ts.isExternalModuleReference(reference)
      ? moduleOf(file, reference.expression.text)
      : entity(file, reference)));
  }

  function declare(file, statement, table) {
    if (ts.isImportDeclaration(statement)) declareImport(file, statement, table);
    else if (ts.isExportDeclaration(statement)) declareExport(file, statement, table);
    else if (ts.isImportEqualsDeclaration(statement)) declareImportEquals(file, statement, table);
    else if (ts.isExportAssignment(statement)) table.exports.set('default', () => entity(file, statement.expression));
    else if (ts.isTypeAliasDeclaration(statement)) {
      define(table, statement, statement.name.text, () => (isCompilerType(file, statement.type) ? COMPILER : null));
    } else if (ts.isFunctionDeclaration(statement) && statement.name && statement.body) {
      define(table, statement, statement.name.text, () => helperOf(statement));
    } else if (ts.isVariableStatement(statement)) {
      for (const { name, initializer } of statement.declarationList.declarations) {
        const isFunction = initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer));
        if (ts.isIdentifier(name)) define(table, statement, name.text, () => (isFunction ? helperOf(initializer) : null));
      }
    } else if (statement.name && ts.isIdentifier(statement.name)) {
      // A class, an interface, an enum: its own name hides one of an `export *`.
      define(table, statement, statement.name.text, () => null);
    }
  }

  /** An import or a re-export of a compiler name, from a scanned module. */
  const takes = (file, statement) => {
    const isImport = ts.isImportDeclaration(statement);
    if ((!isImport && !ts.isExportDeclaration(statement)) || !statement.moduleSpecifier) return false;
    const target = moduleOf(file, statement.moduleSpecifier.text);
    if (!target?.module) return false;
    const clause = isImport ? statement.importClause : statement.exportClause;
    const bindings = isImport ? clause?.namedBindings : clause;
    const elements = bindings && (ts.isNamedImports(bindings) || ts.isNamedExports(bindings)) ? bindings.elements : [];
    const names = elements.map((element) => (element.propertyName ?? element.name).text);
    if (isImport && clause?.name) names.push('default');
    return names.some((name) => member(target, name) === COMPILER);
  };

  /** A file names a compiler type through another module: an import, a re-export, `ns.T` or `import('./x').T`. */
  const namesCompilerThroughModules = (file) => {
    const sourceFile = sourceOf(file);
    if (sourceFile.statements.some((statement) => takes(file, statement))) return true;
    return some(sourceFile, (node) => {
      if (ts.isImportTypeNode(node)) return importType(file, node) === COMPILER;
      if (ts.isQualifiedName(node)) return Boolean(entity(file, node.left)?.module) && entity(file, node) === COMPILER;
      return ts.isPropertyAccessExpression(node)
        && Boolean(entity(file, node.expression)?.module)
        && entity(file, node) === COMPILER;
    });
  };

  /** The calls of a helper whose type argument, for an asserted parameter, names a compiler type. */
  const compilerHelperCalls = (file) => {
    let count = 0;
    const visit = (node) => {
      if (ts.isCallExpression(node) && node.typeArguments) {
        const asserted = [...(entity(file, node.expression)?.helper ?? [])];
        const names = (type) => Boolean(type) && some(type, (part) => named(file, part) === COMPILER);
        if (asserted.some((index) => names(node.typeArguments[index]))) count += 1;
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceOf(file));
    return count;
  };

  return { namesCompilerThroughModules, compilerHelperCalls };
}
