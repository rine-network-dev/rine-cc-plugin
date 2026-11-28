import { globFits, HIDDEN, isGlob, nameFits, segmentsOf, splitGlob, type Shape } from './guard-glob'
import { foldPath, isUnder, MANAGED_SHAPES, placed, type RealPath } from './guard-paths'
import type { Removal } from './guard-remove'
import { AGENT_STATE_FILES, DIR_STATE_FILES } from './refs'

/** What a Glob pattern reaches: the paths it spells out where they land, and the patterns by the folders and names it spells out below its first wildcard. */
export type Placed = { lands: string[]; globs: string[][] }
/** What one remover deletes or moves away, where it lands; `names` bounds a `find` as in `Removal`. */
export type PlacedRemoval = { lands: string[]; names: Removal['names'] }

/** The path a spelling names, `~` and `$HOME` already spelled out: an absolute one with its `.` and `..` folded, a relative one read from `from`. */
export function pathOf(spelled: string, from: string | undefined): string | undefined {
  if (spelled.startsWith('/')) return foldPath(spelled)
  return from === undefined ? undefined : foldPath(`${from}/${spelled}`)
}

/** Where each path lands once symbolic links are followed; a spelling that cannot be placed is left out. */
export async function placeAll(realPath: RealPath, paths: readonly string[]): Promise<string[]> {
  const lands: string[] = []
  for (const path of paths) {
    const where = await placed(realPath, path)
    if (where !== undefined) lands.push(where)
  }
  return lands
}

/** A Glob pattern as it lands: a plain path by its place, a pattern by the folders and names it spells out below its first wildcard. */
export async function placePattern(realPath: RealPath, pattern: string): Promise<Placed> {
  if (!isGlob(pattern)) return { lands: await placeAll(realPath, [pattern]), globs: [] }
  const { dir, rest } = splitGlob(pattern)
  const where = await placed(realPath, dir)
  return { lands: [], globs: where === undefined ? [] : [segmentsOf(`${where}/${rest}`)] }
}

/** Whether a Glob pattern could expand to one of the shapes. The tool matches hidden names, so a wildcard crosses one on the way to a name the pattern spells. */
export const reachesGlob = (globs: readonly string[][], shapes: readonly Shape[]): boolean =>
  globs.some((glob) => shapes.some((shape) => globFits(glob, shape, { isPrefix: false, hidden: HIDDEN.crossed })))

/** The names a `find` could match inside managed state or on the way to it: every folder name of its shapes and the files the plugin keeps there. */
const managedNames = (shapes: readonly Shape[]): string[] =>
  [...new Set([...shapes.flatMap((shape) => shape.tokens.filter((token): token is string => typeof token === 'string')), ...Object.values(AGENT_STATE_FILES), ...Object.values(DIR_STATE_FILES)])]

/** The names a pattern spells; `.` and `..` of a `-path` pattern are no names. */
const literalParts = (pattern: string): string[] => pattern.split('/').filter((part) => /[^*?]/.test(part) && part !== '.' && part !== '..')

/**
 * Whether a `find` bounded to these name patterns could still reach a managed name. The tests are AND-ed (an `-o` or a `!` leaves no bound), so
 * each must fit: a pattern with no name of its own (just wildcards) fits any entry.
 */
function couldMatch(patterns: readonly string[] | undefined, names: readonly string[]): boolean {
  if (patterns === undefined) return true
  return patterns.every((pattern) => {
    const parts = literalParts(pattern)
    return parts.length === 0 || parts.some((part) => names.some((name) => nameFits(part, name, true)))
  })
}

/** Whether a folder holds managed state: it is a protected root or one above it, so removing it removes the state. */
const isAncestor = (land: string, roots: readonly string[]): boolean =>
  roots.some((root) => isUnder(root, land)) || MANAGED_SHAPES.some((shape) => globFits(segmentsOf(land), shape, { isPrefix: true, hidden: HIDDEN.matched }))

/** Whether a line that deletes or moves names a protected root or a folder above one: removing an ancestor removes the state with it. */
export const removesManaged = (removals: readonly PlacedRemoval[], roots: readonly string[], shapes: readonly Shape[]): boolean => {
  const names = managedNames(shapes)
  return removals.some((removal) => couldMatch(removal.names, names) && removal.lands.some((land) => isAncestor(land, roots)))
}
