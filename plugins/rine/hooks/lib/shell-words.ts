import { expandHome } from './guard-paths'

/** A command line is cut into segments at these, so `cd x && rine tui`, `a | rine tui --feed` and `rine tui>out` are each seen on their own; the run is kept, to tell a redirect. */
const SEGMENT_BREAK = /([;&|<>\n]+)/
/** A break run that opens a file for writing (`>`, `>>`, `>|`, `&>`, `<>`), unlike `>&2` and `2>&1`, which copy a descriptor. */
const OPENS_FILE = />\|?$/
/** `>(…)` starts a process, not a file. */
const PROCESS = /^[ \t]*\(/
/** A segment is cut into words at blanks, parentheses and backticks. */
const WORD_BREAK = /[\s()`]+/
/** `$HOME` and `${HOME}`, which are all a shell word may spell out besides `~`. */
const HOME_VARIABLE = /\$(?:HOME\b|\{HOME\})/g
/** The ways the rine CLI is named on a command line: the `rine` binary (or its `.js`, `.cmd`, `.exe` form), the npm package `npx` runs, or the built entry file `node` runs. */
const RINE_WORD = /^(?:.*\/)?rine(?:\.js|\.cmd|\.exe)?$|^@rine-network\/cli(?:@\S*)?$|^(?:.*\/)?(?:rine-)?cli\/dist\/main\.js$/

/** An ANSI-C `$'…'` span, tried only where a shell would start one (group 1 is its body). */
const ANSI_C_SPAN = /\$'((?:[^'\\]|\\.)*)'/ys
/** One escape inside `$'…'`: `\xHH`, `\NNN` octal, `\uHHHH`, or a backslash and one character. */
const ANSI_C_ESCAPE = /\\(?:x([0-9a-fA-F]{1,2})|([0-7]{1,3})|u([0-9a-fA-F]{1,4})|(.))/gs
const ANSI_C_CHARS: Readonly<Record<string, string>> = { n: '\n', t: '\t' }

/** The body of a `$'…'` word as bash decodes it. Any escape beyond the ones named keeps its literal character. */
function ansiC(body: string): string {
  return body.replace(ANSI_C_ESCAPE, (_, hex, octal, unicode, other) =>
    hex !== undefined ? String.fromCharCode(parseInt(hex, 16))
    : octal !== undefined ? String.fromCharCode(parseInt(octal, 8) & 0xff)
    : unicode !== undefined ? String.fromCharCode(parseInt(unicode, 16))
    : (ANSI_C_CHARS[other] ?? other)
  )
}

/** Where a shell starts a word, so a `#` there starts a comment: a blank, a newline, or an operator or grouping character. */
const WORD_START = /[\s;&|<>()`]/
/** What a backslash escapes inside double quotes; before any other character it stays a backslash. */
const DOUBLE_QUOTE_ESCAPABLE = '$`"\\\n'

/** A blank or break character a quote or escape kept inside one word, as `isShielding` reads it: moved to a private-use code point, so no split cuts there. */
const SHIELD = 0xe000
const BREAK_CHAR = /[\s;&|<>()`]/g
const SHIELDED = /[\ue000-\ue07f]/g
const shielded = (text: string): string => text.replace(BREAK_CHAR, (char) => String.fromCharCode(SHIELD + char.charCodeAt(0)))
const unshielded = (text: string): string => text.replace(SHIELDED, (char) => String.fromCharCode(char.charCodeAt(0) - SHIELD))
/** The word `read` is in the middle of (its text so far), and whether it assigns a variable, whose quoted value a later `$NAME` may run as words. */
const WORD_TAIL = /[^\s;&|<>()`]*$/
/** A `NAME=` word: it assigns a variable, and its value is a word a later `$NAME` runs. */
export const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/

/**
 * The text as bash reads its quoting, one pass left to right with the shell's own rules: inside `'…'` nothing escapes; inside `"…"` a backslash
 * escapes only `$`, a backtick, `"`, `\` and a newline; outside quotes a backslash escapes the next character and a `#` that starts a word comments
 * out the rest of its line; and `$'…'` opens an ANSI-C span only outside any quote. Quote marks, escapes, comments and line continuations are gone.
 * With `isShielding`, a quoted or escaped blank or break stays inside its word (see `shielded`), except in a `NAME=` word.
 */
function read(source: string, isShielding = false): string {
  let out = ''
  let quote: string | undefined
  let isComment = false
  let isWordStart = true
  let shield = (text: string): string => text
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (quote === "'") {
      if (char === "'") quote = undefined
      else out += shield(char)
    } else if (quote === '"') {
      const next = source[i + 1]
      if (char === '"') quote = undefined
      else if (char === '\\' && next !== undefined && DOUBLE_QUOTE_ESCAPABLE.includes(next)) out += source[++i] === '\n' ? '' : shield(next)
      else out += shield(char)
    } else if (isComment) {
      isComment = char !== '\n'
      isWordStart = !isComment
      if (isWordStart) out += char
    } else {
      ANSI_C_SPAN.lastIndex = i
      const ansi = char === '$' ? ANSI_C_SPAN.exec(source) : null
      shield = isShielding && !ASSIGNMENT.test(out.slice(out.search(WORD_TAIL))) ? shielded : (text) => text
      if (ansi !== null) {
        out += shield(ansiC(ansi[1]))
        i = ANSI_C_SPAN.lastIndex - 1
      } else if (char === '\\' && i + 1 < source.length) out += source[++i] === '\n' ? '' : shield(source[i] as string)
      else if (char === '"' || char === "'") quote = char
      else if (char === '#' && isWordStart) isComment = true
      else out += char
      isWordStart = ansi === null && quote === undefined && !isComment && WORD_START.test(char)
    }
  }
  return out
}

/**
 * Text as a shell reads it: escapes, quotes and line continuations gone and `$'…'` decoded, so `profile''s.json` reads `profiles.json` and `$'\x2e'rine` reads `.rine`.
 * Whenever that reading differs from the plain one (every backslash and quote mark dropped, which is how this guard first read a command), the plain
 * reading follows it on a line of its own. A command whose quotes this scanner reads differently from bash (a quote inside a `$(…)` in double quotes)
 * therefore still has every refusal the plain reading gives it.
 */
export function unquoted(text: string): string {
  const plain = text.replace(/\\\n/g, '').replace(/\\(.)/gs, '$1').replace(/["']/g, '')
  const shell = read(text)
  return shell === plain ? plain : `${shell}\n${plain}`
}

/** One command of a line: its words, and whether a redirect opened it (`OPENS_FILE`), so its first word names a file the line writes. */
export type ShellCommand = { words: string[]; isRedirect: boolean }

function split(reading: string): ShellCommand[] {
  const parts = reading.split(SEGMENT_BREAK)
  const commands: ShellCommand[] = []
  for (let at = 0; at < parts.length; at += 2) {
    const part = parts[at] ?? ''
    const words = part.split(WORD_BREAK).filter((word) => word !== '').map(unshielded)
    if (words.length > 0) commands.push({ words, isRedirect: OPENS_FILE.test(parts[at - 1] ?? '') && !PROCESS.test(part) })
  }
  return commands
}

/**
 * The commands of a line. Unshielded, quotes and escapes are dropped, so `\rine` and `ri""ne` read as `rine`, and a quoted `;` still cuts. Shielded,
 * the line is read once as bash reads it and a quoted blank or break stays inside its word. Nothing a shell would expand or run is followed.
 */
export const shellCommands = (line: string, isShielding: boolean): ShellCommand[] => split(isShielding ? read(line, true) : unquoted(line))

/** A command line as the words of each of its commands, unshielded (see `shellCommands`). */
export const segments = (line: string): string[][] => shellCommands(line, false).map((command) => command.words)

/** The word with `~` and `$HOME` spelled out; any other spelling, and any word when `home` is unknown, is returned as is. */
export function homed(word: string, home: string | undefined): string {
  return home === undefined ? word : expandHome(word, home).replace(HOME_VARIABLE, () => home)
}

/** Whether the word names the rine CLI. */
export const isRineWord = (word: string): boolean => RINE_WORD.test(word)
