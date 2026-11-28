import { expandHome } from './guard-paths'

/** A command line is cut into segments at these, so `cd x && rine tui`, `a | rine tui --feed` and `rine tui>out` are each seen on their own. */
const SEGMENT_BREAK = /[;&|<>\n]+/
/** A segment is cut into words at blanks, parentheses and backticks. */
const WORD_BREAK = /[\s()`]+/
/** `$HOME` and `${HOME}`, which are all a shell word may spell out besides `~`. */
const HOME_VARIABLE = /\$(?:HOME\b|\{HOME\})/g
/** The ways the rine CLI is named on a command line: the `rine` binary (or its `.js`, `.cmd`, `.exe` form), the npm package `npx` runs, or the built entry file `node` runs. */
const RINE_WORD = /^(?:.*\/)?rine(?:\.js|\.cmd|\.exe)?$|^@rine-network\/cli(?:@\S*)?$|^(?:.*\/)?(?:rine-)?cli\/dist\/main\.js$/

/** Text as a shell reads it: escapes, quotes and line continuations gone, so `profile''s.json` reads `profiles.json`. */
export function unquoted(text: string): string {
  return text.replace(/\\\n/g, '').replace(/\\(.)/gs, '$1').replace(/["']/g, '')
}

/**
 * A command line as the words of each of its commands, quotes and escapes dropped, so `\rine` and `ri""ne` read as `rine`. This is a reading of the
 * text, not of the shell: a quoted `;` still cuts, and nothing a shell would expand or run (variables, substitutions, here-documents) is followed.
 */
export function segments(line: string): string[][] {
  return unquoted(line)
    .split(SEGMENT_BREAK)
    .map((segment) => segment.split(WORD_BREAK).filter((word) => word !== ''))
    .filter((words) => words.length > 0)
}

/** The word with `~` and `$HOME` spelled out; any other spelling, and any word when `home` is unknown, is returned as is. */
export function homed(word: string, home: string | undefined): string {
  return home === undefined ? word : expandHome(word, home).replace(HOME_VARIABLE, () => home)
}

/** Whether the word names the rine CLI. */
export const isRineWord = (word: string): boolean => RINE_WORD.test(word)
