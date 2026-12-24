import { runsTextWord } from './shell-commands'

/** Any naming of the CLI anywhere in a line (a path segment, a list item), so a line that hides how it runs it can be told from one that never names it. */
export const MENTIONS_RINE = /(?<![\w.-])rine(?![\w.-])|@rine-network\/cli|rine-cli/

export const isVariable = (word: string | undefined): boolean => word?.startsWith('$') === true
const feeds = (words: readonly string[]): boolean => words.includes('xargs') || words.includes('eval')

/** A command that names no `rine` word, yet runs one the line mentions: a variable leads it, or `xargs` or `eval` runs one. */
export const isIndirect = (words: readonly string[]): boolean => isVariable(words[0]) || (feeds(words) && words.some(isVariable))

/** `name()` or `function name`, as a shell defines a function. */
const FUNCTION_DEFINITION = /[\w.:-]+[ \t]*\([ \t]*\)|(?:^|[\s;&|])function[ \t]+[\w.:-]/
/** Whether the line defines a command of its own, a shell function or an alias, so a later word may run rine under another name. */
const definesCommand = (text: string, lines: readonly (readonly string[])[]): boolean =>
  FUNCTION_DEFINITION.test(text) || lines.some((words) => words[0] === 'alias')

/**
 * Whether one command of a line that mentions a program (`mentions`) may run it in a form its words do not show: the line defines a function or
 * alias, or the command holds a variable or substitution or runs text it is given (`runsTextWord`). Read on `codeView` words; `text` is the line as
 * `unquoted` reads it.
 */
export const hidesProgram =
  (mentions: RegExp) =>
  (text: string, lines: readonly (readonly string[])[]): ((words: readonly string[]) => boolean) => {
    const isMentioned = mentions.test(text)
    const isRenamed = isMentioned && definesCommand(text, lines)
    return (words) => isRenamed || (isMentioned && words.some((word) => word.includes('$') || runsTextWord(word)))
  }

/** The one reading of a hidden rine for both the plugin-command guard and the post gate. */
export const hidesRine = hidesProgram(MENTIONS_RINE)
