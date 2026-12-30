import { relative } from 'node:path';
import type { AnalysisError, DiagnosticCode, DiagnosticReason } from '../types';
import { toStableDiagnostic, type ContainerLookup, type StableDiagnostic } from './stableDiagnostic';

/**
 * A diagnostic a person can act on: where it is, which stable code it has, the dependency chain that led to it
 * and one targeted fix. The CLI text, the CLI JSON and the language service plugin all start from this shape.
 */
export interface ActionableDiagnostic {
  /** The stable `NEO_*` code, or the error type when the error has no code yet. */
  readonly code: string;
  readonly severity: 'error' | 'warning';
  readonly file: string;
  /** 1-based. */
  readonly line: number;
  /** 1-based. */
  readonly column: number;
  readonly message: string;
  /** The tokens from the consumer to the cause. Empty when the analyzer recorded none. */
  readonly chain: readonly string[];
  /** One fix, written from the token and the consumer of the chain. Absent when the error has neither a code nor a reason. */
  readonly hint?: string;
}

export interface ActionableOptions {
  /** Names the owning container. Not needed for the fields of this shape. */
  readonly lookup?: ContainerLookup;
  /** When given, `file` is relative to this directory (the working directory of a CLI). */
  readonly root?: string;
}

/**
 * What a hint may name: the token the error is about, the consumer that asked for it, and the cause of the code when
 * the analyzer recorded one (`context.reason`).
 */
type HintInput = Pick<StableDiagnostic, 'token' | 'chain'> & {
  readonly reason?: DiagnosticReason;
  readonly paramName?: string;
  readonly className?: string;
  readonly useValue?: true;
  readonly tokenLabel?: string;
};

/** The fix of a registration that writes a name nothing gives it. */
const UNDECLARED_HINT = 'Declare the name here, or import it from a module that exports it.';
const TYPE_ONLY_NAME_HINT = 'Name a class, or write useInterface<T>() as the token of an interface or a type.';

function quoted(token: string | undefined, fallback: string): string {
  return token === undefined ? fallback : `'${token}'`;
}

/** The registration of a property token with its value. */
function propertyHint({ paramName, className }: HintInput): string {
  if (paramName !== undefined && className === undefined) {
    return `Declare the class with a name, then use a property token for '${paramName}' with useValue.`;
  }
  const token = paramName === undefined ? "useProperty(Class, 'parameter')" : `useProperty(${className}, '${paramName}')`;
  const lead = paramName === undefined ? 'a property token for the parameter' : token;
  return `Register ${lead} with its value: { token: ${token}, useValue: value }.`;
}

/** The fix of a parameter whose kind the analyzer read, `undefined` for any other cause. */
function parameterHint(input: HintInput): string | undefined {
  const { reason, paramName, className } = input;
  const parameter = paramName === undefined ? 'the parameter' : `'${paramName}'`;
  const owner = className === undefined ? 'the class' : `'${className}'`;
  switch (reason) {
    case 'primitive':
      return propertyHint(input);
    case 'array': {
      const each = paramName === undefined ? 'each element' : `each element for '${paramName}'`;
      return `Register ${each} with multi: true, then register ${owner} under the same token with a factory (useFactory: true) whose dependencies hold { all: ... }.`;
    }
    case 'object-literal': {
      const where = paramName === undefined ? '' : ` in ${owner}`;
      return (
        `Declare an interface for the type of ${parameter}${where}, type the parameter with it and register it with useInterface<T>(). ` +
        `For an array, do so for the element: register it with multi: true and give ${owner} a factory whose dependencies hold { all: ... }.`
      );
    }
    default:
      return undefined;
  }
}

/** The fix of a class written over a `useInterface<T>()` registration that the container cannot name. */
const UNNAMED_CLASS_HINT = 'Write useInterface<T>() here, as the registration does: the container does not read the class or cannot name it. '
  + 'A class it can name is also read from the dependencies of a factory.';

/** The change to a `useValue` registration that must give one contribution of a list: `useValue` takes no `multi`. */
function valueAsFactory(name: string): string {
  return `In the registration of ${name}, replace useValue by a factory with useFactory: true, dependencies: [], multi: true and ownership: 'borrowed' (useValue takes no multi)`;
}

/** The fix of `NEO_MULTI_REQUIRES_RESOLVE_ALL`, by its cause. */
function multiHint(name: string, reason: DiagnosticReason | undefined, useValue: boolean): string {
  const register = useValue ? valueAsFactory(name) : `Add multi: true to the registration of ${name}`;
  switch (reason) {
    case 'multi-only-parameter':
      return `Register ${name} once without multi: true (a single provider), or read every contribution with resolveAll(${name}).`;
    case 'single-registration':
    case 'single-dependency':
      return `${register}.`;
    case 'single-root':
      return `${register}, and list { all: ${name} } in optimization.roots of the closed container, not ${name}.`;
    case 'single-root-dependency':
      return `${register}. Where optimization.roots lists ${name}, write { all: ${name} } instead.`;
    case 'single-parent-list':
      return `${register}, and call resolveAll on the parent container, which lists { all: ${name} } in optimization.roots when it is closed: a closed container reads no list of its parent.`;
    case 'single-only':
      return `Read ${name} with resolve(${name}): an alias and a scope input give one object, not a list.`;
    case 'single-only-dependency':
      return `List ${name} in dependencies without all, and read it with resolve(${name}).`;
    default:
      return `Use resolveAll(${name}) for a multi token: resolve() answers one object.`;
  }
}

/**
 * One fix per code, kept in step with the "Fix:" lines of docs/api/errors.md.
 * `Record<DiagnosticCode, ...>` makes a new code a compile error until it has a hint.
 */
const HINTS: Record<DiagnosticCode, (input: HintInput) => string> = {
  NEO_MISSING_PROVIDER: (input) => {
    const fix = parameterHint(input);
    if (fix !== undefined) return fix;
    const { chain, reason } = input;
    const token = input.tokenLabel ?? input.token;
    if (reason === 'other-spelling') {
      return input.className === undefined
        ? UNNAMED_CLASS_HINT
        : `Write the class ${input.className} here, export it as a value from its module, or register it in this container.`;
    }
    const consumer = chain?.[0];
    const where = consumer === undefined ? 'this container' : `the same container as '${consumer}'`;
    const missing = reason === 'type-arguments'
      ? `useInterface<${chain?.[1] ?? 'T'}>() with its own provider`
      : quoted(token, 'the missing token');
    return `Register ${missing} in ${where}, in a parent container (useContainer) or in an extended partial.`;
  },
  NEO_CYCLE: () => 'Break the cycle: introduce an intermediate abstraction, or invert one dependency of the chain.',
  // `scoped: true` only overrides a token of the parent container: it fixes no other duplicate.
  NEO_DUPLICATE_PROVIDER: ({ token, reason, useValue }) =>
    reason === 'container-name'
      ? 'Rename the name of one of the two containers: each container of a file has its own.'
      : reason === 'mixed-multi' && useValue
      ? `${valueAsFactory(quoted(token, 'the token'))}. Add multi: true to any other registration of ${quoted(token, 'the token')} that lacks it.`
      : reason === 'mixed-multi'
      ? `Add multi: true to every registration of ${quoted(token, 'the token')} that lacks it.`
      : reason === 'mixed-multi-alias'
      ? `Replace the alias of ${quoted(token, 'the token')} (useExisting) by a provider with multi: true, or remove the alias.`
      : reason === 'other-spelling'
      ? 'Write every registration of this token the same way: the class, or useInterface<T>().'
      : reason === 'parent-override'
      ? `Remove the duplicate registration of ${quoted(token, 'the token')}, or add scoped: true to override the token of the parent.`
      : `Keep one declaration of ${quoted(token, 'the token')}: remove the duplicate.`,
  NEO_FACTORY_DEPENDENCIES_REQUIRED: () =>
    'Add a dependencies list to the factory: dependencies: [] when it needs nothing, else the tokens it reads from its context.',
  NEO_ASYNC_TRANSIENT: () => "Remove lifecycle: 'transient': an async factory is always a singleton.",
  NEO_DISPOSABLE_TRANSIENT_CAPTURED: () =>
    'Do not let a singleton hold a disposable transient: make the dependency a singleton, or make its consumer transient.',
  // Many causes share this code: a cause the analyzer does not tag gets the one sentence that holds for all of them.
  NEO_CONFIG_UNSUPPORTED: ({ reason }) => {
    switch (reason) {
      case 'undeclared-name':
        return UNDECLARED_HINT;
      case 'type-only-name':
        return TYPE_ONLY_NAME_HINT;
      case 'value-owned':
        return "Register a factory with ownership: 'owned' instead of useValue, or remove ownership from the useValue registration.";
      case 'open-mode-roots':
        return "Remove roots and eager, or set optimization.mode to 'closed'.";
      case 'unsupported-mode':
        return "Set optimization.mode to 'open' or 'closed'.";
      case 'eager-alias':
        return 'List the target of the alias in eager: an alias builds nothing.';
      case 'partial-scope-inputs':
        return 'Declare scopeInputs on the builder (defineBuilderConfig): a partial cannot declare it.';
      case 'partial-initialization':
        return 'Declare initialization on the builder (defineBuilderConfig): a partial cannot declare it.';
      case 'container-shape':
        return 'Assign the container to a const, then return the const.';
      default:
        return 'Rewrite this option in the form the message above accepts: the build reads only forms it can resolve without running your code.';
    }
  },
  NEO_UNKNOWN_CONTAINER: ({ reason }) =>
    reason === 'dynamic-list'
      ? 'Give resolveMany a literal list of tokens, without spread, so the build can read every token.'
      : 'The build cannot tell which container this receiver is. Call resolve on the const from defineBuilderConfig or on its createScope() result, annotate the receiver as typeof that const (for example c: typeof container), or pass the resolved service instead of the container.',
  NEO_MULTI_REQUIRES_RESOLVE_ALL: ({ token, reason, useValue }) => multiHint(quoted(token, 'the token'), reason, useValue === true),
  NEO_UNDECLARED_FACTORY_DEP: ({ token, reason }) =>
    reason === 'other-spelling'
      ? UNNAMED_CLASS_HINT
      : reason === 'undeclared-token'
      ? `Add ${token ?? 'the token'} to dependencies, or { all: ${token ?? 'the token'} } for resolveAll.`
      : 'Resolve through the factory context and list the token in dependencies. If another container registers it, make that container the parent (useContainer) on the builder, or on the builder that extends a partial. Do not call resolve on a captured container.',
  NEO_FACTORY_CONTEXT_EXPIRED: () =>
    'Use the factory context only while the factory runs: resolve what you need before it returns.',
  NEO_FACTORY_RETURNED_PROMISE: () =>
    'Write the provider async, or declare its return type Promise<T>: the build awaits only a factory it can see is async.',
  NEO_TOKEN_BOUNDARY_UNSUPPORTED: ({ reason }) => {
    switch (reason) {
      case 'workspace-link':
        return 'Install the package from its archive, or, when it is a link, set "preserveSymlinks": true in the compilerOptions of the consumer tsconfig.';
      case 'contract-version':
        return 'Keep one installed version of the package: deduplicate it, or pin it with an "overrides" or "resolutions" entry.';
      default:
        return 'Publish an interface token in the token manifest of the package that owns it. For a class, or without a manifest, declare a class or an interface of this project over the type and use it as the token.';
    }
  },
  NEO_TOKEN_UNSUPPORTED: (input) => {
    if (input.reason === 'undeclared-name') return UNDECLARED_HINT;
    if (input.reason === 'type-only-name') return TYPE_ONLY_NAME_HINT;
    if (input.reason === 'unnamed-type') {
      return 'Declare an interface over the type, then use it in useInterface<T>() and as the parameter type: interface Config extends z.infer<typeof schema> {}. For a function: interface Handler { (event: string): void }.';
    }
    if (input.reason === 'type-only-class') {
      return 'Import the class as a value, without type on the import. When a module exports it as a type only (export type), export it as a value there.';
    }
    return input.reason === 'declared-entry'
      ? 'Take the entry out of declareContainerTokens and register it with a factory (useFactory: true) that reads the old container. A class that is only not exported can be exported instead.'
      // A refused array is never `array`: nothing can read `{ all: ... }` of elements with no token.
      : (input.reason === 'array' ? undefined : parameterHint(input))
        ?? 'Use a token the build can identify (an exported class, useInterface<T>() or useProperty()), and check that its import resolves.';
  },
  NEO_TOKEN_COLLISION: () =>
    'Give the two tokens distinct declarations: they have the same identity.',
  NEO_ROOT_NOT_EXPORTED: ({ token }) =>
    `Add ${quoted(token, 'the token')} to optimization.roots of the closed container, or resolve one of its roots.`,
  NEO_CLOSED_REQUIRES_STRICT: () => "Use validation: 'strict' with a closed container, or set optimization.mode to 'open'.",
};

/** The fix of a diagnostic, or `undefined` when it has no stable code and no reason of its own. Never read from the message. */
export function fixHintOf(diagnostic: Pick<StableDiagnostic, 'code'> & HintInput): string | undefined {
  if (diagnostic.code !== undefined) return HINTS[diagnostic.code](diagnostic);
  return diagnostic.reason === 'provider-type'
    ? 'Give the token a provider that has every member of its type, or register the provider under a token of its own type.'
    : undefined;
}

/** The fix of an analysis error: `fixHintOf` over its stable fields and the `context.reason` the analyzer set. */
export function fixHintOfError(error: AnalysisError, lookup?: ContainerLookup): string | undefined {
  const { reason, paramName, className, useValue, tokenLabel } = error.context ?? {};
  return fixHintOf({ ...toStableDiagnostic(error, lookup), reason, paramName, className, useValue, tokenLabel });
}

/**
 * Converts an analysis error into an `ActionableDiagnostic`.
 * Code, severity, position and chain are copied from `toStableDiagnostic`: the message is never parsed.
 */
export function toActionableDiagnostic(error: AnalysisError, options: ActionableOptions = {}): ActionableDiagnostic {
  const stable = toStableDiagnostic(error, options.lookup);
  const hint = fixHintOfError(error, options.lookup);
  return {
    code: stable.code ?? stable.type,
    severity: stable.severity,
    file: (options.root !== undefined ? relative(options.root, stable.file) : stable.file).replace(/\\/g, '/'),
    line: stable.line,
    column: stable.column,
    message: stable.message,
    chain: stable.chain ?? [],
    ...(hint !== undefined ? { hint } : {}),
  };
}

/** `Dependency chain: A -> B`, or `undefined` when the diagnostic has no chain. */
export function chainLineOf(diagnostic: Pick<ActionableDiagnostic, 'chain'>): string | undefined {
  return diagnostic.chain.length > 0 ? `Dependency chain: ${diagnostic.chain.join(' -> ')}` : undefined;
}

/** `Fix: <hint>`, or `undefined` when the diagnostic has no hint. */
export function fixLineOf(diagnostic: Pick<ActionableDiagnostic, 'hint'>): string | undefined {
  return diagnostic.hint ? `Fix: ${diagnostic.hint}` : undefined;
}

/** The text of one diagnostic: position and code, message, then the chain and the fix when there are any. */
export function formatDiagnostic(diagnostic: ActionableDiagnostic): string {
  const lines = [
    `${diagnostic.file}:${diagnostic.line}:${diagnostic.column} ${diagnostic.severity} ${diagnostic.code}`,
    diagnostic.message,
  ];
  const chain = chainLineOf(diagnostic);
  const fix = fixLineOf(diagnostic);
  if (chain !== undefined) lines.push(chain);
  if (fix !== undefined) lines.push(fix);
  return lines.join('\n');
}
