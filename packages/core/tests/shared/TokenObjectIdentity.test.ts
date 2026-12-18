import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer';
import { TokenResolverService } from '../../src/analyzer/shared/TokenResolverService';
import type { AnalysisError, DependencyGraph } from '../../src/analyzer/types';
import { Generator } from '../../src/generator';
import { fixturePath, type Files, tokenObjectProgram } from '../helpers/tokenObjectProgram';
import { analysisContext } from '../helpers/analysisContext';

const HEAD = `
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { ConsoleLogger, SqlRepo, Db, type ILogger, type IRepo } from './shared';
`;

const TOKENS_AS_CONST = `
export const TOKENS = {
  Logger: useInterface<ILogger>(),
  Repo: useInterface<IRepo>(),
} as const;
`;

/** A container with a logger and a repo registered through the expressions `logger` and `repo`. */
function container(logger: string, repo: string): string {
  return `
export const c = defineBuilderConfig({
  name: 'A',
  injections: [
    { token: ${logger}, provider: ConsoleLogger },
    { token: ${repo}, provider: SqlRepo },
  ],
});
`;
}

interface Shape {
  /** Free-form name of the shape, in the failure message. */
  name: string;
  files: Files;
  logger: string;
  repo: string;
  /** `own`: each member gets the id of its own `useInterface<T>()`. `refused`: NEO_TOKEN_UNSUPPORTED, no id. */
  verdict: 'own' | 'refused';
}

const SHAPES: Shape[] = [
  {
    name: 'object imported from a file',
    files: { 'tokens.ts': `import { useInterface } from '@djodjonx/neosyringe';\nimport type { ILogger, IRepo } from './shared';\n${TOKENS_AS_CONST}`, 'main.ts': `${HEAD}import { TOKENS } from './tokens';\n${container('TOKENS.Logger', 'TOKENS.Repo')}` },
    logger: 'TOKENS.Logger',
    repo: 'TOKENS.Repo',
    verdict: 'own',
  },
  {
    name: 'namespace member',
    files: {
      'tokens.ts': `import { useInterface } from '@djodjonx/neosyringe';\nimport type { ILogger, IRepo } from './shared';\nexport const Logger = useInterface<ILogger>();\nexport const Repo = useInterface<IRepo>();\n`,
      'main.ts': `${HEAD}import * as T from './tokens';\n${container('T.Logger', 'T.Repo')}`,
    },
    logger: 'T.Logger',
    repo: 'T.Repo',
    verdict: 'own',
  },
  {
    name: 'satisfies',
    files: { 'main.ts': `${HEAD}\nconst TOKENS = { Logger: useInterface<ILogger>(), Repo: useInterface<IRepo>() } satisfies Record<string, unknown>;\n${container('TOKENS.Logger', 'TOKENS.Repo')}` },
    logger: 'TOKENS.Logger',
    repo: 'TOKENS.Repo',
    verdict: 'own',
  },
  {
    name: 'nested object',
    files: { 'main.ts': `${HEAD}\nconst TOKENS = { a: { Logger: useInterface<ILogger>(), Repo: useInterface<IRepo>() } } as const;\n${container('TOKENS.a.Logger', 'TOKENS.a.Repo')}` },
    logger: 'TOKENS.a.Logger',
    repo: 'TOKENS.a.Repo',
    verdict: 'own',
  },
  {
    name: 'default import',
    files: {
      'tokens.ts': `import { useInterface } from '@djodjonx/neosyringe';\nimport type { ILogger, IRepo } from './shared';\nconst TOKENS = { Logger: useInterface<ILogger>(), Repo: useInterface<IRepo>() } as const;\nexport default TOKENS;\n`,
      'main.ts': `${HEAD}import TOKENS from './tokens';\n${container('TOKENS.Logger', 'TOKENS.Repo')}`,
    },
    logger: 'TOKENS.Logger',
    repo: 'TOKENS.Repo',
    verdict: 'own',
  },
  {
    name: 'const copy',
    files: { 'main.ts': `${HEAD}${TOKENS_AS_CONST}\nconst LOGGER = TOKENS.Logger;\nconst REPO = TOKENS.Repo;\n${container('LOGGER', 'REPO')}` },
    logger: 'LOGGER',
    repo: 'REPO',
    verdict: 'own',
  },
  {
    name: 'element access with a string literal',
    files: { 'main.ts': `${HEAD}${TOKENS_AS_CONST}\n${container("TOKENS['Logger']", "TOKENS['Repo']")}` },
    logger: "TOKENS['Logger']",
    repo: "TOKENS['Repo']",
    verdict: 'own',
  },
  {
    name: 'destructuring',
    files: { 'main.ts': `${HEAD}${TOKENS_AS_CONST}\nconst { Logger, Repo } = TOKENS;\n${container('Logger', 'Repo')}` },
    logger: 'Logger',
    repo: 'Repo',
    verdict: 'refused',
  },
  {
    name: 'static class member',
    files: { 'main.ts': `${HEAD}\nclass Tokens { static Logger = useInterface<ILogger>(); static Repo = useInterface<IRepo>(); }\n${container('Tokens.Logger', 'Tokens.Repo')}` },
    logger: 'Tokens.Logger',
    repo: 'Tokens.Repo',
    verdict: 'refused',
  },
  {
    name: 'empty object read by a cast',
    files: { 'main.ts': `${HEAD}\nconst TOKENS = {};\n${container('(TOKENS as any).Logger', '(TOKENS as any).Repo')}` },
    logger: '(TOKENS as any).Logger',
    repo: '(TOKENS as any).Repo',
    verdict: 'refused',
  },
  {
    // The spread comes after the member: at run time TOKENS.Logger holds the IRepo token, so no id can be promised.
    name: 'member overwritten by a later spread',
    files: {
      'main.ts': `${HEAD}\nconst BASE = { Logger: useInterface<IRepo>(), Repo: useInterface<ILogger>() } as const;\nconst TOKENS = { Logger: useInterface<ILogger>(), Repo: useInterface<IRepo>(), ...BASE } as const;\n${container('TOKENS.Logger', 'TOKENS.Repo')}`,
    },
    logger: 'TOKENS.Logger',
    repo: 'TOKENS.Repo',
    verdict: 'refused',
  },
  {
    // A spread before the member changes nothing: the member written after it wins, as it does at run time.
    name: 'member written after a spread',
    files: {
      'main.ts': `${HEAD}\nconst BASE = { Logger: useInterface<IRepo>(), Repo: useInterface<ILogger>() } as const;\nconst TOKENS = { ...BASE, Logger: useInterface<ILogger>(), Repo: useInterface<IRepo>() } as const;\n${container('TOKENS.Logger', 'TOKENS.Repo')}`,
    },
    logger: 'TOKENS.Logger',
    repo: 'TOKENS.Repo',
    verdict: 'own',
  },
  {
    // A cast over a real token object is followed: the cast changes the type, not the value.
    name: 'cast over a token object',
    files: { 'main.ts': `${HEAD}${TOKENS_AS_CONST}\n${container('(TOKENS as any).Logger', '(TOKENS as any).Repo')}` },
    logger: '(TOKENS as any).Logger',
    repo: '(TOKENS as any).Repo',
    verdict: 'own',
  },
];

interface Read {
  graphs: DependencyGraph[];
  errors: AnalysisError[];
  program: ts.Program;
}

function read(files: Files): Read {
  const program = tokenObjectProgram(files);
  const analyzer = new Analyzer(program, analysisContext());
  return { graphs: analyzer.extractAll(), errors: analyzer.extractAllErrors(), program };
}

const unsupported = (errors: readonly AnalysisError[]): AnalysisError[] => errors.filter((error) => error.code === 'NEO_TOKEN_UNSUPPORTED');
const idsOf = (graphs: readonly DependencyGraph[]): string[] => graphs.flatMap((graph) => [...graph.nodes.keys()]);

/** The generated module of one graph. */
function generated(graph: DependencyGraph): string {
  return new Generator(graph).generate();
}

describe('A token read from an object keeps the identity of its own useInterface call', () => {
  it('each member of an as const object has its own id', () => {
    const { graphs, errors } = read({ 'main.ts': `${HEAD}${TOKENS_AS_CONST}\n${container('TOKENS.Logger', 'TOKENS.Repo')}` });

    expect(errors.map((error) => error.message)).toEqual([]);
    const ids = idsOf(graphs).sort();
    expect(ids).toHaveLength(2);
    expect(ids[0]).toMatch(/^ILogger_[0-9a-f]+$/);
    expect(ids[1]).toMatch(/^IRepo_[0-9a-f]+$/);
    // The runtime key of an interface token is its id as a string, never a bare identifier.
    const code = generated(graphs[0] as DependencyGraph);
    for (const id of ids) expect(code).toContain(JSON.stringify(id));
  });

  it('shape verdict: own id or NEO_TOKEN_UNSUPPORTED', () => {
    for (const shape of SHAPES) {
      const { graphs, errors } = read(shape.files);
      const ids = idsOf(graphs).sort();
      if (shape.verdict === 'own') {
        expect(errors.map((error) => error.message), `${shape.name}: errors`).toEqual([]);
        expect(ids.length, `${shape.name}: ids`).toBe(2);
        expect(ids[0], `${shape.name}: logger`).toMatch(/^ILogger_/);
        expect(ids[1], `${shape.name}: repo`).toMatch(/^IRepo_/);
      } else {
        const refused = unsupported(errors);
        expect(refused.length, `${shape.name}: refused`).toBeGreaterThan(0);
        expect(refused.every((error) => error.message.startsWith('NEO_TOKEN_UNSUPPORTED')), `${shape.name}: code`).toBe(true);
        // Never one id for two interfaces: a refused shape gives no registration under a shared id.
        expect(new Set(ids).size, `${shape.name}: ids`).toBe(ids.length);
        expect(ids.some((id) => id.startsWith('InterfaceToken')), `${shape.name}: class-value id`).toBe(false);
      }
    }
  });

  it('the three resolver instances give one verdict', () => {
    for (const shape of SHAPES) {
      const program = tokenObjectProgram(shape.files);
      const checker = program.getTypeChecker();
      const main = program.getSourceFile(fixturePath('main.ts')) as ts.SourceFile;
      const tokens: ts.Expression[] = [];
      const visit = (node: ts.Node): void => {
        if (ts.isPropertyAssignment(node) && node.name.getText() === 'token') tokens.push(node.initializer);
        ts.forEachChild(node, visit);
      };
      visit(main);
      expect(tokens.length, `${shape.name}: registrations`).toBe(2);

      const verdict = (service: TokenResolverService, node: ts.Expression): string => {
        try {
          return `id:${service.resolveTokenId(node)}`;
        } catch (error) {
          return `error:${(error as Error).message}`;
        }
      };
      // Three instances of the three call paths (snapshot, use-site collector, use-site rewrite), asked in different orders.
      const snapshot = new TokenResolverService(checker, process.cwd());
      const collector = new TokenResolverService(checker, process.cwd());
      const rewrite = new TokenResolverService(checker, process.cwd());
      const [logger, repo] = tokens as [ts.Expression, ts.Expression];
      const fromSnapshot = [verdict(snapshot, logger), verdict(snapshot, repo)];
      const fromCollector = [verdict(collector, repo), verdict(collector, logger)].reverse();
      const fromRewrite = [verdict(rewrite, logger), verdict(rewrite, repo)];

      expect(fromCollector, `${shape.name}: collector`).toEqual(fromSnapshot);
      expect(fromRewrite, `${shape.name}: rewrite`).toEqual(fromSnapshot);
      if (shape.verdict === 'own') {
        expect(fromSnapshot[0], `${shape.name}: logger`).toMatch(/^id:ILogger_/);
        expect(fromSnapshot[1], `${shape.name}: repo`).toMatch(/^id:IRepo_/);
      } else {
        expect(fromSnapshot.every((text) => text.startsWith('error:NEO_TOKEN_UNSUPPORTED')), `${shape.name}: refused`).toBe(true);
      }
    }
  });

  // Guards, green on the base: a class token read from an `as const` object, and a direct const, keep their id and key.
  it('TOKENS.Db keeps its id and key', () => {
    const viaObject = read({ 'main.ts': `${HEAD}\nconst TOKENS = { Db } as const;\nexport const c = defineBuilderConfig({ name: 'A', injections: [{ token: TOKENS.Db }] });\n` });
    const direct = read({ 'main.ts': `${HEAD}\nexport const c = defineBuilderConfig({ name: 'A', injections: [{ token: Db }] });\n` });

    expect(viaObject.errors).toEqual([]);
    expect(idsOf(viaObject.graphs)).toHaveLength(1);
    expect(idsOf(viaObject.graphs)).toEqual(idsOf(direct.graphs));
    expect(idsOf(viaObject.graphs)[0]).toMatch(/^Db_[0-9a-f]+$/);
    // The key of a class token is the class itself (a reference to Db), and the whole module is the one a direct read gives.
    const code = generated(viaObject.graphs[0] as DependencyGraph);
    expect(code).toMatch(/Import_\d+\.Db\b/);
    // Only the module the class is imported from differs: the token is read through main.ts here, shared.ts there.
    const normal = (text: string): string => text.replace(/\.\/tests\/\.token-object\/(main|shared)\.ts/g, '<module>');
    expect(normal(code)).toBe(normal(generated(direct.graphs[0] as DependencyGraph)));
  });

  it('a direct const useInterface keeps its id and key', () => {
    const { graphs, errors } = read({
      'main.ts': `${HEAD}\nconst LOGGER = useInterface<ILogger>();\nexport const c = defineBuilderConfig({ name: 'A', injections: [{ token: LOGGER, provider: ConsoleLogger }] });\n`,
    });

    expect(errors).toEqual([]);
    const ids = idsOf(graphs);
    expect(ids).toHaveLength(1);
    expect(ids[0]).toMatch(/^ILogger_[0-9a-f]+$/);
    expect(generated(graphs[0] as DependencyGraph)).toContain(JSON.stringify(ids[0]));
  });
});
