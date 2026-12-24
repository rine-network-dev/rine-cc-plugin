import { isRineWord } from './shell-words'

/** The program's own options that take a value; any other leading option stands alone. */
const OPTIONS_WITH_VALUE = new Set(['--profile', '--as'])
/** Options after which the program prints text and exits, so no subcommand runs. */
const OPTIONS_THAT_EXIT = new Set(['--help', '-h', '--version', '-V'])

/** A leading `NAME=value` word, which sets a variable for the command that follows. */
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/
/** The programs that run the words after them, each with its options that take a value; any other leading option stands alone. */
const WRAPPERS: Readonly<Record<string, ReadonlySet<string>>> = {
  env: new Set(['-u', '--unset', '-C', '--chdir']),
  command: new Set(),
  sudo: new Set(['-u', '-g', '-h', '-p', '-C', '-D', '-R', '-T', '-U']),
  npx: new Set(['-p', '--package']),
  node: new Set(['-r', '--require', '--import'])
}

/** The words from the command that a wrapper line runs: leading `NAME=value` words and `env`, `command`, `sudo`, `npx` and `node` (with their options) are skipped, so `sudo -u bob rine x` reads as `rine x`. */
export function unwrapped(words: readonly string[]): readonly string[] {
  let at = 0
  for (;;) {
    const word = words[at] ?? ''
    const takesValue = WRAPPERS[word]
    if (takesValue === undefined && !ENV_ASSIGNMENT.test(word)) return words.slice(at)
    at++
    if (takesValue === undefined) continue
    while (words[at]?.startsWith('-')) at += takesValue.has(words[at] as string) ? 2 : 1
  }
}

/** Where the subcommand of a CLI command stands in its words: past the program's own options, or `undefined` when an option makes the program print and exit. */
function subcommandAt(words: readonly string[]): number | undefined {
  let at = 1
  while (words[at]?.startsWith('-')) {
    const option = words[at] as string
    if (OPTIONS_THAT_EXIT.has(option)) return undefined
    at += OPTIONS_WITH_VALUE.has(option) ? 2 : 1
  }
  return at
}

/** The words after the subcommand `name` of a command that leads with the CLI word, or `undefined` when the command runs another subcommand. */
export function argsOfSubcommand(line: readonly string[], name: string): readonly string[] | undefined {
  const words = unwrapped(line)
  if (!isRineWord(words[0] ?? '')) return undefined
  const at = subcommandAt(words)
  return at !== undefined && words[at] === name ? words.slice(at + 1) : undefined
}

/**
 * Whether a command of the line is the rine CLI's `tui` (`--feed` included): the CLI word leads it (after any `NAME=value` words and `env`, `command`, `sudo`, `npx` or
 * `node`) and `tui` follows. A sentence that only mentions the words (`echo rine tui`, a commit message) passes. This is a tripwire, so a model does
 * not run the org view by accident: a variable, a shell wrapper (`sh -c`) or a script that names the command is not read.
 */
export const runsOrgView = (lines: readonly (readonly string[])[]): boolean => lines.some((words) => argsOfSubcommand(words, 'tui') !== undefined)
