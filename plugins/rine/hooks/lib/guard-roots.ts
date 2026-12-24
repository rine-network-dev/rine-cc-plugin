import { placed, type RealPath } from './guard-paths'
import { GLOBAL_DIR, type SecretEnv } from './guard-secrets'
import { stateDir } from './refs'

/** What a guard needs to know of where the session lives: the rine dirs (as in `SecretEnv`) and the harness's own config dir with the names below it no tool may write. */
export type RootsEnv = Pick<SecretEnv, 'home' | 'rineDirs'> & { hostConfigDir: string | undefined; hostGuarded: readonly string[] }

/** Each dir where it really lands; undefined when one cannot be placed. */
async function placedAll(realPath: RealPath, dirs: readonly string[]): Promise<string[] | undefined> {
  const roots: string[] = []
  for (const dir of dirs) {
    const root = await placed(realPath, dir)
    if (root === undefined) return undefined
    roots.push(root)
  }
  return roots
}

/** Every rine dir a session may use: its own, and `~/.config/rine`. */
export const rineDirsOf = (env: Pick<RootsEnv, 'home' | 'rineDirs'>): string[] => [...env.rineDirs, ...(env.home === undefined ? [] : [`${env.home}/${GLOBAL_DIR}`])]

/** The harness's config dir: the one the host names, else `<home>/.claude`; undefined with neither. */
export const hostConfigDirOf = (env: Pick<RootsEnv, 'home' | 'hostConfigDir'>): string | undefined =>
  env.hostConfigDir ?? (env.home === undefined ? undefined : `${env.home}/.claude`)

/** The folders and files no tool may write into: `<RINE_DIR>/state/cc/` of the session's dirs and of `~/.config/rine`, and what the host names below its config dir (Claude Code: `plugins/store/`). */
export function protectedRoots(realPath: RealPath, env: RootsEnv): Promise<string[] | undefined> {
  const configDir = hostConfigDirOf(env)
  const hostNames = configDir === undefined ? [] : env.hostGuarded.map((name) => `${configDir}/${name}`)
  return placedAll(realPath, [...rineDirsOf(env).map(stateDir), ...hostNames])
}

/** The rine dirs themselves, the session's and `~/.config/rine`: a tool that writes anywhere below one is refused (a read is not). */
export const rineDirRoots = (realPath: RealPath, env: RootsEnv): Promise<string[] | undefined> => placedAll(realPath, rineDirsOf(env))
