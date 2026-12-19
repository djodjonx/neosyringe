import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { Generator } from '../../src/generator';
import type { AnalysisError, DependencyGraph, SourceOrigin } from '../../src/model/graph';

// An analysis error holds its position as plain data (`origin`, `line`, `character`). The generator builds the error it
// throws from those three, never from `node` and `sourceFile`: the test gives `node` and `sourceFile` a position of their
// own, so an error built from them cannot pass.

const COMPILER_FILE = '/compiler/elsewhere.ts';
const STAMPED: SourceOrigin = { file: '/project/src/container.ts', start: 120, length: 18 };

function errorOf(type: 'duplicate' | 'type-mismatch', message: string): AnalysisError {
  const sourceFile = ts.createSourceFile(COMPILER_FILE, 'const a = 1;\n  const b = 2;\n', ts.ScriptTarget.ES2022, true);
  const node = sourceFile.statements[1];
  if (node === undefined) throw new Error('the fixture holds two statements');
  return { type, message, node, sourceFile, origin: STAMPED, line: 7, character: 3 };
}

function graphWith(error: AnalysisError): DependencyGraph {
  return { containerId: 'C', nodes: new Map(), roots: [], errors: [error] };
}

interface Positioned extends Error {
  origin?: SourceOrigin;
  line?: number;
  character?: number;
}

function thrownBy(graph: DependencyGraph): Positioned {
  try {
    new Generator(graph);
  } catch (error) {
    if (error instanceof Error) return error;
    throw error;
  }
  throw new Error('the generator did not throw');
}

describe('registration errors of a plain graph', () => {
  it('duplicate error carries origin and position', () => {
    const error = thrownBy(graphWith(errorOf('duplicate', "Duplicate registration: 'Logger' is already registered.")));
    expect(error.name).toBe('DuplicateRegistrationError');
    expect(error.message).toBe("Duplicate registration: 'Logger' is already registered.");
    expect(error.origin?.file).toBe(STAMPED.file);
    expect(error.origin).toEqual(STAMPED);
    expect(error.line).toBe(7);
    expect(error.character).toBe(3);
    // The old shape is gone: the file is read from `origin`, and the end offset is `origin.start + origin.length`.
    expect(error).not.toHaveProperty('fileName');
    expect(error).not.toHaveProperty('endOffset');
  });

  it('type-mismatch error carries origin and position', () => {
    const error = thrownBy(graphWith(errorOf('type-mismatch', "Type mismatch: 'Impl' does not implement 'IRepo'.")));
    expect(error.name).toBe('TypeMismatchError');
    expect(error.message).toBe("Type mismatch: 'Impl' does not implement 'IRepo'.");
    expect(error.origin?.file).toBe(STAMPED.file);
    expect(error.origin).toEqual(STAMPED);
    expect(error.line).toBe(7);
    expect(error.character).toBe(3);
    expect(error).not.toHaveProperty('fileName');
    expect(error).not.toHaveProperty('endOffset');
  });
});
