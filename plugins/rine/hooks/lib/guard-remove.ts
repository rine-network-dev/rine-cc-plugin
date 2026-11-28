import { isGlob } from './guard-glob'

/** One word of a command as typed, and the path it names: `undefined` for a relative word when the session folder is unknown. */
export type Word = { raw: string; path: string | undefined }

/** What a remover reaches: the paths it is given. `names` bounds a `find` to the entries whose name fits one of them; undefined means any name. */
export type Removal = { paths: string[]; names: string[] | undefined }

const FIND = /^(?:.*\/)?find$/
/** The tools that delete or move away what they are given; `find` is told by its `-delete`. */
const REMOVER = /^(?:.*\/)?(?:rm|rmdir|unlink|mv|shred|truncate)$/
/** `mv` names its destination last; moving into a folder removes nothing there. */
const MOVER = /^(?:.*\/)?mv$/
/**
 * `mv -t DIR`, `-vtDIR` and `--target-directory DIR` name the destination up front, so every other operand is a source. A cluster stops at `S`,
 * which takes the rest as its backup suffix (`-St` is suffix `t`).
 */
const TARGET_FLAG = /^-[A-RT-Za-z]*t|^--t/
/** The destination is the next word unless it is attached to the flag. */
const TARGET_NEXT = /^-[A-RT-Za-z]*t$|^--[^=]*$/
const FIND_OPTION = /^-[HLP]$/
const FIND_NAMES = /^-(?:i?name|i?path|i?wholename)$/
/** Tests that add names to the match or turn it round, so the name tests alone no longer bound it; after a `,` every entry is judged again. */
const FIND_WIDENS = /^(?:!|-not|-o|-or|,|-regex|-iregex)$/

const operands = (words: readonly Word[]): Word[] => words.filter((word) => !word.raw.startsWith('-'))
/** The literal paths of the words; a word with a wildcard names no one path, so it is not read. */
const pathsOf = (words: readonly Word[]): string[] => words.flatMap((word) => (word.path === undefined || isGlob(word.raw) ? [] : [word.path]))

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
  const flag = after.findIndex((word) => TARGET_FLAG.test(word.raw))
  if (flag < 0) return operands(after).slice(0, -1)
  const destination = TARGET_NEXT.test(after[flag]?.raw ?? '') ? flag + 1 : -1
  return operands(after.filter((_, i) => i !== destination))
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
