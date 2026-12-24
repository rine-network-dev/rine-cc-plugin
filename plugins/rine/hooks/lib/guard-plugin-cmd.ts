import { cliReading, codeView, readingOf } from './shell-commands'
import { hidesRine, isVariable } from './shell-hidden'
import { ASSIGNMENT, isRineWord, unquoted } from './shell-words'

/** What `rine plugin` runs without changing a pref: the status, the help the bare command prints, and `post-consent`, which only names the chat line. */
const READ_ONLY_WORDS = new Set(['status', 'help', 'post-consent'])
/** Programs that print their words and run none of them. */
const PRINTS = /^(?:echo|printf)$/
/** The verbs that change the person's plugin prefs. */
const EDIT_VERBS = new Set(['mute', 'unmute'])
/** Programs that add the words they read to the command they run, so its verb may come from a pipe or a file. */
const ADDS_WORDS = /^(?:xargs|parallel)$/

/** Whether the word at `at` is the CLI's first subcommand word: a rine word or a variable stands before it with only the CLI's flags between. */
const followsCli = (words: readonly string[], at: number): boolean =>
  words.slice(0, at).some((word, j) => (isRineWord(word) || isVariable(word)) && cliReading(words.slice(j + 1, at)).words.length === 0)

/**
 * Whether the words name an edit as a command spells one: `plugin`, a variable, or a `NAME=plugin` value before an edit verb (flags between them
 * read as `cliReading` reads them), or a `plugin` with no verb right after a rine word or a variable, in a command `xargs` or `parallel` adds words to.
 */
const namesAnEdit = (words: readonly string[]): boolean =>
  words.some((word, i) => {
    const isPlugin = word.replace(ASSIGNMENT, '') === 'plugin'
    if (!isPlugin && !isVariable(word)) return false
    const [verb] = cliReading(words.slice(i + 1)).words
    return verb === undefined ? isPlugin && followsCli(words, i) && words.some((other) => ADDS_WORDS.test(other)) : EDIT_VERBS.has(verb)
  })

/**
 * Whether the command runs `rine plugin <verb>` with a verb that is no status or help, wherever the CLI word stands (after `timeout`, `nohup`, `{`, `then`, `!` ...) in a command that is no `echo`, and does not print help instead.
 * A help word counts only on a shielded reading: on a line read unshielded (`isRunningText`) a quoted `'x -h'` is one argument to the shell, not a flag.
 */
const runsEdit = (isRunningText: boolean) => (words: readonly string[]): boolean => {
  const at = PRINTS.test(words[0] ?? '') ? -1 : words.findIndex(isRineWord)
  const { words: [subcommand, verb], isHelp } = cliReading(at < 0 ? [] : words.slice(at + 1))
  return subcommand === 'plugin' && verb !== undefined && !READ_ONLY_WORDS.has(verb) && !(isHelp && !isRunningText)
}

/**
 * Whether a command of the line is a `rine plugin` that could change the person's plugin prefs (`mute`, `unmute`, and any verb added later), or a line that runs rine in a form its words do not show (`hidesRine`) and names an edit verb after `plugin` or a
 * variable. Words are read as `commandsOf` reads them, so a quoted message is data. Only the person's own terminal changes these files, so the
 * model's shell is refused; a tripwire, read like `runsOrgView`.
 */
export function runsPluginEdit(command: string): boolean {
  const { commands, isRunningText } = readingOf(command)
  const lines = commands.map(({ words }) => codeView(words))
  return lines.some(runsEdit(isRunningText)) || (lines.some(hidesRine(unquoted(command), lines)) && lines.some(namesAnEdit))
}
