/**
 * The editor view of the home: `container.ts` with the ILogger registration (line 9) removed, and what `neosyringe-check`
 * reports on exactly that text. tests/ci/home-page.test.ts runs the analyzer on `editorFile` and compares every field,
 * so the card never shows a message the analyzer does not give.
 */
import { containerCode, MARKED_LINE } from './code'

const lines = containerCode.split('\n')

/** The shown `container.ts`, line 9 removed (not blanked). */
export const editorFile = [...lines.slice(0, MARKED_LINE - 1), ...lines.slice(MARKED_LINE)].join('\n')

/** The analyzer's diagnostic: 11:7 is `token: UserService`. `code` and `message` are printed as `[NeoSyringe] <code>: <message>`. */
export const diagnostic = {
  code: 'NEO_MISSING_PROVIDER',
  line: 11,
  column: 7,
  message: "Missing injection: 'ILogger' required by 'UserService' is not registered in this builder nor its parents/extends",
  chain: ['UserService', 'ILogger'],
  fix: "Register 'ILogger' in the same container as 'UserService', in a parent container (useContainer) or in an extended partial.",
}

/** The words the squiggle covers on the diagnostic line: from column 7, `token: UserService`. */
export const SQUIGGLE = 'token: UserService'
