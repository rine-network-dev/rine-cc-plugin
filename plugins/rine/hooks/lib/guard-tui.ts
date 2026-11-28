import { isRineWord } from './shell-words'

/** The program's own options that take a value; any other leading option stands alone. */
const OPTIONS_WITH_VALUE = new Set(['--profile', '--as'])
/** Options after which the program prints text and exits, so no subcommand runs. */
const OPTIONS_THAT_EXIT = new Set(['--help', '-h', '--version', '-V'])

/** Whether the words after the CLI word reach the `tui` subcommand past the program's own options. */
function reachesTui(words: readonly string[]): boolean {
  let at = 1
  while (words[at]?.startsWith('-')) {
    const option = words[at] as string
    if (OPTIONS_THAT_EXIT.has(option)) return false
    at += OPTIONS_WITH_VALUE.has(option) ? 2 : 1
  }
  return words[at] === 'tui'
}

/**
 * Whether a command of the line is the rine CLI's `tui` (`--feed` included): the CLI word leads it and `tui` follows. A sentence that only mentions
 * the words (`echo rine tui`, a commit message) passes. This is a tripwire on the plain spelling, so a model does not run the org view by accident: a
 * wrapper (`sudo`, `env`, `npx`), a variable or a script that names the command is not read.
 */
export const runsOrgView = (lines: readonly (readonly string[])[]): boolean => lines.some((words) => isRineWord(words[0] ?? '') && reachesTui(words))
