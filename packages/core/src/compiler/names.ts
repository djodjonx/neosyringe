// Closed string unions: the only way a port operation names a kind, a flag or a fact. No raw number crosses the port.

/** The syntax kinds the analyzer tests today, spelled as the classic `ts.SyntaxKind` names them. */
export type SyntaxKindName =
  | 'ArrayLiteralExpression' | 'ArrowFunction' | 'AsExpression' | 'AsyncKeyword' | 'BinaryExpression' | 'BindingElement'
  | 'Block' | 'BreakStatement' | 'CallExpression' | 'ClassDeclaration' | 'ClassExpression' | 'ClassStaticBlockDeclaration' | 'ComputedPropertyName'
  | 'ConditionalExpression' | 'Constructor' | 'ConstructorType' | 'ContinueStatement' | 'DefaultKeyword' | 'ElementAccessExpression'
  | 'EndOfFileToken' | 'EnumDeclaration' | 'EnumMember' | 'ExportAssignment' | 'ExportDeclaration' | 'ExportKeyword'
  | 'ExportSpecifier' | 'ExpressionStatement' | 'ExpressionWithTypeArguments' | 'ExtendsKeyword' | 'FalseKeyword' | 'FunctionDeclaration'
  | 'FunctionExpression' | 'FunctionType' | 'GetAccessor' | 'HeritageClause' | 'Identifier' | 'ImplementsKeyword' | 'ImportClause'
  | 'ImportDeclaration' | 'ImportEqualsDeclaration' | 'ImportSpecifier' | 'ImportType' | 'InterfaceDeclaration' | 'JsxAttribute'
  | 'LabeledStatement' | 'LiteralType' | 'MappedType' | 'MethodDeclaration' | 'MethodSignature' | 'MinusMinusToken' | 'ModuleBlock' | 'ModuleDeclaration'
  | 'NamedExports' | 'NamedImports' | 'NamedTupleMember' | 'NamespaceExport' | 'NamespaceImport' | 'NoSubstitutionTemplateLiteral'
  | 'NonNullExpression' | 'NumericLiteral' | 'ObjectLiteralExpression' | 'OmittedExpression' | 'Parameter'
  | 'ParenthesizedExpression' | 'PlusPlusToken' | 'PostfixUnaryExpression' | 'PrefixUnaryExpression'
  | 'PropertyAccessExpression' | 'PropertyAssignment' | 'PropertyDeclaration' | 'PropertySignature' | 'QualifiedName'
  | 'SatisfiesExpression' | 'SetAccessor' | 'ShorthandPropertyAssignment' | 'SourceFile' | 'SpreadAssignment'
  | 'SpreadElement' | 'StringLiteral' | 'TaggedTemplateExpression' | 'TrueKeyword' | 'TypeAliasDeclaration' | 'TypeAssertionExpression'
  | 'TypeLiteral' | 'TypeQuery' | 'TypeReference' | 'VariableDeclaration' | 'VariableDeclarationList' | 'VariableStatement';

/** A set of kinds that is not one kind. */
export type NodeGroupName = 'BreakOrContinueStatement' | 'Expression' | 'StringLiteralLike';

/** `decorator` is true when the node has a decorator: the classic API keeps decorators out of its modifiers, the native one does not. */
export type ModifierName = 'abstract' | 'async' | 'decorator' | 'default' | 'export' | 'static';

/** A child that is one node. The name is the property the classic API reads. */
export type NodeRole =
  | 'argument' | 'argumentExpression' | 'body' | 'defaultType' | 'dotDotDotToken' | 'exportClause' | 'exprName' | 'expression' | 'importClause'
  | 'initializer' | 'left' | 'literal' | 'moduleSpecifier' | 'name' | 'namedBindings' | 'operand' | 'operatorToken' | 'propertyName'
  | 'qualifier' | 'questionToken' | 'right' | 'tag' | 'type' | 'typeName' | 'whenFalse' | 'whenTrue';

/** A child that is a list of nodes. Absent gives an empty list. */
export type NodeListRole =
  | 'arguments' | 'elements' | 'heritageClauses' | 'members' | 'modifiers' | 'parameters' | 'properties' | 'statements'
  | 'typeArguments' | 'typeParameters' | 'types';

export type NodeFact =
  | 'isAssignmentOperator' | 'isConst' | 'isDeclarationFile' | 'isExportEquals' | 'isExternalModule' | 'isTypeOnly';

export type SymbolFact = 'alias' | 'class' | 'enum' | 'enumMember' | 'namespaceModule' | 'value' | 'valueModule';

export type TypeFact =
  | 'any' | 'array' | 'bigint' | 'bigintLiteral' | 'boolean' | 'booleanLiteral' | 'conditional' | 'esSymbol' | 'index'
  | 'indexedAccess' | 'intersection' | 'never' | 'nonPrimitive' | 'null' | 'number' | 'numberLiteral' | 'string'
  | 'stringLiteral' | 'stringMapping' | 'substitution' | 'templateLiteral' | 'tuple' | 'typeParameter' | 'undefined'
  | 'union' | 'unknown' | 'void';

export type TupleElementName = 'optional' | 'required' | 'rest' | 'variadic';

export type SignatureKindName = 'call' | 'construct';
