import { describe, it, expect, vi } from 'vitest';
import { TokenResolverService } from '../../src/analyzer/shared/TokenResolverService';
import type { ILogger } from '../../src/analyzer/shared';
import * as ts from 'typescript';

describe('TokenResolverService', () => {

  /**
   * Helper to create a TypeScript program and checker from source code
   */
  function createProgramFromSource(sourceCode: string, fileName = 'test.ts') {
    const compilerHost = ts.createCompilerHost({});
    const originalGetSourceFile = compilerHost.getSourceFile;

    compilerHost.getSourceFile = (name, languageVersion) => {
      if (name === fileName) {
        return ts.createSourceFile(name, sourceCode, languageVersion, true);
      }
      return originalGetSourceFile.call(compilerHost, name, languageVersion);
    };

    const program = ts.createProgram([fileName], {}, compilerHost);
    const sourceFile = program.getSourceFile(fileName)!;
    const checker = program.getTypeChecker();

    return { program, sourceFile, checker };
  }

  /**
   * Helper to find a node by predicate
   */
  function findNode<T extends ts.Node>(
    sourceFile: ts.SourceFile,
    predicate: (node: ts.Node) => node is T
  ): T | undefined {
    let result: T | undefined;

    function visit(node: ts.Node) {
      if (result) return;
      if (predicate(node)) {
        result = node;
        return;
      }
      ts.forEachChild(node, visit);
    }

    visit(sourceFile);
    return result;
  }

  describe('isUseInterfaceCall', () => {
    it('should identify useInterface call', () => {
      const sourceCode = `import { useInterface } from '@djodjonx/neosyringe';
const token = useInterface<ILogger>();`;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);

      const callExpr = findNode(sourceFile, ts.isCallExpression);
      expect(new TokenResolverService(testChecker, process.cwd()).isUseInterfaceCall(callExpr)).toBe(true);
    });

    it('should return false for non-useInterface calls', () => {
      const sourceCode = `const token = someOtherCall<ILogger>();`;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);

      const callExpr = findNode(sourceFile, ts.isCallExpression);
      expect(new TokenResolverService(testChecker, process.cwd()).isUseInterfaceCall(callExpr)).toBe(false);
    });

    it('should return false for undefined', () => {
      const { checker: testChecker } = createProgramFromSource('');
      const testService = new TokenResolverService(testChecker, process.cwd());
      expect(testService.isUseInterfaceCall(undefined)).toBe(false);
    });
  });

  describe('isUsePropertyCall', () => {
    it('should identify useProperty call', () => {
      const sourceCode = `import { useProperty } from '@djodjonx/neosyringe';
const token = useProperty<string>(MyClass, 'prop');`;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const callExpr = findNode(sourceFile, ts.isCallExpression);
      expect(testService.isUsePropertyCall(callExpr)).toBe(true);
    });

    it('should return false for non-useProperty calls', () => {
      const sourceCode = `import { useInterface } from '@djodjonx/neosyringe';
const token = useInterface<ILogger>();`;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const callExpr = findNode(sourceFile, ts.isCallExpression);
      expect(testService.isUsePropertyCall(callExpr)).toBe(false);
    });
  });

  describe('extractInterfaceTokenId', () => {
    it('should extract token ID from useInterface call', () => {
      const sourceCode = `
        import { useInterface } from '@djodjonx/neosyringe';
        interface ILogger { }
        const token = useInterface<ILogger>();
      `;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const callExpr = findNode(sourceFile, ts.isCallExpression);
      if (callExpr) {
        const tokenId = testService.extractInterfaceTokenId(callExpr);
        expect(tokenId).toMatch(/^ILogger_[0-9a-f]{8}$/);
      } else {
        throw new Error('Call expression not found');
      }
    });

    it('should throw error if type argument is missing', () => {
      const sourceCode = `import { useInterface } from '@djodjonx/neosyringe';
const token = useInterface();`;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const callExpr = findNode(sourceFile, ts.isCallExpression);
      if (callExpr) {
        expect(() => testService.extractInterfaceTokenId(callExpr)).toThrow(
          'useInterface() must have a type argument'
        );
      }
    });
  });

  describe('extractPropertyTokenId', () => {
    it('should extract token ID from useProperty call', () => {
      const sourceCode = `import { useProperty } from '@djodjonx/neosyringe';
class DatabaseService {}
const token = useProperty<string>(DatabaseService, 'connectionString');`;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const callExpr = findNode(sourceFile, ts.isCallExpression);
      if (callExpr) {
        const tokenId = testService.extractPropertyTokenId(callExpr);
        expect(tokenId).toMatch(/^PropertyToken:DatabaseService\.connectionString_[0-9a-f]{8}$/);
      }
    });

    it('should throw error if arguments are missing', () => {
      const sourceCode = `import { useProperty } from '@djodjonx/neosyringe';
const token = useProperty<string>();`;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const callExpr = findNode(sourceFile, ts.isCallExpression);
      if (callExpr) {
        expect(() => testService.extractPropertyTokenId(callExpr)).toThrow(
          'useProperty requires two arguments'
        );
      }
    });

    it('should throw error if first argument is not identifier', () => {
      const sourceCode = `import { useProperty } from '@djodjonx/neosyringe';
const token = useProperty<string>("notIdentifier", 'prop');`;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const callExpr = findNode(sourceFile, ts.isCallExpression);
      if (callExpr) {
        expect(() => testService.extractPropertyTokenId(callExpr)).toThrow(
          'useProperty first argument must be a class identifier'
        );
      }
    });
  });

  describe('resolveToInitializer', () => {
    it('should return call expression as-is', () => {
      const sourceCode = `import { useInterface } from '@djodjonx/neosyringe';
const token = useInterface<ILogger>();`;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const callExpr = findNode(sourceFile, ts.isCallExpression);
      if (callExpr) {
        const resolved = testService.resolveToInitializer(callExpr);
        expect(resolved).toBe(callExpr);
      }
    });

    it('should resolve identifier to its initializer', () => {
      const sourceCode = `
        import { useInterface } from '@djodjonx/neosyringe';
        const myToken = useInterface<ILogger>();
        const token = myToken;
      `;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      // Find the second identifier (myToken in assignment)
      let secondIdentifier: ts.Identifier | undefined;
      let count = 0;
      ts.forEachChild(sourceFile, (node) => {
        if (ts.isVariableStatement(node)) {
          ts.forEachChild(node.declarationList, (decl) => {
            if (ts.isVariableDeclaration(decl)) {
              count++;
              if (count === 2 && ts.isIdentifier(decl.initializer!)) {
                secondIdentifier = decl.initializer as ts.Identifier;
              }
            }
          });
        }
      });

      if (secondIdentifier) {
        const resolved = testService.resolveToInitializer(secondIdentifier);
        expect(resolved).toBeDefined();
        expect(ts.isCallExpression(resolved!)).toBe(true);
      }
    });

    it('should unwrap type assertions', () => {
      const sourceCode = `import { useInterface } from '@djodjonx/neosyringe';
const token = useInterface<ILogger>() as any;`;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const asExpr = findNode(sourceFile, ts.isAsExpression);
      if (asExpr) {
        const resolved = testService.resolveToInitializer(asExpr);
        expect(resolved).toBeDefined();
        expect(ts.isCallExpression(resolved!)).toBe(true);
      }
    });

    it('should unwrap parenthesized expressions', () => {
      const sourceCode = `import { useInterface } from '@djodjonx/neosyringe';
const token = (useInterface<ILogger>());`;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const parenExpr = findNode(sourceFile, ts.isParenthesizedExpression);
      if (parenExpr) {
        const resolved = testService.resolveToInitializer(parenExpr);
        expect(resolved).toBeDefined();
        expect(ts.isCallExpression(resolved!)).toBe(true);
      }
    });
  });

  describe('getTypeId', () => {
    it('should generate type ID for named type', () => {
      const sourceCode = `
        interface ILogger { }
        const x: ILogger = null as any;
      `;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      // Find the type annotation
      const varDecl = findNode(sourceFile, ts.isVariableDeclaration);
      if (varDecl && varDecl.type) {
        const type = testChecker.getTypeFromTypeNode(varDecl.type);
        const typeId = testService.getTypeId(type);
        expect(typeId).toMatch(/^ILogger_[0-9a-f]{8}$/);
      }
    });

    it('should reject anonymous object types', () => {
      const sourceCode = `const x: { log: () => void } = null as any;`;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const varDecl = findNode(sourceFile, ts.isVariableDeclaration);
      if (varDecl && varDecl.type) {
        const type = testChecker.getTypeFromTypeNode(varDecl.type);
        expect(() => testService.getTypeId(type)).toThrow('NEO_TOKEN_UNSUPPORTED: anonymous-object');
      }
    });

    it('should handle internal property names', () => {
      const sourceCode = `type BrandedType = { __type: string, __brand: 'test' };`;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const typeAlias = findNode(sourceFile, ts.isTypeAliasDeclaration);
      if (typeAlias) {
        const type = testChecker.getTypeAtLocation(typeAlias);
        const typeId = testService.getTypeId(type);
        // Should not return __type or __brand
        expect(typeId).not.toBe('__type');
        expect(typeId).not.toBe('__brand');
      }
    });
  });

  describe('resolveTokenId', () => {
    it('should resolve useInterface call', () => {
      const sourceCode = `
        import { useInterface } from '@djodjonx/neosyringe';
        interface ILogger { }
        const token = useInterface<ILogger>();
      `;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const callExpr = findNode(sourceFile, ts.isCallExpression);
      if (callExpr) {
        const tokenId = testService.resolveTokenId(callExpr);
        expect(tokenId).toMatch(/^ILogger_[0-9a-f]{8}$/);
      }
    });

    it('should resolve useProperty call', () => {
      const sourceCode = `import { useProperty } from '@djodjonx/neosyringe';
class MyClass {}
const token = useProperty<string>(MyClass, 'prop');`;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const callExpr = findNode(sourceFile, ts.isCallExpression);
      if (callExpr) {
        const tokenId = testService.resolveTokenId(callExpr);
        expect(tokenId).toMatch(/^PropertyToken:MyClass\.prop_[0-9a-f]{8}$/);
      }
    });

    it('should resolve class reference', () => {
      const sourceCode = `
        class MyService { }
        const token = MyService;
      `;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      // Find the identifier in the second statement
      let identifier: ts.Identifier | undefined;
      ts.forEachChild(sourceFile, (node) => {
        if (ts.isVariableStatement(node)) {
          ts.forEachChild(node.declarationList, (decl) => {
            if (ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.initializer!)) {
              identifier = decl.initializer as ts.Identifier;
            }
          });
        }
      });

      if (identifier) {
        const tokenId = testService.resolveTokenId(identifier);
        expect(tokenId).toMatch(/^MyService_[0-9a-f]{8}$/);
      }
    });
  });

  describe('getHashedTokenIdFromType', () => {
    it('produces the same token ID as getTypeId for a named interface', () => {
      // The two methods must be identical — if they diverge, validators (e.g.
      // MissingDependencyValidator, CycleValidator) can produce false-positive
      // "missing dependency" errors for type aliases.
      const sourceCode = `
        interface ILogger { log(msg: string): void; }
        const x: ILogger = null as any;
      `;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const varDecl = findNode(sourceFile, ts.isVariableDeclaration);
      if (!varDecl || !varDecl.type) throw new Error('Variable declaration not found');

      const type = testChecker.getTypeFromTypeNode(varDecl.type);
      expect(testService.getHashedTokenIdFromType(type)).toBe(testService.getTypeId(type));
    });

    it('produces the same token ID as getTypeId for a type alias', () => {
      // Type aliases use type.aliasSymbol, not type.getSymbol(). The old implementation
      // of getHashedTokenIdFromType only checked type.getSymbol(), causing it to diverge
      // from getTypeId for type aliases — this test guards against that regression.
      const sourceCode = `
        interface IService { run(): void; }
        type ServiceAlias = IService;
        const x: ServiceAlias = null as any;
      `;
      const { sourceFile, checker: testChecker } = createProgramFromSource(sourceCode);
      const testService = new TokenResolverService(testChecker, process.cwd());

      const varDecl = findNode(sourceFile, ts.isVariableDeclaration);
      if (!varDecl || !varDecl.type) throw new Error('Variable declaration not found');

      const type = testChecker.getTypeFromTypeNode(varDecl.type);
      expect(testService.getHashedTokenIdFromType(type)).toBe(testService.getTypeId(type));
    });
  });

  describe('resolveSymbol', () => {
    it('should call logger.warn when alias chain exceeds 20 hops', () => {
      const { checker: testChecker } = createProgramFromSource('');
      const mockLogger: ILogger = { warn: vi.fn() };
      const testService = new TokenResolverService(testChecker, process.cwd(), mockLogger);

      // Create a mock symbol that always returns itself as an alias
      const mockSymbol = {
        flags: ts.SymbolFlags.Alias,
        getName: () => 'DeepAliasSymbol',
      } as unknown as ts.Symbol;

      // Mock the checker to return the same symbol as its alias (creates infinite loop)
      const mockChecker = {
        getAliasedSymbol: vi.fn(() => mockSymbol),
      } as unknown as ts.TypeChecker;

      const serviceWithMockChecker = new TokenResolverService(mockChecker, process.cwd(), mockLogger);
      const result = serviceWithMockChecker.resolveSymbol(mockSymbol);

      // Should have called warn
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining('[NeoSyringe] resolveSymbol: alias chain exceeded 20 hops')
      );

      // Should return the symbol even though depth limit was hit
      expect(result).toBe(mockSymbol);
    });
  });
});
