import { ANY, DEEP, globFits, LITERAL, segmentsOf, shapeOf, type Shape } from './guard-glob'
import { AGENT_STATE_FILES } from './refs'

/** Where a path leads once symbolic links are followed, or undefined when it leads nowhere (`$.fs.stat` with `resolve`). */
export type RealPath = (path: string) => Promise<string | undefined>

const MAX_WALK = 64

function lastSeparator(path: string): number {
  return Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
}

function isPlaceableName(name: string): boolean {
  return !/^[A-Za-z]:/.test(name) && name !== '' && name !== '.' && name !== '..'
}

function isPlaceableSpelling(path: string): boolean {
  const drive = /^[A-Za-z]:(?![\\/])/.test(path)
  const network = /^[\\/][\\/]/.test(path)
  return !drive && !network && !path.startsWith('~') && isPlaceableName(path.slice(lastSeparator(path) + 1))
}

/**
 * Where the path lands (the d.ts `placed` pattern): the file if it stats, else the nearest folder above it that does,
 * plus the names below. Undefined when the spelling cannot be placed.
 */
export async function placed(realPath: RealPath, path: string): Promise<string | undefined> {
  if (path === '/') return path
  if (!isPlaceableSpelling(path)) return undefined
  const tail: string[] = []
  let head = path
  for (let step = 0; step < MAX_WALK; step++) {
    const real = await realPath(head === '' ? '.' : head)
    if (real !== undefined) return [real.replace(/[\\/]$/, ''), ...tail.reverse()].join('/')
    const cut = lastSeparator(head)
    const name = head.slice(cut + 1)
    if (!isPlaceableName(name)) return undefined
    tail.push(name)
    head = cut < 0 ? '' : head.slice(0, Math.max(cut, 1))
  }
  return undefined
}

/** What a symbolic link says, or undefined when the path is not a symbolic link (`readlink`, with the file system's own error read as no link). */
export type ReadLink = (path: string) => Promise<string | undefined>

const MAX_LINK_HOPS = 40

/** Whether a link's text steps up (`..`) from a name that may itself be a link: folding it away by name could land elsewhere than the system does. */
function climbsFromAName(link: string): boolean {
  let hasName = false
  for (const name of link.split('/')) {
    if (name === '..' && hasName) return true
    if (name !== '' && name !== '.' && name !== '..') hasName = true
  }
  return false
}

/**
 * `realPath` that also follows a dangling symbolic link to where a write through it lands: `realPath` alone loses a link whose target does not
 * exist yet, and a tool that creates the file creates the target. The target is read from the link's real folder and placed in turn. More than
 * `MAX_LINK_HOPS` links, a target that cannot be placed and one that climbs with `..` from a name the guard has not resolved cannot be told, so
 * it rejects (the caller's `.catch` denies).
 */
export function followDangling(realPath: RealPath, readLink: ReadLink): RealPath {
  const refuse = (): never => {
    throw new Error('rine: cannot follow that symbolic link')
  }
  const through =
    (hops: number): RealPath =>
    async (path) => {
      const real = await realPath(path)
      if (real !== undefined) return real
      const link = await readLink(path)
      if (link === undefined) return undefined
      if (hops <= 0 || climbsFromAName(link)) return refuse()
      const folder = link.startsWith('/') ? '' : ((await realPath(path.slice(0, Math.max(lastSeparator(path), 1)))) ?? refuse())
      return (await placed(through(hops - 1), foldPath(`${folder}/${link}`))) ?? refuse()
    }
  return through(MAX_LINK_HOPS)
}

/** Case-folded: on a case-insensitive filesystem `realPath` keeps the spelling of a case alias. Every path is under `/`. */
export function isUnder(path: string, root: string): boolean {
  const [here, top] = [path.toLowerCase(), root.toLowerCase().replace(/\/$/, '')]
  return here === top || here.startsWith(`${top}/`)
}

/** `~` and `~/…` spelled out with the home folder; any other spelling, and any path when `home` is unknown, is returned as is. */
export function expandHome(path: string, home: string | undefined): string {
  return home === undefined ? path : path.replace(/^~(?=\/|$)/, home)
}

/** An absolute path with its `.` and `..` names folded away, as a shell does before it opens it. */
export function foldPath(path: string): string {
  const names: string[] = []
  for (const name of path.split('/')) {
    if (name === '..') names.pop()
    else if (name !== '' && name !== '.') names.push(name)
  }
  return `/${names.join('/')}`
}

/** Where the plugin keeps its state below a config dir, and below the harness's config dir its store: no tool may write either. */
const MANAGED_BELOW = ['state', 'cc'] as const
export const PLUGIN_STORE = 'plugins/store'

/** The `state/cc` folder of any config dir the model must not write, wherever it sits: a project's `.rine`, the global dir or an identity-store entry. */
export const MANAGED_SHAPES: readonly Shape[] = [[DEEP, '.rine'], [DEEP, '.config', 'rine'], [DEEP, '.config', 'rine-ids', ANY]].map((base) =>
  shapeOf(base, ...MANAGED_BELOW, DEEP)
)

/** The spellings that name managed state in a command, wherever the word is placed: its folder, the plugin store and the allow and deny lists. */
export const MANAGED_NAMES: readonly string[] = [MANAGED_BELOW.join('/'), PLUGIN_STORE, AGENT_STATE_FILES.lists]

export function isManagedState(where: string): boolean {
  return MANAGED_SHAPES.some((shape) => globFits(segmentsOf(where), shape, LITERAL))
}
