/**
 * The code the home shows: the region bodies of `examples/getting-started/container.ts` and `main.ts`.
 * tests/ci/home-page.test.ts compares both with those files, so an edit of the example fails the test until this file follows.
 * `containerCode` has no `// container.ts` line: the file name is the header of the pane, and line 9 is the ILogger registration.
 * The check mark of the `main.ts` comment is written as an escape, so no emoji sits in the source of the home.
 */

export const containerCode = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  "import { type ILogger, ConsoleLogger } from './services/logger';",
  "import { UserService } from './services/user.service';",
  '',
  'export const container = defineBuilderConfig({',
  "  name: 'AppContainer',",
  '  injections: [',
  '    // Bind interface to implementation',
  '    { token: useInterface<ILogger>(), provider: ConsoleLogger },',
  '',
  '    // Autowire class (dependencies resolved automatically)',
  '    { token: UserService }',
  '  ]',
  '});',
  '',
].join('\n')

export const mainCode = [
  '// main.ts',
  "import { container } from './container';",
  "import { UserService } from './services/user.service';",
  '',
  '// Resolve with full type safety - no type assertions!',
  'const userService = container.resolve(UserService);',
  '// Type: UserService \u2705 (automatically inferred)',
  '',
  "const user = userService.createUser('John Doe');",
  '// Full auto-completion available!',
  '',
  "console.log(user); // { id: 'xxx-xxx', name: 'John Doe' }",
  '',
].join('\n')

/** The 1-based line of `containerCode` that the demo marks, and that the editor view shows deleted. */
export const MARKED_LINE = 9
