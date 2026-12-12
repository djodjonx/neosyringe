/**
 * The code the home shows: the region body of `examples/getting-started/container.ts`, the code lines of region `main` of `main.ts`.
 * tests/ci/home-page.test.ts compares both with those files, so an edit of the example fails the test until this file follows.
 * `containerCode` has no `// container.ts` line: the file name is the header of the pane, and line 9 is the ILogger registration.
 * `mainCode` is the five code lines of region `main`, in the order of the file: no file name line (the header says it), no comment
 * line (one of them holds a check mark, and the home shows no emoji), no blank line. The region itself stays as the README pins it.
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
  "import { container } from './container';",
  "import { UserService } from './services/user.service';",
  'const userService = container.resolve(UserService);',
  "const user = userService.createUser('John Doe');",
  "console.log(user); // { id: 'xxx-xxx', name: 'John Doe' }",
  '',
].join('\n')

/** The 1-based line of `containerCode` that the demo marks, and that the editor view shows deleted. */
export const MARKED_LINE = 9
