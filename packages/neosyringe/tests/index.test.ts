import { describe, it, expect } from 'vitest';
import { defineBuilderConfig, useInterface } from '../src/index';

// Mocks for type checking tests
interface ILogger {
  log(msg: string): void;
}

class UserService {
  constructor(private logger: ILogger) {}
}

describe('NeoSyringe Core API', () => {
  it('should throw at runtime when defineBuilderConfig is called without plugin', () => {
    expect(() => defineBuilderConfig({
      injections: [
        { token: UserService }
      ]
    })).toThrowError(/NeoSyringe: defineBuilderConfig\(\) called at runtime/);
  });

  it('names every supported route in the runtime error', () => {
    let message = '';
    try {
      defineBuilderConfig({ injections: [{ token: UserService }] });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toMatch(/^NeoSyringe: defineBuilderConfig\(\) called at runtime\. /);
    const routes = [
      'Vite', 'Rollup', 'Rolldown', 'webpack', 'Rspack', 'esbuild', 'Bun', 'Deno',
      'Node.js without a build', 'tsc with ts-patch',
    ];
    expect(routes.filter((route) => !message.includes(route))).toEqual([]);
  });

  it('should export useInterface function', () => {
    expect(useInterface).toBeDefined();
    expect(typeof useInterface).toBe('function');
  });

  it('should throw at runtime when useInterface is called without plugin', () => {
    expect(() => useInterface<ILogger>()).toThrowError(/NeoSyringe: useInterface<T>\(\) called at runtime/);
  });
});

