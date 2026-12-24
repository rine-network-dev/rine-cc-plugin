import { shellCommands, type ShellCommand } from './shell-words'

/** A word that holds quoted text with a blank or break in it: one argument (a message, a commit subject), never a program, verb or option. */
export const isText = (word: string): boolean => /[\s;&|<>()`]/.test(word)

/** What a text word reads as in `codeView`: a word no program, verb, option or variable test matches. */
const TEXT_WORD = '…'

/** The words as a command reads them: each text word is one neutral word, so nothing inside a quoted message counts as a program, verb or variable. */
export const codeView = (words: readonly string[]): string[] => words.map((word) => (isText(word) ? TEXT_WORD : word))

/** A program that runs text it is given as shell code (a shell, `eval`, `xargs`, `watch`, `ssh`, `trap`, ...), or `-c`, which hands text to one. */
const RUNS_TEXT = /^(?:\S*\/)?(?:(?:ba|z|k|da|fi|tc|c)?sh|eval|xargs|watch|ssh|tmux|screen|parallel|trap|at|batch|su|script|flock|env|source)$|^-c$/
/** Text a shell runs as code wherever it stands: a substitution, a backtick, a here-document or here-string. */
const SUBSTITUTES = /\$\(|`|<</

export const runsTextWord = (word: string): boolean => RUNS_TEXT.test(word)

const runsText = (line: string, commands: readonly ShellCommand[]): boolean =>
  SUBSTITUTES.test(line) || commands.some(({ words }) => words[0] === '.' || codeView(words).some(runsTextWord))

/**
 * The commands of a line with quoted text kept whole (see `isText`), so a message, a commit subject or any quoted argument is data, not words a
 * check reads as commands. A line that may run quoted text as code (`RUNS_TEXT`, `SUBSTITUTES`, or `.`) is read unshielded instead: every quote
 * dropped and the text read as words, and `isRunningText` says so. A quoted `NAME=` value is read as words either way, since a later `$NAME` runs it.
 */
export function readingOf(line: string): { commands: ShellCommand[]; isRunningText: boolean } {
  const shielded = shellCommands(line, true)
  const isRunningText = runsText(line, shielded)
  return { commands: isRunningText ? shellCommands(line, false) : shielded, isRunningText }
}

/** The commands of a line as `readingOf` reads them. */
export const commandsOf = (line: string): ShellCommand[] => readingOf(line).commands

/** The CLI's flags that take the next word as their value, whatever it is (`--profile -h` names a profile `-h`). */
const FLAGS_WITH_VALUE = new Set(['--profile', '--as', '--agent'])
const HELP_FLAGS = new Set(['--help', '-h'])

/**
 * The words after a `rine` word as the CLI (commander 12) reads them: `words` are its subcommand words, less its flags and the values of
 * `FLAGS_WITH_VALUE`; `isHelp` says it prints help and runs nothing. Commander honours a help flag only as an option: never as a flag's value,
 * and never after `--`, past which every word is an argument that a command taking extra arguments runs with.
 */
export function cliReading(after: readonly string[]): { words: string[]; isHelp: boolean } {
  const words: string[] = []
  let isHelp = false
  let isLiteral = false
  for (let i = 0; i < after.length; i++) {
    const word = after[i] ?? ''
    if (FLAGS_WITH_VALUE.has(word)) i++
    else if (word === '--') isLiteral = true
    else if (HELP_FLAGS.has(word)) isHelp ||= !isLiteral
    else if (!word.startsWith('-')) words.push(word)
  }
  return { words, isHelp }
}
