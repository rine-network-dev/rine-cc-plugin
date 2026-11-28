/** A name the guard cannot know (an identity entry, a key id): any glob word fits it. */
export const ANY = { slot: 'any' } as const
/** Any number of folders, none included. */
export const DEEP = { slot: 'deep' } as const
export type Token = string | typeof ANY | typeof DEEP

/** Where a family of files can sit; `folder` counts the leading tokens that name the folder holding them, which a remover that names it takes whole. */
export type Shape = { tokens: readonly Token[]; folder: number }

/**
 * Whether a wildcard matches a hidden name: always (a path that spells its names out, or a remover's operand), or only on the way to a name the
 * glob goes on to spell below it (the Glob tool, so `**` + `/profiles.json` reaches `.rine/profiles.json` while `**` + `/*.ts` is an ordinary search).
 */
export const HIDDEN = { matched: 'matched', crossed: 'crossed' } as const
export type Hidden = (typeof HIDDEN)[keyof typeof HIDDEN]

/** How a glob is read: as a prefix of a shape (a remover reaches what lies below), and what its wildcards do with hidden names. */
export type GlobMode = { isPrefix: boolean; hidden: Hidden }
/** A path that spells out its names, with no wildcard to read. */
export const LITERAL: GlobMode = { isPrefix: false, hidden: HIDDEN.matched }

export const segmentsOf = (path: string): string[] => path.split('/').filter((name) => name !== '')

export const shapeOf = (base: readonly Token[], ...below: Token[]): Shape => ({ tokens: [...base, ...below], folder: base.length })

/** What `[:name:]` stands for inside a bracket expression, widened to both cases: a glob that fits more names is refused more often, never less. */
const CHARACTER_CLASSES: Readonly<Record<string, string>> = {
  alpha: 'a-zA-Z', digit: '0-9', alnum: 'a-zA-Z0-9', upper: 'a-zA-Z', lower: 'a-zA-Z', xdigit: '0-9a-fA-F', word: '\\w', space: '\\s', blank: ' \\t',
  punct: '!-\\/:-@\\[-`{-~', cntrl: '\\x00-\\x1f\\x7f', print: '\\x20-\\x7e', graph: '\\x21-\\x7e'
}
/** A class no table entry knows, an equivalence class and a collating symbol are any character: the shell expands them in ways the guard cannot follow. */
const ANY_CHARACTER = '\\s\\S'
/** A class, an equivalence class or a collating symbol inside a bracket expression: `[:alpha:]`, `[=e=]`, `[.a.]`. */
const CLASS = String.raw`\[(?::\w+:|=[^=\]]+=|\.[^.\]]+\.)\]`
const CLASS_NAME = new RegExp(`(${CLASS})`)
/** One bracket expression (the classes inside it included), a wildcard, or a character a regular expression reads specially. */
const GLOB_TOKEN = new RegExp(String.raw`\[[!^]?\]?(?:${CLASS}|[^\]])*\]|\*\*|[*?]|[.+^${'$'}{}()|\\]`, 'g')

function bracketRegExp(token: string): string {
  const inner = token.slice(1, -1)
  const isNegated = /^[!^]/.test(inner)
  const parts = inner.slice(isNegated ? 1 : 0).split(CLASS_NAME)
  const classOf = (part: string): string => (part[1] === ':' ? CHARACTER_CLASSES[part.slice(2, -2)] ?? ANY_CHARACTER : ANY_CHARACTER)
  const body = parts.map((part, i) => (i % 2 === 1 ? classOf(part) : part.replace(/[\\\]^]/g, '\\$&'))).join('')
  return `[${isNegated ? '^' : ''}${body}]`
}

/** The glob as a regular expression over one name; null when it is not a valid pattern, which a shell reads literally. */
export function globRegExp(glob: string): RegExp | null {
  const body = glob.replace(GLOB_TOKEN, (token) =>
    token.startsWith('[') ? bracketRegExp(token) : token === '**' ? '.*' : token === '*' ? '[^/]*' : token === '?' ? '[^/]' : `\\${token}`)
  try {
    return new RegExp(`^${body}$`, 'i')
  } catch {
    return null
  }
}

const WILDCARD = /[*?[]/
const isHidden = (token: Token): boolean => typeof token === 'string' && token.startsWith('.')

/** Whether one glob word could stand for the name; a hidden name needs a word that spells its dot, unless `isDotty`. */
export function nameFits(word: string, name: string, isDotty: boolean): boolean {
  if (!isDotty && isHidden(name) && /^[*?[]/.test(word)) return false
  const pattern = globRegExp(word)
  return pattern === null ? word.toLowerCase() === name.toLowerCase() : pattern.test(name)
}

/** Whether the glob (its folders and names, links already followed) could expand to a path of the shape, or in prefix mode to a folder on the way to it. */
export function globFits(glob: readonly string[], shape: Shape, mode: GlobMode): boolean {
  const { tokens, folder } = shape
  const seen = new Set<number>()
  /** Whether the wildcard at word `g` may match the hidden name at token `t`: always when `matched`, for the Glob tool where a later word spells a name below it. */
  const spellsBelow = (g: number, t: number): boolean =>
    glob.slice(g + 1).some((word) => !WILDCARD.test(word) && tokens.slice(t + 1).some((below) => typeof below === 'string' && below.toLowerCase() === word.toLowerCase()))
  const crosses = (g: number, t: number): boolean => mode.hidden === HIDDEN.matched || (mode.hidden === HIDDEN.crossed && spellsBelow(g, t))
  const fits = (g: number, t: number): boolean => {
    if (g === glob.length) return mode.isPrefix ? t >= folder : tokens.slice(t).every((token) => token === DEEP)
    const key = g * (tokens.length + 1) + t
    if (seen.has(key)) return false
    seen.add(key)
    const [word, token] = [glob[g] ?? '', tokens[t]]
    if (token === DEEP) return fits(g, t + 1) || fits(g + 1, t)
    if (word === '**') return fits(g + 1, t) || (token !== undefined && (!isHidden(token) || crosses(g, t)) && fits(g, t + 1))
    if (token === undefined) return false
    return (typeof token !== 'string' || nameFits(word, token, crosses(g, t))) && fits(g + 1, t + 1)
  }
  return fits(0, 0)
}

export const isGlob = (path: string): boolean => WILDCARD.test(path)

/** The folder a glob path starts in, with no wildcard in it (`/` when the first name of an absolute path is the wildcard), and the pattern below it. */
export function splitGlob(path: string): { dir: string; rest: string } {
  const cut = path.lastIndexOf('/', path.search(WILDCARD))
  return { dir: path.slice(0, Math.max(cut, 1)), rest: path.slice(cut + 1) }
}
