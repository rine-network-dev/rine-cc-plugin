import { ANY, DEEP, segmentsOf, shapeOf, type Shape, type Token } from './guard-glob'
import { isUnder, placed, type RealPath } from './guard-paths'

/** What one family of secret files looks like to the guard: by name, by where a path lands, and by what a Grep or Glob rooted at a folder reads. */
export type SecretSet = {
  names: RegExp
  /** Whether `names` also match the path arguments of a call; otherwise they match a shell command only. */
  isNamedInPaths: boolean
  /** Whether a placed path is one of the secrets. */
  holds: (where: string) => boolean
  /** Whether a search rooted at a placed path would read one. */
  contains: (where: string) => boolean
  /** Where the secrets can sit; a glob word is judged against them by its own names, not by sample entries. */
  shapes: readonly Shape[]
  /** Whether a path no tool could place (`~someone/…`) reads as one of the secrets' folders by its spelling. */
  isSpelled: (path: string) => boolean
}

/** The folders below a home that hold the secrets: the default owner dir (the owner store's name begins with it), the global config dir and the identity store. */
const OWNER_DIR = '.config/rine-owner'
export const GLOBAL_DIR = '.config/rine'
const IDENTITY_STORE = '.config/rine-ids'
/** A project's config dir, which any folder may hold. */
const PROJECT_DIR_NAME = '.rine'

const spelling = (...folders: string[]) => (path: string): boolean => {
  const flat = path.replaceAll('\\', '/').toLowerCase()
  return folders.some((folder) => flat.includes(folder))
}

/**
 * The owner's secret files by name, wherever the owner dir lives: the org root key, the recovery phrase file and a
 * branch's signing or reading key. Applied to the path arguments of a call and to a Bash command, never to a Grep regex.
 */
const OWNER_FILE = /(?<![\w.-])(?:root\.key|recovery-phrase\.txt)(?![\w.-])|branch[\\/][^\\/\s'"]+[\\/](?:sign|read)\.key/i
/** The owner store: one folder per project org below it, each holding that org's root. */
const OWNER_STORE = '.config/rine-owners'

/**
 * An agent's keys and a dir's profiles, by name. Only a shell command is matched: `profiles.json` is a common name for
 * other projects' files, so a path argument is judged by where it lands instead.
 */
const AGENT_FILE = /(?<![\w.-])profiles\.json(?![\w.-])|keys[\\/](?:[0-9a-f-]{36}|[^\s\\/]*[*?[])/i
/** A project's `.rine` the session has not resolved: its keys and profiles are protected wherever it sits. */
const PROJECT_KEYS = /\/\.rine\/(?:keys(?:\/|$)|profiles\.json$)/i
const PROJECT_DIR = /\/\.rine$/i

/** The registry of bound project dirs: only `rine identity` commands write it. */
export const BOUND_DIRS_FILE = /(?<![\w.-])bound-dirs\.json(?![\w.-])/i

/** Codex's group-post consent key, beside the records it signs in the plugin's data folder. */
export const CONSENT_KEY_FILE = 'rine-post-consent.key'
const CONSENT_KEY = /(?<![\w.-])rine-post-consent\.key(?![\w.-])/i

/**
 * The consent key by its name, wherever it sits: named in a path, a Glob pattern, a Grep `glob` or a shell command, or a path that lands on it. A
 * wildcard that could expand to it is left to the host's guarded folders (Codex keeps it below `plugins`): this set does not know the plugin's data
 * folder, and a shape for the name anywhere would refuse every wildcard Glob.
 */
export const CONSENT_KEY_SECRETS: SecretSet = {
  names: CONSENT_KEY,
  isNamedInPaths: true,
  holds: (where) => where.slice(where.lastIndexOf('/') + 1).toLowerCase() === CONSENT_KEY_FILE,
  contains: () => false,
  shapes: [],
  isSpelled: () => false
}

export type SecretEnv = {
  home: string | undefined
  /** `RINE_OWNER_DIR`; the default owner dir under `home` applies when it is unset. */
  ownerDir: string | undefined
  /** The `owner_dir` hints of the config dirs' `identity.json`: where a project org's root sits. */
  ownerHints: readonly string[]
  /** The config dirs this session works from: the resolved one and `RINE_CONFIG_DIR`. */
  rineDirs: readonly string[]
}

/** The owner dirs where they really land: the env's or the default, each hint, and every entry of the owner store. */
export async function ownerSecrets(realPath: RealPath, env: SecretEnv): Promise<SecretSet> {
  const wanted = [env.ownerDir ?? (env.home === undefined ? undefined : `${env.home}/${OWNER_DIR}`), ...env.ownerHints]
  const roots: string[] = []
  for (const dir of wanted) {
    const root = dir === undefined ? undefined : await placed(realPath, dir)
    if (root !== undefined) roots.push(root)
  }
  const store = env.home === undefined ? undefined : await placed(realPath, `${env.home}/${OWNER_STORE}`)
  const all = store === undefined ? roots : [...roots, store]
  return {
    names: OWNER_FILE,
    isNamedInPaths: true,
    holds: (where) => all.some((root) => isUnder(where, root)),
    contains: (where) => all.some((root) => isUnder(root, where)),
    shapes: all.map((root) => shapeOf(segmentsOf(root), ANY, DEEP)),
    isSpelled: spelling(OWNER_DIR)
  }
}

/**
 * Every known dir's `keys/` and `profiles.json` where they really land: the session's dirs, `~/.config/rine` and each
 * entry of the identity store `~/.config/rine-ids`, plus any `.rine` by its path. A link is placed by its target, so a
 * path through a project's `.rine` link lands in the store entry the store rule covers.
 */
export async function agentSecrets(realPath: RealPath, env: SecretEnv): Promise<SecretSet> {
  const home = env.home
  const wanted = [...env.rineDirs, ...(home === undefined ? [] : [`${home}/${GLOBAL_DIR}`])]
  const dirs: string[] = []
  for (const dir of wanted) {
    const where = await placed(realPath, dir)
    if (where !== undefined) dirs.push(where)
  }
  const store = await identityStore(realPath, home)
  /** The names below the store: `[entry, ...]`, or null for a path outside it. */
  const below = (where: string): string[] | null =>
    store === undefined || !isUnder(where, store) || where.length <= store.length ? null : where.slice(store.length + 1).split('/')
  const holds = (where: string): boolean => {
    const parts = below(where)
    const isStoreSecret = parts !== null && (parts[1]?.toLowerCase() === 'keys' || (parts[1]?.toLowerCase() === 'profiles.json' && parts.length === 2))
    return isStoreSecret || PROJECT_KEYS.test(where) || dirs.some((dir) => isUnder(where, `${dir}/keys`) || isUnder(where, `${dir}/profiles.json`))
  }
  const contains = (where: string): boolean => {
    const parts = below(where)
    const isStoreRoot = store !== undefined && isUnder(store, where)
    return holds(where) || isStoreRoot || parts?.length === 1 || PROJECT_DIR.test(where) ||
      dirs.some((dir) => isUnder(`${dir}/keys`, where) || isUnder(`${dir}/profiles.json`, where))
  }
  const inside = (base: readonly Token[], ...lead: Token[]): Shape[] => [shapeOf(base, ...lead, 'keys', ANY, DEEP), shapeOf(base, ...lead, 'profiles.json')]
  const shapes = [...dirs.flatMap((dir) => inside(segmentsOf(dir))), ...(store === undefined ? [] : inside(segmentsOf(store), ANY)), ...inside([DEEP, PROJECT_DIR_NAME])]
  return { names: AGENT_FILE, isNamedInPaths: false, holds, contains, shapes, isSpelled: spelling(PROJECT_DIR_NAME, GLOBAL_DIR) }
}

/** The identity store `~/.config/rine-ids` where it really lands, or undefined with no home. */
function identityStore(realPath: RealPath, home: string | undefined): Promise<string | undefined> {
  return home === undefined ? Promise.resolve(undefined) : placed(realPath, `${home}/${IDENTITY_STORE}`)
}

/** `~/.config/rine/bound-dirs.json` where it really lands, or undefined with no home. */
export function boundDirsFile(realPath: RealPath, home: string | undefined): Promise<string | undefined> {
  return home === undefined ? Promise.resolve(undefined) : placed(realPath, `${home}/${GLOBAL_DIR}/bound-dirs.json`)
}
