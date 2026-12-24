import { unwrapped } from './guard-tui'
import { codeView, readingOf, runsTextWord } from './shell-commands'
import { hidesProgram, isVariable } from './shell-hidden'
import { ASSIGNMENT, unquoted } from './shell-words'

/** A harness the model's shell may not start from inside itself (Codex: `codex`, `npx @openai/codex`), and the refusal that says why. */
export type LauncherDeny = { names: readonly string[]; deny: string }

/** What a launcher prints and exits on, so it runs no session. */
const PRINTS_ONLY = new Set(['--version', '-V', '--help', '-h'])
/** Words that run the word after them: shell keywords, and programs that take no value of their own (`timeout` takes its duration first). */
const LEADS = new Set(['{', '!', 'if', 'then', 'else', 'do', 'while', 'until', 'time', 'nohup', 'exec', 'setsid', 'nice'])

/** The program a word names: its last path part less an npm `@version` (`/usr/bin/codex`, `@openai/codex@1.2` both read `codex`). */
const programOf = (word: string): string => word.slice(word.lastIndexOf('/') + 1).replace(/(?<=.)@[^@]*$/, '')

/** Where the program of a command stands: past `NAME=value`, `env`, `sudo`, `npx`, `command`, `node` (see `unwrapped`), `timeout <d>` and the `LEADS`. */
function programAt(words: readonly string[]): number {
  let rest = unwrapped(words)
  for (;;) {
    const lead = rest[0] ?? ''
    if (lead === 'timeout') rest = unwrapped(rest.slice(2))
    else if (LEADS.has(lead)) rest = unwrapped(rest.slice(1))
    else return words.length - rest.length
  }
}

/** Whether the word at `at` runs as a program: it is the command's program, or the first word after one that runs text it is given (`sh -c`, `eval`, `xargs`; their flags between). */
const runsAt = (words: readonly string[], at: number): boolean =>
  at === programAt(words) || runsTextWord(words.slice(0, at).filter((word) => !word.startsWith('-') || word === '-c').at(-1) ?? '')

/** The host's refusal when the line starts one of its launchers (see `runsLauncher`), or null; a host that sets none denies nothing. */
export function launchDenial(command: string, launchers: LauncherDeny | undefined): { deny: string } | null {
  return launchers !== undefined && runsLauncher(command, launchers) ? { deny: launchers.deny } : null
}

/**
 * Whether the line starts a launcher: a word that runs as a program (`runsAt`) names one, unless it is the program and only prints its version or help
 * (honoured on a shielded reading only, as `runsPluginEdit` honours a help flag); or the line hides how it runs a launcher it mentions
 * (`hidesProgram`), sets a `NAME=<launcher>` value, and runs a variable as a program. Read on `codeView` words, so a quoted message is data. A tripwire,
 * read like `runsPluginEdit`.
 */
function runsLauncher(command: string, launchers: LauncherDeny): boolean {
  const isLauncher = (word: string): boolean => launchers.names.includes(programOf(word.replace(ASSIGNMENT, '')))
  const { commands, isRunningText } = readingOf(command)
  const lines = commands.map(({ words }) => codeView(words))
  const printsOnly = (words: readonly string[], at: number): boolean => at === programAt(words) && !isRunningText && PRINTS_ONLY.has(words[at + 1] ?? '')
  const isDirect = (words: readonly string[]): boolean =>
    words.some((word, at) => isLauncher(word) && !ASSIGNMENT.test(word) && runsAt(words, at) && !printsOnly(words, at))
  const mentions = new RegExp(`(?<![\\w.-])(?:${launchers.names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w.-])`)
  const isHidden = lines.some(hidesProgram(mentions)(unquoted(command), lines))
  const isSet = lines.some((words) => words.some((word) => ASSIGNMENT.test(word) && isLauncher(word)))
  const runsVariable = lines.some((words) => words.some((word, at) => isVariable(word) && runsAt(words, at)))
  return lines.some(isDirect) || (isHidden && isSet && runsVariable)
}
