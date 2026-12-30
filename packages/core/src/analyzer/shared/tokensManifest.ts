import path from 'node:path';
import type { ts } from './plainFacts';
import { declarationNodes, valueDeclarationNode } from './plainFacts';
import type { Syntax, SourceFileRef } from '../../compiler';
import { NeoTokenError } from '../errors/NeoTokenError';
import { fileExists, readText } from '../../model/mappedFiles';
import { canonicalPath, linkedSource } from './projectRelative';
import { child, parent, textOfName } from './syntaxReads';
import { TOKENS_MANIFEST_SCHEMA_VERSION } from '../../model/tokensManifest';
import type { TokenManifestEntry, TokenManifestTypeExport, TokensManifest } from '../../model/tokensManifest';
import type { Semantics, SymbolRef } from '../../compiler';

export {
  TOKENS_MANIFEST_SCHEMA_VERSION,
  type TokenManifestEntry,
  type TokenManifestTypeExport,
  type TokensManifest,
} from '../../model/tokensManifest';

export interface PublishedTokenRef {
  packageName: string;
  contractVersion: string;
  runtimeKey: string;
}

export interface PublishedNamedParts {
  descriptor: string;
  published: PublishedTokenRef;
}

export type BoundaryReason =
  | 'manifest-absent'
  | 'schema-version'
  | 'runtime-key'
  | 'token-not-listed'
  | 'contract-version'
  | 'workspace-link'
  | 'package-version';

const MANIFEST_KEYS = ['schemaVersion', 'packageName', 'contractVersion', 'tokens'] as const;
const TOKEN_KEYS = ['exportPath', 'exportName', 'runtimeKey', 'descriptor', 'typeExport'] as const;
const TOKEN_REQUIRED = ['exportPath', 'exportName', 'runtimeKey', 'descriptor'] as const;
const TYPE_EXPORT_KEYS = ['exportPath', 'exportName'] as const;

/** Remedy named by the boundary diagnostic. The code and the reason stay in front. */
export const TOKEN_MANIFEST_REMEDY =
  'publish the token through a tokens manifest: neosyringe-check --tokens-manifest <file> --contract-version <v>, and reference it in package.json neosyringe.tokensManifest';

/** Remedy of a class. `--tokens-manifest` lists `useInterface` consts only, so no manifest can publish a class token. */
export const CLASS_TOKEN_REMEDY =
  'a tokens manifest lists no class: declare a class of this project over it (class MyService extends PackageService {}) and use it as the token and as the parameter type; in a workspace, the package can export its TypeScript source instead of its built declarations';

/**
 * Remedy of `workspace-link`. A producer is read as source, outside node_modules, when the consumer reaches its folder
 * by a link (`workspace:*`, which TypeScript resolves to the real path unless the compiler keeps the link), by a
 * relative import or by a tsconfig `paths` entry. The first fix covers the three, the second only the link.
 */
export const WORKSPACE_LINK_REMEDY =
  'the producer is read as source, outside node_modules (through a workspace:* link, a relative import or a tsconfig "paths" entry): install it from its archive, so that it is read through node_modules; when it is a link, set "preserveSymlinks": true in the compilerOptions of the consumer tsconfig instead';

/** Remedy of `package-version`. The token id stays the one of a single copy. The program that mixes two versions is refused. */
export const PACKAGE_VERSION_REMEDY =
  'install one version of the package (deduplicate it, or pin it with an "overrides" or "resolutions" entry), or declare an interface in the project and use it as the token in place of the package type';

/** Remedy of `contract-version`: two installed copies of one package publish two contracts. */
export const CONTRACT_VERSION_REMEDY =
  'keep one installed version of the package (deduplicate it, or pin it with an "overrides" or "resolutions" entry)';

const BOUNDARY_REMEDY: Record<BoundaryReason, string> = {
  'manifest-absent': TOKEN_MANIFEST_REMEDY,
  'schema-version': TOKEN_MANIFEST_REMEDY,
  'runtime-key': TOKEN_MANIFEST_REMEDY,
  'token-not-listed': TOKEN_MANIFEST_REMEDY,
  'contract-version': CONTRACT_VERSION_REMEDY,
  'workspace-link': WORKSPACE_LINK_REMEDY,
  'package-version': PACKAGE_VERSION_REMEDY,
};

export interface BoundaryDetail {
  packageName?: string;
  subject?: string;
  /** The refused type is a class. */
  ofClass?: boolean;
}

export function boundaryUnsupported(reason: BoundaryReason, detail?: BoundaryDetail): never {
  const where = [detail?.packageName, detail?.subject].filter((part) => part !== undefined && part !== '').join(' ');
  const tail = where === '' ? '' : ` ${where}`;
  const unlisted = reason === 'manifest-absent' || reason === 'token-not-listed';
  const remedy = detail?.ofClass === true && unlisted ? CLASS_TOKEN_REMEDY : BOUNDARY_REMEDY[reason];
  const error = new NeoTokenError('NEO_TOKEN_BOUNDARY_UNSUPPORTED', `NEO_TOKEN_BOUNDARY_UNSUPPORTED: ${reason}${tail}. ${remedy}`);
  if (reason === 'workspace-link' || reason === 'contract-version') error.boundaryReason = reason;
  throw error;
}

/** The registered class: its name, and the `extends` clause it takes its constructor from when it declares none. */
export interface RegisteredClass {
  name: string;
  heritage?: ts.Node;
}

/** A node of an installed package, or of declarations: the application cannot edit the class it is part of. */
function isOfPackageClass(syntax: Syntax, node: ts.Node): boolean {
  const fileName = syntax.fileNameOf(syntax.sourceFileOf(node));
  return locatePackage(fileName) !== undefined || /\.d\.[cm]?ts$/.test(fileName);
}

/**
 * The refusal `message` of the parameter `declaration`, when its constructor is the one of a class of a package: the
 * application cannot edit it, so a factory or a constructor of the project takes the place of the manifest remedy. Both
 * name the registered class: a subclass of it, or its own constructor when it is a class of the project that inherits
 * this one. Any other refusal, and one that has a remedy of its own, is returned as it is. The code, the reason, the
 * package and the refused name stay.
 */
export function packageConstructorRefusal(
  syntax: Syntax,
  declaration: ts.ParameterDeclaration | undefined,
  message: string,
  registered: RegisteredClass,
): string {
  const unlisted = /^NEO_TOKEN_BOUNDARY_UNSUPPORTED: (?:manifest-absent|token-not-listed) /.test(message);
  const remedy = [TOKEN_MANIFEST_REMEDY, CLASS_TOKEN_REMEDY].find((text) => message.endsWith(text));
  if (declaration === undefined || !unlisted || remedy === undefined || !isOfPackageClass(syntax, declaration)) return message;
  const head = message.slice(0, -remedy.length);
  const refused = head.slice(0, -'. '.length).split(' ').pop();
  const ownerName = child(syntax, parent(syntax, parent(syntax, declaration)!)!, 'name');
  const owner = ownerName === undefined ? 'the class' : syntax.textOf(ownerName);
  const name = registered.name === 'Anonymous' ? 'the class' : registered.name;
  const editable = registered.heritage !== undefined && !isOfPackageClass(syntax, registered.heritage);
  const constructorOfProject = editable
    ? `give ${name} its own constructor`
    : `register a class of this project that extends ${name} and declares its own constructor`;
  return `${head}the constructor of ${owner}, a class of a package, cannot change here: register ${name} with a factory (useFactory: true) `
    + `whose dependencies are tokens of this project or tokens a manifest lists, not ${refused}, or ${constructorOfProject}, `
    + 'with parameter types this project can use';
}

function failField(kind: 'unknown' | 'missing', label: string): never {
  throw new Error(`${kind} field ${label}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function exactKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  required: readonly string[],
  label: string,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) failField('unknown', `${label}.${key}`);
  }
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) failField('missing', `${label}.${key}`);
  }
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value === '') failField('missing', label);
  return value;
}

function readTypeExport(value: unknown, label: string): TokenManifestTypeExport {
  if (!isRecord(value)) failField('missing', label);
  exactKeys(value, TYPE_EXPORT_KEYS, TYPE_EXPORT_KEYS, label);
  return {
    exportPath: requiredString(value.exportPath, `${label}.exportPath`),
    exportName: requiredString(value.exportName, `${label}.exportName`),
  };
}

function readToken(value: unknown, index: number): TokenManifestEntry {
  const label = `manifest.tokens[${index}]`;
  if (!isRecord(value)) failField('missing', label);
  exactKeys(value, TOKEN_KEYS, TOKEN_REQUIRED, label);
  const entry: TokenManifestEntry = {
    exportPath: requiredString(value.exportPath, `${label}.exportPath`),
    exportName: requiredString(value.exportName, `${label}.exportName`),
    runtimeKey: requiredString(value.runtimeKey, `${label}.runtimeKey`),
    descriptor: requiredString(value.descriptor, `${label}.descriptor`),
  };
  if (Object.prototype.hasOwnProperty.call(value, 'typeExport')) {
    entry.typeExport = readTypeExport(value.typeExport, `${label}.typeExport`);
  }
  return entry;
}

/** Parses a manifest. Unknown or missing fields throw. `schemaVersion` may be any number. */
export function readTokensManifest(text: string): TokensManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    failField('missing', 'manifest');
  }
  if (!isRecord(parsed)) failField('missing', 'manifest');
  exactKeys(parsed, MANIFEST_KEYS, MANIFEST_KEYS, 'manifest');
  if (typeof parsed.schemaVersion !== 'number') failField('missing', 'manifest.schemaVersion');
  if (!Array.isArray(parsed.tokens)) failField('missing', 'manifest.tokens');
  return {
    schemaVersion: parsed.schemaVersion,
    packageName: requiredString(parsed.packageName, 'manifest.packageName'),
    contractVersion: requiredString(parsed.contractVersion, 'manifest.contractVersion'),
    tokens: parsed.tokens.map((token, index) => readToken(token, index)),
  };
}

export interface LocatedPackage {
  packageRoot: string;
  packageJsonPath: string;
  relativePath: string;
}

/**
 * Package root immediately after the last `node_modules/<name>`
 * (or `node_modules/@scope/<name>`, including a `.pnpm` path).
 * A nested `package.json` such as `dist/esm/package.json` is not the root.
 * The source of a linked package is no installed package: it is source of the workspace, with or without a tokens manifest (the
 * manifest lists the declaration files of the published package).
 */
export function locatePackage(fileName: string): LocatedPackage | undefined {
  if (linkedSource(fileName) !== undefined) return undefined;
  const normalized = fileName.replace(/\\/g, '/');
  const marker = '/node_modules/';
  const index = normalized.lastIndexOf(marker);
  if (index < 0) return undefined;
  const parts = normalized.slice(index + marker.length).split('/');
  const scope = parts[0];
  if (!scope) return undefined;
  const nameCount = scope.startsWith('@') ? 2 : 1;
  if (parts.length <= nameCount) return undefined;
  const packageNameParts = parts.slice(0, nameCount);
  if (packageNameParts.some((part) => part === '')) return undefined;
  const packageRoot = `${normalized.slice(0, index + marker.length)}${packageNameParts.join('/')}`;
  const packageJsonPath = path.join(packageRoot, 'package.json');
  if (!fileExists(packageJsonPath)) return undefined;
  return {
    packageRoot,
    packageJsonPath,
    relativePath: parts.slice(nameCount).join('/'),
  };
}

export interface PackageCopy {
  version: string | undefined;
}

/**
 * One read of a package.json for this resolver.
 * A failed read stores `version` only: there is no name to keep.
 */
interface RememberedPackage {
  version: string | undefined;
  packageName?: string;
}

/**
 * `${origin}\\0${declName}` → the first copy, and `package.json` path → that one read.
 * One object per resolver.
 */
export interface PackageCopies {
  types: Map<string, PackageCopy>;
  versions: Map<string, RememberedPackage>;
}

function versionOfJson(parsed: unknown): string | undefined {
  if (isRecord(parsed) && typeof parsed.version === 'string' && parsed.version !== '') return parsed.version;
  return undefined;
}

/** The path is the cache key. `locatePackage` already built it from the slash-normalized root. */
function rememberedPackage(versions: Map<string, RememberedPackage>, packageJsonPath: string): RememberedPackage {
  const hit = versions.get(packageJsonPath);
  if (hit !== undefined) return hit;
  let stored: RememberedPackage;
  try {
    const parsed: unknown = JSON.parse(readText(packageJsonPath));
    stored = { version: versionOfJson(parsed), packageName: packageNameOfJson(parsed, packageJsonPath) };
  } catch {
    stored = { version: undefined };
  }
  versions.set(packageJsonPath, stored);
  return stored;
}

/**
 * The first copy of `origin` + `typeName` is recorded.
 * Each package.json is read at most once: a later type, or a second root, reuses `versions`.
 * There is no same-root return. That root shares the cached version, so the compare below accepts it.
 * Another root with the same version, or with no version on either side, is accepted. Another version is refused
 * before the type map changes.
 */
export function claimPackageCopy(
  copies: PackageCopies,
  located: LocatedPackage,
  origin: string,
  typeName: string,
): void {
  const key = `${origin}\0${typeName}`;
  const identity = rememberedPackage(copies.versions, located.packageJsonPath);
  const previous = copies.types.get(key);
  if (previous === undefined) {
    copies.types.set(key, { version: identity.version });
    return;
  }
  if (previous.version === identity.version || previous.version === undefined || identity.version === undefined) return;
  boundaryUnsupported('package-version', {
    packageName: identity.packageName,
    subject: `${typeName} ${previous.version} <> ${identity.version}`,
  });
}

/**
 * The nearest package.json at or above `dir` that names a package. A marker such as `dist/esm/package.json`
 * (`{"type":"module"}`) has no name: it is not the package, the walk goes on to the root that owns it.
 */
function nearestPackageJson(dir: string): string | undefined {
  let current = path.resolve(dir);
  for (;;) {
    const candidate = path.join(current, 'package.json');
    if (fileExists(candidate) && namesPackage(candidate)) return candidate;
    const parent = path.dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

function namesPackage(packageJsonPath: string): boolean {
  try {
    const parsed: unknown = JSON.parse(readText(packageJsonPath));
    return isRecord(parsed) && typeof parsed.name === 'string' && parsed.name !== '';
  } catch {
    return false;
  }
}

/**
 * True when `fileName` belongs to another package than the project at `root`, installed or linked. The package of a file
 * is the nearest `package.json` above it that names one.
 */
export function isOfAnotherPackage(fileName: string, root: string): boolean {
  const owner = nearestPackageJson(path.dirname(fileName));
  if (owner === undefined) return false;
  const own = nearestPackageJson(root);
  return own === undefined || canonicalPath(own) !== canonicalPath(owner);
}

/** True when a `node_modules` at or above `root` holds a link named `packageName` to the folder of `packageJsonPath`. */
function isLinkedFrom(root: string, packageName: string, packageJsonPath: string): boolean {
  const packageRoot = canonicalPath(path.dirname(packageJsonPath));
  let current = path.resolve(root);
  for (;;) {
    const link = path.join(current, 'node_modules', packageName);
    if (fileExists(path.join(link, 'package.json')) && canonicalPath(link) === packageRoot) return true;
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

/** What a boundary check says about the declaration it judges. */
interface JudgedDeclaration {
  subject: string;
  /** A `useInterface` const: its package is a producer, with or without a dependency on NeoSyringe. */
  interfaceToken: boolean;
  ofClass?: boolean;
}

/**
 * A declaration file outside node_modules that belongs to another package is a producer read through a workspace link
 * (`workspace:*`): the host followed the link to its real path. With a tokens manifest, its token would get a local key
 * instead of the published one, with no error. Without one, a host that keeps the link (the plugin) refuses it as
 * `manifest-absent`: so does this one. The project's own declarations are not a link, nor is a package only a relative
 * import or a tsconfig `paths` entry reaches.
 */
function refuseWorkspaceLink(fileName: string, judged: JudgedDeclaration, root: string): void {
  if (!/\.d\.[cm]?ts$/.test(fileName.replace(/\\/g, '/')) || !isOfAnotherPackage(fileName, root)) return;
  const owner = nearestPackageJson(path.dirname(fileName))!;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readText(owner));
  } catch {
    return;
  }
  const packageName = packageNameOfJson(parsed, owner);
  const { subject, interfaceToken, ofClass } = judged;
  if (manifestField(parsed) !== undefined) boundaryUnsupported('workspace-link', { packageName, subject });
  if ((declaresNeoSyringe(parsed) || interfaceToken) && isLinkedFrom(root, packageName, owner)) {
    boundaryUnsupported('manifest-absent', { packageName, subject, ofClass });
  }
}

/** The root a package copy is judged against, and the manifests this resolver already read. */
export interface ManifestLookup {
  syntax: Syntax;
  root: string;
  cache?: ManifestCache;
}

/** A failure stays in the map too. Stale until the next program (a new resolver). */
export type ManifestCache = Map<string, TokensManifest | NeoTokenError>;

export interface ReadManifestOptions {
  /** Per resolver instance. Not shared across builds. */
  cache?: ManifestCache;
  subject?: string;
}

export function readPublishedManifest(
  packageJsonPath: string,
  options?: ReadManifestOptions,
): TokensManifest {
  const hit = options?.cache?.get(packageJsonPath);
  if (hit instanceof NeoTokenError) throw hit;
  if (hit) return hit;
  try {
    const manifest = loadPublishedManifest(packageJsonPath, options?.subject);
    options?.cache?.set(packageJsonPath, manifest);
    return manifest;
  } catch (error) {
    if (error instanceof NeoTokenError) options?.cache?.set(packageJsonPath, error);
    throw error;
  }
}

function packageNameOfJson(parsed: unknown, packageJsonPath: string): string {
  if (isRecord(parsed) && typeof parsed.name === 'string' && parsed.name !== '') return parsed.name;
  return path.basename(path.dirname(packageJsonPath));
}

function loadPublishedManifest(packageJsonPath: string, subject?: string): TokensManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readText(packageJsonPath));
  } catch {
    boundaryUnsupported('manifest-absent', { subject });
  }
  const packageName = packageNameOfJson(parsed, packageJsonPath);
  const rel = isRecord(parsed) && isRecord(parsed.neosyringe)
    ? parsed.neosyringe.tokensManifest
    : undefined;
  if (typeof rel !== 'string' || rel === '') boundaryUnsupported('manifest-absent', { packageName, subject });
  const file = path.resolve(path.dirname(packageJsonPath), rel);
  if (!fileExists(file)) boundaryUnsupported('manifest-absent', { packageName, subject });
  const manifest = readTokensManifest(readText(file));
  if (manifest.schemaVersion !== TOKENS_MANIFEST_SCHEMA_VERSION) {
    boundaryUnsupported('schema-version', { packageName: manifest.packageName, subject });
  }
  return manifest;
}

/** Leaf name used by `emit`: the declaration name, after a namespace qualifier. */
export function declaredTokenName(descriptor: string): string {
  const fields: string[] = [];
  let current = '';
  for (let i = 0; i < descriptor.length; i += 1) {
    const ch = descriptor[i];
    if (ch === '\\') {
      current += descriptor[i + 1] ?? '';
      i += 1;
      continue;
    }
    if (ch === '|') {
      fields.push(current);
      current = '';
      if (fields.length === 4) {
        const name = fields[3];
        if (fields[0] !== 'v1' || fields[1] !== 'named' || name === undefined || name === '') {
          boundaryUnsupported('runtime-key');
        }
        const dot = name.lastIndexOf('.');
        return dot >= 0 ? name.slice(dot + 1) : name;
      }
      continue;
    }
    current += ch;
  }
  boundaryUnsupported('runtime-key');
}

function resolveAlias(semantics: Semantics, symbol: SymbolRef): SymbolRef {
  if (!semantics.symbolIs(symbol, 'alias')) return symbol;
  return semantics.aliasedSymbol(symbol);
}

export function moduleExportName(
  semantics: Semantics,
  sourceFile: SourceFileRef,
  resolved: SymbolRef,
): string | undefined {
  const fileSymbol = semantics.symbolAt(sourceFile);
  if (!fileSymbol) return undefined;
  const resolvedDecls = new Set(declarationNodes(semantics, resolved));
  for (const exported of semantics.exportsOf(fileSymbol)) {
    const target = resolveAlias(semantics, exported);
    if (target === resolved) return semantics.nameOf(exported);
    if ((declarationNodes(semantics, target)).some((decl) => resolvedDecls.has(decl))) return semantics.nameOf(exported);
  }
  return undefined;
}

function readPackageJson(packageJsonPath: string, subject: string): unknown {
  try {
    return JSON.parse(readText(packageJsonPath));
  } catch {
    boundaryUnsupported('manifest-absent', { subject });
  }
}

function manifestField(parsed: unknown): string | undefined {
  if (!isRecord(parsed) || !isRecord(parsed.neosyringe)) return undefined;
  const rel = parsed.neosyringe.tokensManifest;
  if (typeof rel !== 'string' || rel === '') return undefined;
  return rel;
}

/** `dependencies` and `peerDependencies` only. A devDependency does not make a producer. */
function declaresNeoSyringe(parsed: unknown): boolean {
  if (!isRecord(parsed)) return false;
  const listed = (bag: unknown): boolean =>
    isRecord(bag) && Object.prototype.hasOwnProperty.call(bag, '@djodjonx/neosyringe');
  return listed(parsed.dependencies) || listed(parsed.peerDependencies);
}

function typeReferenceName(syntax: Syntax, typeNode: ts.TypeNode): string | undefined {
  if (!syntax.is(typeNode, 'TypeReference')) return undefined;
  const name = child(syntax, typeNode, 'typeName');
  if (name === undefined) return undefined;
  if (syntax.is(name, 'Identifier')) return syntax.literalTextOf(name);
  const right = child(syntax, name, 'right');
  return right === undefined ? undefined : syntax.literalTextOf(right);
}

/** A `useInterface` const: its type is the NeoSyringe `InterfaceToken`. */
function isInterfaceTokenConst(syntax: Syntax, semantics: Semantics, declaration: ts.Declaration): boolean {
  if (!syntax.is(declaration, 'VariableDeclaration')) return false;
  const declared = child<ts.TypeNode>(syntax, declaration, 'type');
  if (declared && typeReferenceName(syntax, declared) === 'InterfaceToken') return true;
  const type = semantics.typeAt(declaration);
  const alias = semantics.aliasOf(type)?.symbol;
  if (alias !== undefined && semantics.nameOf(alias) === 'InterfaceToken') return true;
  const owner = semantics.symbolOfType(type);
  return owner !== undefined && semantics.nameOf(owner) === 'InterfaceToken';
}

/**
 * No `neosyringe.tokensManifest` field: legacy `pkg/` origin, except a producer
 * or a `useInterface` const, which stay `manifest-absent`.
 * A present field keeps every refusal (schema, key, listing, contract).
 */
function manifestForPackage(
  located: LocatedPackage,
  { subject, interfaceToken, ofClass }: JudgedDeclaration,
  cache?: ManifestCache,
): TokensManifest | undefined {
  const parsed = readPackageJson(located.packageJsonPath, subject);
  if (manifestField(parsed) === undefined) {
    if (declaresNeoSyringe(parsed) || interfaceToken) {
      boundaryUnsupported('manifest-absent', {
        packageName: packageNameOfJson(parsed, located.packageJsonPath),
        subject,
        ofClass,
      });
    }
    return undefined;
  }
  return readPublishedManifest(located.packageJsonPath, { cache, subject });
}

function publishedRef(manifest: TokensManifest, entry: TokenManifestEntry): PublishedTokenRef {
  return {
    packageName: manifest.packageName,
    contractVersion: manifest.contractVersion,
    runtimeKey: entry.runtimeKey,
  };
}

/** The declaration a named token is read from: where it sits, what it resolves to, and how many arguments its call carries. */
export interface PublishedSubject {
  declaration: ts.Declaration;
  resolved: SymbolRef;
  argumentCount: number;
  fileName: string;
}

/**
 * Package type matched by `typeExport`.
 * A generic specialization is refused here. `Repo<User>` is resolved from its
 * exported const, matched by `(exportPath, exportName)`.
 * No `package.json`, or a package.json with no `neosyringe.tokensManifest`,
 * keeps the legacy `pkg/` origin. A producer (dependency or peer on
 * `@djodjonx/neosyringe`, not a devDependency) or a `useInterface` const
 * without that field is refused.
 */
export function publishedNamedParts(
  semantics: Semantics,
  subject: PublishedSubject,
  lookup: ManifestLookup,
): PublishedNamedParts | undefined {
  const { declaration, resolved, argumentCount, fileName } = subject;
  const { syntax, root, cache } = lookup;
  const located = locatePackage(fileName);
  const name = semantics.nameOf(resolved);
  const ofClass = syntax.is(declaration, 'ClassDeclaration');
  const judged = { subject: name, interfaceToken: isInterfaceTokenConst(syntax, semantics, declaration), ofClass };
  if (!located) {
    refuseWorkspaceLink(fileName, judged, root);
    return undefined;
  }
  const manifest = manifestForPackage(located, judged, cache);
  if (!manifest) return undefined;
  if (argumentCount > 0) boundaryUnsupported('token-not-listed', { packageName: manifest.packageName, subject: name, ofClass });
  const exportName = moduleExportName(semantics, syntax.sourceFileOf(declaration), resolved);
  if (!exportName) boundaryUnsupported('token-not-listed', { packageName: manifest.packageName, subject: name, ofClass });
  const entry = manifest.tokens.find((token) =>
    token.typeExport?.exportPath === located.relativePath
    && token.typeExport.exportName === exportName);
  if (!entry) boundaryUnsupported('token-not-listed', { packageName: manifest.packageName, subject: exportName, ofClass });
  return { descriptor: entry.descriptor, published: publishedRef(manifest, entry) };
}

/** Exported const matched by `(exportPath, exportName)`. */
export function publishedValueToken(
  syntax: Syntax,
  semantics: Semantics,
  node: ts.Node,
  root: string,
  cache?: ManifestCache,
): { name: string; descriptor: string; published: PublishedTokenRef } | undefined {
  if (!syntax.is(node, 'Identifier')) return undefined;
  const symbol = semantics.symbolAt(node);
  if (!symbol) return undefined;
  const resolved = resolveAlias(semantics, symbol);
  const declaration = valueDeclarationNode(semantics, resolved)
    ?? declarationNodes(semantics, resolved).find((decl) => syntax.is(decl, 'VariableDeclaration'));
  if (!declaration || !syntax.is(declaration, 'VariableDeclaration')) return undefined;
  const sourceFile = syntax.sourceFileOf(declaration);
  const located = locatePackage(syntax.fileNameOf(sourceFile));
  const name = textOfName(syntax, node);
  const judged = { subject: name, interfaceToken: isInterfaceTokenConst(syntax, semantics, declaration) };
  if (!located) {
    refuseWorkspaceLink(syntax.fileNameOf(sourceFile), judged, root);
    return undefined;
  }
  const manifest = manifestForPackage(located, judged, cache);
  if (!manifest) return undefined;
  const exportName = moduleExportName(semantics, sourceFile, resolved);
  if (!exportName) boundaryUnsupported('token-not-listed', { packageName: manifest.packageName, subject: name });
  const entry = manifest.tokens.find((token) =>
    token.exportPath === located.relativePath && token.exportName === exportName);
  if (!entry) boundaryUnsupported('token-not-listed', { packageName: manifest.packageName, subject: exportName });
  return {
    name: declaredTokenName(entry.descriptor),
    descriptor: entry.descriptor,
    published: publishedRef(manifest, entry),
  };
}
