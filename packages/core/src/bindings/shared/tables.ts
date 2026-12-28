import type {
  NodeFact,
  NodeGroupName,
  SymbolFact,
  SyntaxKindName,
  TupleElementName,
  TypeFact,
} from '../../compiler';

// The name tables both bindings read. Each key is a port name; each value is the member of the compiler enum it stands for.
// A `Record` over a closed union is complete at compile time: a name added to the port and missing here fails the typecheck.

/** Every syntax kind name of the port. The compiler enum member has the same name, but for the ones in `NATIVE_KIND_ALIASES`. */
export const SYNTAX_KIND_NAMES: Readonly<Record<SyntaxKindName, true>> = {
  ArrayLiteralExpression: true, ArrowFunction: true, AsExpression: true, AsyncKeyword: true, BinaryExpression: true,
  BindingElement: true, Block: true, BreakStatement: true, CallExpression: true, ClassDeclaration: true,
  ClassExpression: true, ClassStaticBlockDeclaration: true, ComputedPropertyName: true, ConditionalExpression: true, Constructor: true, ConstructorType: true,
  ContinueStatement: true, DefaultKeyword: true, ElementAccessExpression: true, EndOfFileToken: true,
  EnumDeclaration: true, EnumMember: true, ExportAssignment: true, ExportDeclaration: true, ExportKeyword: true,
  ExportSpecifier: true, ExpressionStatement: true, ExpressionWithTypeArguments: true, ExtendsKeyword: true, FalseKeyword: true,
  FunctionDeclaration: true, FunctionExpression: true, FunctionType: true, GetAccessor: true, HeritageClause: true, Identifier: true,
  ImplementsKeyword: true, ImportClause: true, ImportDeclaration: true, ImportEqualsDeclaration: true,
  ImportSpecifier: true, ImportType: true, InterfaceDeclaration: true, JsxAttribute: true, LabeledStatement: true,
  LiteralType: true, MappedType: true,
  MethodDeclaration: true, MethodSignature: true, MinusMinusToken: true, ModuleBlock: true, ModuleDeclaration: true,
  NamedExports: true, NamedImports: true, NamedTupleMember: true, NamespaceExport: true, NamespaceImport: true,
  NoSubstitutionTemplateLiteral: true, NonNullExpression: true, NumericLiteral: true, ObjectLiteralExpression: true,
  OmittedExpression: true, Parameter: true, ParenthesizedExpression: true, PlusPlusToken: true,
  PostfixUnaryExpression: true, PrefixUnaryExpression: true, PropertyAccessExpression: true,
  PropertyAssignment: true, PropertyDeclaration: true, PropertySignature: true, QualifiedName: true,
  SatisfiesExpression: true, SetAccessor: true, ShorthandPropertyAssignment: true, SourceFile: true,
  SpreadAssignment: true, SpreadElement: true, StringLiteral: true, TaggedTemplateExpression: true, TrueKeyword: true, TypeAliasDeclaration: true,
  TypeAssertionExpression: true, TypeLiteral: true, TypeQuery: true, TypeReference: true, VariableDeclaration: true,
  VariableDeclarationList: true, VariableStatement: true,
};

/** The port name of a kind -> the member of the native `SyntaxKind` enum, when the two differ. */
export const NATIVE_KIND_ALIASES: Readonly<Partial<Record<SyntaxKindName, string>>> = { EndOfFileToken: 'EndOfFile' };

/** A group of kinds that is not a compiler guard. `Expression` is a guard of the compiler and has no entry. */
export const KIND_GROUPS: Readonly<Record<Exclude<NodeGroupName, 'Expression'>, readonly SyntaxKindName[]>> = {
  BreakOrContinueStatement: ['BreakStatement', 'ContinueStatement'],
  StringLiteralLike: ['StringLiteral', 'NoSubstitutionTemplateLiteral'],
};

export const SYMBOL_FACT_FLAGS: Readonly<Record<SymbolFact, string>> = {
  alias: 'Alias',
  class: 'Class',
  enum: 'Enum',
  enumMember: 'EnumMember',
  namespaceModule: 'NamespaceModule',
  value: 'Value',
  valueModule: 'ValueModule',
};

/** A type fact answered by a `TypeFlags` member. `array` and `tuple` are answered by the checker. */
export const TYPE_FACT_FLAGS: Readonly<Record<Exclude<TypeFact, 'array' | 'tuple'>, string>> = {
  any: 'Any',
  bigint: 'BigInt',
  bigintLiteral: 'BigIntLiteral',
  boolean: 'Boolean',
  booleanLiteral: 'BooleanLiteral',
  conditional: 'Conditional',
  esSymbol: 'ESSymbol',
  index: 'Index',
  indexedAccess: 'IndexedAccess',
  intersection: 'Intersection',
  never: 'Never',
  nonPrimitive: 'NonPrimitive',
  null: 'Null',
  number: 'Number',
  numberLiteral: 'NumberLiteral',
  string: 'String',
  stringLiteral: 'StringLiteral',
  stringMapping: 'StringMapping',
  substitution: 'Substitution',
  templateLiteral: 'TemplateLiteral',
  typeParameter: 'TypeParameter',
  undefined: 'Undefined',
  union: 'Union',
  unknown: 'Unknown',
  void: 'Void',
};

/** The `ElementFlags` member of each tuple element name. */
export const TUPLE_ELEMENT_FLAGS: Readonly<Record<TupleElementName, string>> = {
  optional: 'Optional',
  required: 'Required',
  rest: 'Rest',
  variadic: 'Variadic',
};

/** The `NodeFlags` or `ModifierFlags` member behind a node fact; the other facts are read from a property. */
export const NODE_FACT_FLAGS: Readonly<Partial<Record<NodeFact, string>>> = { isConst: 'Const' };

/** The kind name of each modifier the analyzer tests. */
export const MODIFIER_KINDS = {
  abstract: 'AbstractKeyword',
  async: 'AsyncKeyword',
  decorator: 'Decorator',
  default: 'DefaultKeyword',
  export: 'ExportKeyword',
  static: 'StaticKeyword',
} as const;
