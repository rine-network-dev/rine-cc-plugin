import { DEEP, segmentsOf, shapeOf } from './guard-glob'
import { expandHome, isManagedState, isUnder, MANAGED_NAMES, MANAGED_SHAPES, placed, PLUGIN_STORE, type RealPath } from './guard-paths'
import { removalOf, type Word } from './guard-remove'
import { agentSecrets, boundDirsFile, BOUND_DIRS_FILE, ownerSecrets, type SecretSet } from './guard-secrets'
import { runsOrgView } from './guard-tui'
import { pathOf, placeAll, placePattern, reachesGlob, removesManaged, type Placed, type PlacedRemoval } from './guard-words'
import { stateDir } from './refs'
import { homed, segments, unquoted } from './shell-words'

/** The file tools the guard watches; `register.tsx` hooks each with `checkToolCall` and the `.catch` below. */
export const GUARDED_FILE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'] as const
/** The tools that run a shell `command`; each is held to the same checks as Bash. */
export const GUARDED_SHELL_TOOLS = ['Bash', 'Monitor', 'PowerShell'] as const
/** The read tools the guard watches for the owner's secrets; they are never otherwise restricted. */
export const GUARDED_READ_TOOLS = ['Read', 'Grep', 'Glob'] as const

/** Every tool the guard hooks; `register.tsx` matches `tool.call` against it. */
export const GUARDED_TOOLS = new RegExp(`^(${[...GUARDED_FILE_TOOLS, ...GUARDED_READ_TOOLS, ...GUARDED_SHELL_TOOLS].join('|')})$`)

export const isShellTool = (tool: string): boolean => (GUARDED_SHELL_TOOLS as readonly string[]).includes(tool)

export const DENY_OWNER_SECRET = 'rine: the org root key and recovery phrase belong to the owner; they are never read or edited in a session.'
export const DENY_AGENT_SECRET = 'rine: agent keys and profiles belong to the identity; they are never read or edited in a session. Use rine identity show.'
export const DENY_BOUND_DIRS = 'rine: the registry of bound identity dirs is written only by rine identity commands, never edited in a session.'
export const DENY_ORG_VIEW = 'rine: the org view is for people, not the model; ask the user to run rine tui in their own terminal.'
export const DENY_MANAGED = 'rine: those files are managed from /rine; ask the user to change them there.'
export const DENY_UNPLACED = 'rine: cannot tell where that path lands, so it is not written.'
export const DENY_GUARD_FAILED = 'rine: the file guard failed, so the call is not allowed.'

/** The `.catch` answer: a hook that throws is skipped unless the registration answers in its place. */
export function guardFailed(): { deny: string } {
  return { deny: DENY_GUARD_FAILED }
}

/** `rineDirs`: the config dirs the session works from (the resolved one and `RINE_CONFIG_DIR`); the guard keeps their state folders and their keys and profiles from the model. */
export type GuardEnv = {
  rineDirs: readonly string[]
  claudeConfigDir: string | undefined
  home: string | undefined
  /** `RINE_OWNER_DIR`; the default owner dir under `home` applies when it is unset. */
  ownerDir: string | undefined
  /** The `owner_dir` hints of the config dirs' `identity.json`. */
  ownerHints: readonly string[]
  /** The session folder: a relative path or shell word is read from here. */
  cwd: string | undefined
}
export type GuardInput = {
  tool: string
  file_path?: unknown
  notebook_path?: unknown
  command?: unknown
  path?: unknown
  pattern?: unknown
  glob?: unknown
}
export type GuardVerdict = { deny: string } | null

/** The folders no tool may write into: `<RINE_DIR>/state/cc/` of the session's dirs and of `~/.config/rine`, and `<CLAUDE_CONFIG_DIR>/plugins/store/`. */
async function protectedRoots(realPath: RealPath, env: GuardEnv): Promise<string[] | undefined> {
  const configDir = env.claudeConfigDir ?? (env.home === undefined ? undefined : `${env.home}/.claude`)
  const global = env.home === undefined ? [] : [`${env.home}/.config/rine`]
  const dirs = [...[...env.rineDirs, ...global].map(stateDir), ...(configDir === undefined ? [] : [`${configDir}/${PLUGIN_STORE}`])]
  const roots: string[] = []
  for (const dir of dirs) {
    const root = await placed(realPath, dir)
    if (root === undefined) return undefined
    roots.push(root)
  }
  return roots
}

function targetOf(e: GuardInput): string | undefined {
  const path = e.tool === 'NotebookEdit' ? e.notebook_path : e.file_path ?? e.path
  return typeof path === 'string' ? path : undefined
}

const isReadTool = (tool: string): boolean => (GUARDED_READ_TOOLS as readonly string[]).includes(tool)

/** The path a tool names, as it opens: `~` spelled out, and for a read tool a relative path read from the session folder. */
function landing(tool: string, target: string, env: GuardEnv): string {
  const path = expandHome(target, env.home)
  const isRelative = isReadTool(tool) && env.cwd?.startsWith('/') === true && !/^[/~\\]|^[A-Za-z]:/.test(path)
  return isRelative ? `${env.cwd}/${path}` : path
}

/** What the words of a call reach: the plain paths where they land, a Glob pattern by what it could expand to, and per remover what it deletes or moves away. */
type Reach = Placed & { removals: PlacedRemoval[]; lines: string[][] }
const NOTHING: Reach = { lands: [], globs: [], removals: [], lines: [] }

/**
 * What a shell command or a Glob pattern names. A shell word is read as spelled: quotes dropped, `~` and `$HOME` filled in, and a relative word read
 * from the session folder; a wildcard in it is an ordinary character, so a word that holds a secret is found by the folders it spells and no glob is
 * expanded. A Glob pattern is read from the tool's `path`; its wildcards cross a hidden name on the way to a name it spells (the tool matches hidden names).
 */
async function reachOf(realPath: RealPath, env: GuardEnv, e: GuardInput): Promise<Reach> {
  if (e.tool === 'Glob' && typeof e.pattern === 'string') {
    const from = typeof e.path === 'string' ? landing(e.tool, e.path, env) : env.cwd
    const pattern = pathOf(expandHome(e.pattern, env.home), from)
    return pattern === undefined ? NOTHING : { ...NOTHING, ...(await placePattern(realPath, pattern)) }
  }
  if (!isShellTool(e.tool) || typeof e.command !== 'string') return NOTHING
  const lines = segments(e.command)
  const commands = lines.map((words) => words.map((raw): Word => ({ raw, path: pathOf(homed(raw, env.home), env.cwd) })))
  const paths = commands.flat().flatMap(({ path }) => (path === undefined ? [] : [path]))
  const removals = commands.flatMap((words) => removalOf(words) ?? [])
  return { ...NOTHING, lands: await placeAll(realPath, paths), lines, removals: await Promise.all(removals.map(async ({ paths: removed, names }) => ({ lands: await placeAll(realPath, removed), names }))) }
}

type Call = { e: GuardInput; where: string | undefined; reach: Reach; text: string }

/**
 * Whether the call reaches a family of secrets. A file path is matched by name (where the set says so) and by where it really lands (symbolic
 * links followed); a Grep or Glob `path` that contains a secret is refused too, since a search from there reads it. A Grep regex is content, not a path,
 * and is not matched. A shell command is matched by name with its quotes dropped, and word by word by where each word lands; a Glob pattern by
 * what it could expand to.
 */
function reaches({ e, where, reach, text }: Call, secrets: SecretSet): boolean {
  const paths = secrets.isNamedInPaths ? [targetOf(e), e.tool === 'Glob' ? e.pattern : undefined, e.tool === 'Grep' ? e.glob : undefined] : []
  if ([...paths, e.command, text].some((v) => typeof v === 'string' && secrets.names.test(v))) return true
  const isSearch = e.tool === 'Grep' || e.tool === 'Glob'
  if (where !== undefined && (secrets.holds(where) || (isSearch && secrets.contains(where)))) return true
  return reach.lands.some((land) => secrets.holds(land)) || reachesGlob(reach.globs, secrets.shapes)
}

/** The verdict on a shell command that reaches no secret: the org view and the managed files are refused, and so is a remover that takes one away with its folder. */
function shellVerdict({ e, reach, text }: Call, roots: readonly string[]): GuardVerdict {
  const command = typeof e.command === 'string' ? e.command : ''
  if (runsOrgView(reach.lines)) return { deny: DENY_ORG_VIEW }
  if (BOUND_DIRS_FILE.test(command)) return { deny: DENY_BOUND_DIRS }
  const shapes = [...MANAGED_SHAPES, ...roots.map((root) => shapeOf([], ...segmentsOf(root), DEEP))]
  const isNamed = MANAGED_NAMES.some((name) => command.includes(name) || text.includes(name))
  const isManaged = isNamed || reach.lands.some((land) => isManagedState(land) || roots.some((root) => isUnder(land, root))) || removesManaged(reach.removals, roots, shapes)
  return isManaged ? { deny: DENY_MANAGED } : null
}

/**
 * Denies any call that reaches the owner's secrets or an identity's keys and profiles, a file tool that lands under a state folder, the plugin store or
 * the bound-dirs registry, or whose path cannot be placed, and a shell command that names the managed files or runs the org view. A shell command is
 * read as typed (see `reachOf`): an accident catcher, not a boundary. Rejects when `realPath` throws; the registration's `.catch` denies.
 */
export async function checkToolCall(realPath: RealPath, env: GuardEnv, e: GuardInput): Promise<GuardVerdict> {
  const target = targetOf(e)
  const where = target === undefined ? undefined : await placed(realPath, landing(e.tool, target, env))
  const call: Call = { e, where, reach: await reachOf(realPath, env, e), text: typeof e.command === 'string' ? unquoted(e.command) : '' }
  const [owner, agent] = [await ownerSecrets(realPath, env), await agentSecrets(realPath, env)]
  if (reaches(call, owner)) return { deny: DENY_OWNER_SECRET }
  if (reaches(call, agent)) return { deny: DENY_AGENT_SECRET }
  const roots = await protectedRoots(realPath, env)
  if (isShellTool(e.tool)) return shellVerdict(call, roots ?? [])
  if (isReadTool(e.tool)) {
    if (where !== undefined || target === undefined) return null
    return owner.isSpelled(target) ? { deny: DENY_OWNER_SECRET } : agent.isSpelled(target) ? { deny: DENY_AGENT_SECRET } : null
  }
  if (where === undefined || roots === undefined) return { deny: DENY_UNPLACED }
  const registry = await boundDirsFile(realPath, env.home)
  if (registry !== undefined && isUnder(where, registry)) return { deny: DENY_BOUND_DIRS }
  return isManagedState(where) || roots.some((root) => isUnder(where, root)) ? { deny: DENY_MANAGED } : null
}
