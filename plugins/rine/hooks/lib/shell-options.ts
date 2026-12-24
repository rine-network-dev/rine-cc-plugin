/**
 * Which options of a program take a value: its short letters (`-o FILE`, `-oFILE`, `-so FILE`) and its long names that may take one as the next
 * word. `aliases` maps the shortened spellings GNU getopt takes for a long name (`--target` for `--target-directory`) to that name.
 */
export type Grammar = { short: string; long: ReadonlySet<string>; aliases?: Readonly<Record<string, string>> }

/** The spellings of a long name from its shortest unique prefix up, for `Grammar.aliases`: `--targ`, `--targe`, … all read as the name. */
export const abbreviations = (name: string, shortest: string): Record<string, string> =>
  Object.fromEntries(Array.from({ length: name.length - shortest.length }, (_, i) => [name.slice(0, shortest.length + i), name]))

export const NO_VALUES: Grammar = { short: '', long: new Set() }

/** A command's words after its program, read the GNU way: the options with their values, and the operands (by index), options allowed anywhere. */
export type Parsed = { options: [string, string | undefined][]; operands: number[] }

/** The options of a short cluster: each letter alone, until one that takes a value, which takes the rest of the cluster or else the next word. */
function cluster(word: string, next: string | undefined, grammar: Grammar): { options: [string, string | undefined][]; isNextTaken: boolean } {
  const options: [string, string | undefined][] = []
  for (let i = 1; i < word.length; i++) {
    const letter = word[i] as string
    if (!grammar.short.includes(letter)) options.push([`-${letter}`, undefined])
    else {
      const rest = word.slice(i + 1)
      options.push([`-${letter}`, rest === '' ? next : rest])
      return { options, isNextTaken: rest === '' }
    }
  }
  return { options, isNextTaken: false }
}

/**
 * The words a program is given, as options and operands: `--long=VALUE`, `--long VALUE` for a long name the grammar lists, short clusters (see
 * `cluster`), `-` and every word after `--` as operands. An option the grammar does not know takes no value.
 */
export function parseOptions(words: readonly string[], grammar: Grammar): Parsed {
  const parsed: Parsed = { options: [], operands: [] }
  for (let i = 0; i < words.length; i++) {
    const [word, next] = [words[i] as string, words[i + 1]]
    if (word === '--') {
      parsed.operands.push(...words.slice(i + 1).map((_, at) => i + 1 + at))
      break
    }
    if (word === '-' || !word.startsWith('-')) parsed.operands.push(i)
    else if (word.startsWith('--')) {
      const equals = word.indexOf('=')
      const spelled = equals < 0 ? word : word.slice(0, equals)
      const name = grammar.aliases?.[spelled] ?? spelled
      const isValued = equals < 0 && grammar.long.has(name)
      parsed.options.push([name, equals < 0 ? (isValued ? next : undefined) : word.slice(equals + 1)])
      if (isValued) i++
    } else {
      const read = cluster(word, next, grammar)
      parsed.options.push(...read.options)
      if (read.isNextTaken) i++
    }
  }
  return parsed
}

/** The values a program's options of these names were given. */
export const valuesOf = (parsed: Parsed, ...names: string[]): string[] =>
  parsed.options.flatMap(([name, value]) => (names.includes(name) && value !== undefined ? [value] : []))

/** Whether the program was given an option of one of these names. */
export const hasOption = (parsed: Parsed, ...names: string[]): boolean => parsed.options.some(([name]) => names.includes(name))

/** The operands among words of any kind, read by `text` (see `parseOptions`). */
export const operandsOf = <T>(words: readonly T[], text: (word: T) => string, grammar: Grammar = NO_VALUES): T[] =>
  parseOptions(words.map(text), grammar).operands.map((at) => words[at] as T)
