import { isGlob } from './guard-glob'
import { abbreviations, operandsOf, parseOptions, valuesOf, type Grammar } from './shell-options'

/** One word of a command as typed, and the paths it may name (see `wordPlacer`): none for a relative word when no folder is known. */
export type Word = { raw: string; paths: readonly string[] }

/** What a remover reaches: the paths it is given. `names` bounds a `find` to the entries whose name fits one of them; undefined means any name. */
export type Removal = { paths: string[]; names: string[] | undefined }

const FIND = /^(?:.*\/)?find$/
/** The tools that delete or move away what they are given; `find` is told by its `-delete`. */
const REMOVER = /^(?:.*\/)?(?:rm|rmdir|unlink|mv|shred|truncate)$/
/** `mv` names its destination last; moving into a folder removes nothing there. */
const MOVER = /^(?:.*\/)?mv$/
/**
 * The options of `mv` (and `cp`, `ln`) that take a value: `-S SUFFIX`, and `-t DIR` / `--target-directory DIR`, which name the destination up front,
 * so every operand is a source. A cluster stops at the first of them (`-St` is suffix `t`); `--target` and `--su` are the long names shortened.
 */
export const MOVE_OPTIONS: Grammar = {
  short: 'St',
  long: new Set(['--suffix', '--target-directory']),
  aliases: { ...abbreviations('--target-directory', '--t'), ...abbreviations('--suffix', '--su') }
}
export const TARGET_OPTIONS = ['-t', '--target-directory']
const FIND_OPTION = /^-[HLP]$/
const FIND_NAMES = /^-(?:i?name|i?path|i?wholename)$/
/** Tests that add names to the match or turn it round, so the name tests alone no longer bound it; after a `,` every entry is judged again. */
const FIND_WIDENS = /^(?:!|-not|-o|-or|,|-regex|-iregex)$/

const operands = (words: readonly Word[]): Word[] => operandsOf(words, (word) => word.raw)
/** The literal paths of the words; a word with a wildcard names no one path, so it is not read. */
const pathsOf = (words: readonly Word[]): string[] => words.flatMap((word) => (isGlob(word.raw) ? [] : word.paths))

const isFindTest = (word: Word): boolean => word.raw === '!' || (word.raw.startsWith('-') && !FIND_OPTION.test(word.raw))

/** The `find` after its name: its start folders when it ends in `-delete`. Only the name tests ahead of the `-delete` bound it. */
function findRemoval(words: readonly Word[]): Removal | undefined {
  const first = words.findIndex(isFindTest)
  const [starts, tests] = first < 0 ? [words, []] : [words.slice(0, first), words.slice(first)]
  const action = tests.findIndex((test) => test.raw === '-delete')
  if (action < 0) return undefined
  const before = tests.slice(0, action)
  const patterns = before.flatMap((test, i) => (FIND_NAMES.test(test.raw) && before[i + 1] !== undefined ? [before[i + 1]?.raw ?? ''] : []))
  const isBounded = patterns.length > 0 && !before.some((test) => FIND_WIDENS.test(test.raw))
  return { paths: pathsOf(operands(starts)), names: isBounded ? patterns : undefined }
}

/** The operands `mv` moves away: all but the destination. */
function moved(after: readonly Word[]): Word[] {
  const parsed = parseOptions(after.map((word) => word.raw), MOVE_OPTIONS)
  const sources = parsed.operands.map((at) => after[at] as Word)
  return valuesOf(parsed, ...TARGET_OPTIONS).length > 0 ? sources : sources.slice(0, -1)
}

/**
 * What one command removes: the operands of its remover (the first word that names one, so `sudo rm -rf x` and `git rm x` read through), or the
 * start folders of a `find` that deletes. Only the words the command spells are read; what a shell would make of them is not followed.
 */
export function removalOf(words: readonly Word[]): Removal | undefined {
  const at = words.findIndex((word) => FIND.test(word.raw) || REMOVER.test(word.raw))
  const head = words[at]
  if (head === undefined) return undefined
  const after = words.slice(at + 1)
  if (FIND.test(head.raw)) return findRemoval(after)
  return { paths: pathsOf(MOVER.test(head.raw) ? moved(after) : operands(after)), names: undefined }
}
