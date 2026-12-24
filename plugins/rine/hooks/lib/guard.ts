import { DEEP, segmentsOf, shapeOf } from './guard-glob'
import { launchDenial, type LauncherDeny } from './guard-launch'
import { expandHome, isManagedState, isUnder, MANAGED_NAMES, MANAGED_SHAPES, placed, type RealPath } from './guard-paths'
import { runsPluginEdit } from './guard-plugin-cmd'
import { removalOf, type Word } from './guard-remove'
import { hostConfigDirOf, protectedRoots, rineDirRoots, rineDirsOf } from './guard-roots'
import { agentSecrets, boundDirsFile, BOUND_DIRS_FILE, CONSENT_KEY_SECRETS, ownerSecrets, type SecretSet } from './guard-secrets'
import { hostConfigOf, wordPlacer, type HostConfigVariable } from './guard-spell'
import { runsOrgView } from './guard-tui'
import { writtenWords } from './guard-writes'
import { pathOf, placeAll, placeEach, placePattern, reachesGlob, removesManaged, writesInto, type Placed, type PlacedRemoval } from './guard-words'
import { nonEmpty } from './narrow'
import { segments, unquoted } from './shell-words'

/** The file tools the guard watches; `register.tsx` hooks each with `checkToolCall` and the `.catch` below. */
export const GUARDED_FILE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'] as const
/** The tools that run a shell `command`; each is held to the same checks as Bash. */
export const GUARDED_SHELL_TOOLS = ['Bash', 'Monitor', 'PowerShell'] as const
/** Codex's patch tool: it names no `file_path`, so the host adapter lists the paths the patch touches in `GuardInput.paths`. Not in `GUARDED_TOOLS`, which is Claude Code's registration. */
export const GUARDED_PATCH_TOOL = 'apply_patch'
/** The read tools the guard watches for the owner's secrets; they are never otherwise restricted. */
export const GUARDED_READ_TOOLS = ['Read', 'Grep', 'Glob'] as const

/** Every tool the guard hooks; `register.tsx` matches `tool.call` against it. */
export const GUARDED_TOOLS = new RegExp(`^(${[...GUARDED_FILE_TOOLS, ...GUARDED_READ_TOOLS, ...GUARDED_SHELL_TOOLS].join('|')})$`)

export const isShellTool = (tool: string): boolean => (GUARDED_SHELL_TOOLS as readonly string[]).includes(tool)

export const DENY_OWNER_SECRET = 'rine: the org root key and recovery phrase belong to the owner; they are never read or edited in a session.'
export const DENY_AGENT_SECRET = 'rine: agent keys and profiles belong to the identity; they are never read or edited in a session. Use rine identity show.'
export const DENY_CONSENT_KEY = 'rine: the group-post consent key signs what the person types in the chat; it is never read or edited in a session.'
export const DENY_BOUND_DIRS = 'rine: the registry of bound identity dirs is written only by rine identity commands, never edited in a session.'
export const DENY_ORG_VIEW = 'rine: the org view is for people, not the model; ask the user to run rine tui in their own terminal.'
export const DENY_PLUGIN_CMD = 'rine: the plugin settings are changed by the user in their own terminal (rine plugin mute, rine plugin unmute); ask the user to run it there.'
/** Where a Claude Code user changes the managed files; a host without `/rine` names its own place in `GuardEnv.managedFrom`. */
export const MANAGED_FROM_CLAUDE = '/rine'
export const denyManaged = (from: string): string => `rine: those files are managed from ${from}; ask the user to change them there.`
export const DENY_MANAGED = denyManaged(MANAGED_FROM_CLAUDE)
export const DENY_RINE_DIR = 'rine: files in the rine config dir are written only by rine commands, never edited in a session; run the rine command that does it.'
export const DENY_UNPLACED = 'rine: cannot tell where that path lands, so it is not written.'
export const DENY_GUARD_FAILED = 'rine: the file guard failed, so the call is not allowed.'

/** The `.catch` answer: a hook that throws is skipped unless the registration answers in its place. */
export function guardFailed(): { deny: string } {
  return { deny: DENY_GUARD_FAILED }
}

/**
 * `rineDirs`: the config dirs the session works from (the resolved one and `RINE_CONFIG_DIR`); the guard keeps their state folders and their keys and profiles from the model.
 * `hostConfigDir`: the harness's own config dir (Claude Code's, or Codex's); unset, `<home>/.claude` stands in. `hostGuarded`: the names below it no tool may write.
 * `hostConfigVariable`: the variable the harness reads that dir from; a shell word that spells it (`$CODEX_HOME`) is read as the dir.
 */
export type GuardEnv = {
  rineDirs: readonly string[]
  hostConfigDir: string | undefined
  hostConfigVariable?: HostConfigVariable
  hostGuarded: readonly string[]
  home: string | undefined
  /** `RINE_OWNER_DIR`; the default owner dir under `home` applies when it is unset. */
  ownerDir: string | undefined
  /** The `owner_dir` hints of the config dirs' `identity.json`. */
  ownerHints: readonly string[]
  /** The session folder: a relative path or shell word is read from here. */
  cwd: string | undefined
  /** Where the person changes the managed files, named in the refusal; unset reads as Claude Code's `/rine`. */
  managedFrom?: string
  /** The harness launchers the model's shell may not run, with the refusal (Codex's own `codex`); unset denies none. */
  deniedLaunchers?: LauncherDeny
}
/** `paths`: the paths an `apply_patch` call touches, as its adapter read them out of the patch text. */
export type GuardInput = { tool: string; file_path?: unknown; notebook_path?: unknown; command?: unknown; paths?: unknown; path?: unknown; pattern?: unknown; glob?: unknown }
export type GuardVerdict = { deny: string } | null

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
type Reach = Placed & { removals: PlacedRemoval[]; lines: string[][]; writes: string[]; intos: PlacedRemoval[] }
const NOTHING: Reach = { lands: [], globs: [], removals: [], lines: [], writes: [], intos: [] }

/**
 * What a shell command or a Glob pattern names. A shell word is read as spelled: quotes dropped, `~`, `$HOME` and the config-folder variables (the
 * harness's own included) filled in in their plain `$X`/`${X}` form, and a relative word read from the session folder and each folder a `cd` on the
 * line moves to (see `wordPlacer`); a wildcard in it is an ordinary character, so no glob is expanded. The shell text is a tripwire for a cooperating
 * model; the host's sandbox is the boundary. A Glob pattern is read from the tool's `path`; its wildcards cross a hidden name on
 * the way to a name it spells (the tool matches hidden names).
 */
async function reachOf(realPath: RealPath, env: GuardEnv, e: GuardInput): Promise<Reach> {
  if (e.tool === 'Glob' && typeof e.pattern === 'string') {
    const from = typeof e.path === 'string' ? landing(e.tool, e.path, env) : env.cwd
    const pattern = pathOf(expandHome(e.pattern, env.home), from)
    return pattern === undefined ? NOTHING : { ...NOTHING, ...(await placePattern(realPath, pattern)) }
  }
  if (!isShellTool(e.tool) || typeof e.command !== 'string') return NOTHING
  const lines = segments(e.command)
  const hostConfig = hostConfigOf(hostConfigDirOf(env), env.hostConfigVariable)
  const pathsFor = wordPlacer(lines, { home: env.home, cwd: env.cwd, rineDirs: rineDirsOf(env), hostConfig })
  const commands = lines.map((words) => words.map((raw): Word => ({ raw, paths: pathsFor(raw) })))
  const paths = commands.flat().flatMap((word) => word.paths)
  const removals = commands.flatMap((words) => removalOf(words) ?? [])
  const written = writtenWords(e.command)
  const intos = await placeEach(realPath, written.into.map(({ folder, names }) => ({ paths: pathsFor(folder), names })))
  return { ...NOTHING, lands: await placeAll(realPath, paths), lines, writes: await placeAll(realPath, written.files.flatMap(pathsFor)), intos, removals: await placeEach(realPath, removals) }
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

const managedVerdict = (env: GuardEnv): GuardVerdict => ({ deny: denyManaged(env.managedFrom ?? MANAGED_FROM_CLAUDE) })

/** The verdict on a shell command that reaches no secret: the org view and the managed files are refused, so is a remover that takes one away with its folder, and so is a write into a rine dir (any write `writtenWords` reads, or a remover; reading stays open). */
function shellVerdict(env: GuardEnv, { e, reach, text }: Call, roots: readonly string[], rineRoots: readonly string[]): GuardVerdict {
  const command = typeof e.command === 'string' ? e.command : ''
  if (runsOrgView(reach.lines)) return { deny: DENY_ORG_VIEW }
  if (runsPluginEdit(command)) return { deny: DENY_PLUGIN_CMD }
  const launch = launchDenial(command, env.deniedLaunchers)
  if (launch !== null) return launch
  if (BOUND_DIRS_FILE.test(command)) return { deny: DENY_BOUND_DIRS }
  const shapes = [...MANAGED_SHAPES, ...roots.map((root) => shapeOf([], ...segmentsOf(root), DEEP))]
  const isNamed = MANAGED_NAMES.some((name) => command.includes(name) || text.includes(name))
  const isManaged = isNamed || reach.lands.some((land) => isManagedState(land) || roots.some((root) => isUnder(land, root))) || removesManaged(reach.removals, roots, shapes)
  if (isManaged) return managedVerdict(env)
  const written = [...reach.writes, ...reach.removals.flatMap((removal) => removal.lands)]
  return written.some((land) => rineRoots.some((root) => isUnder(land, root))) || writesInto(reach.intos, rineRoots) ? { deny: DENY_RINE_DIR } : null
}

/** The verdict on one call of a file, read or shell tool (see `checkToolCall`). */
async function checkCall(realPath: RealPath, env: GuardEnv, e: GuardInput): Promise<GuardVerdict> {
  const target = targetOf(e)
  const where = target === undefined ? undefined : await placed(realPath, landing(e.tool, target, env))
  const call: Call = { e, where, reach: await reachOf(realPath, env, e), text: typeof e.command === 'string' ? unquoted(e.command) : '' }
  const [owner, agent] = [await ownerSecrets(realPath, env), await agentSecrets(realPath, env)]
  if (reaches(call, owner)) return { deny: DENY_OWNER_SECRET }
  if (reaches(call, agent)) return { deny: DENY_AGENT_SECRET }
  if (reaches(call, CONSENT_KEY_SECRETS)) return { deny: DENY_CONSENT_KEY }
  const [roots, rineRoots] = [await protectedRoots(realPath, env), await rineDirRoots(realPath, env)]
  if (isShellTool(e.tool)) return shellVerdict(env, call, roots ?? [], rineRoots ?? [])
  if (isReadTool(e.tool)) {
    if (where !== undefined || target === undefined) return null
    return owner.isSpelled(target) ? { deny: DENY_OWNER_SECRET } : agent.isSpelled(target) ? { deny: DENY_AGENT_SECRET } : null
  }
  if (where === undefined || roots === undefined || rineRoots === undefined) return { deny: DENY_UNPLACED }
  const registry = await boundDirsFile(realPath, env.home)
  if (registry !== undefined && isUnder(where, registry)) return { deny: DENY_BOUND_DIRS }
  if (isManagedState(where) || roots.some((root) => isUnder(where, root))) return managedVerdict(env)
  return rineRoots.some((root) => isUnder(where, root)) ? { deny: DENY_RINE_DIR } : null
}

/**
 * An `apply_patch` call writes every path it lists, each held to the file-tool checks; a call that lists none, or one that cannot be placed, is refused.
 * A path is resolved as Codex's `PathUri::join` resolves it: from the session folder, `..` folded by name, and `~` an ordinary name (Codex never expands it).
 */
async function checkPatch(realPath: RealPath, env: GuardEnv, e: GuardInput): Promise<GuardVerdict> {
  const listed = Array.isArray(e.paths) ? e.paths : []
  if (listed.length === 0) return { deny: DENY_UNPLACED }
  for (const path of listed) {
    const target = nonEmpty(path)
    const at = target === null ? undefined : pathOf(target, env.cwd)
    const verdict = at === undefined ? { deny: DENY_UNPLACED } : await checkCall(realPath, env, { tool: 'Write', file_path: at })
    if (verdict !== null) return verdict
  }
  return null
}

/**
 * Denies any call that reaches the owner's secrets, an identity's keys and profiles or Codex's consent key, a file tool that lands under a state folder, the plugin store or
 * the bound-dirs registry, or whose path cannot be placed, an `apply_patch` that lists such a path, and a shell command that names the managed files or
 * runs the org view, a `rine plugin` edit or a launcher the host denies. A shell command is read as typed (see `reachOf`): an accident catcher, not a boundary. Rejects when `realPath` throws; the registration's `.catch` denies.
 */
export const checkToolCall = (realPath: RealPath, env: GuardEnv, e: GuardInput): Promise<GuardVerdict> =>
  e.tool === GUARDED_PATCH_TOOL ? checkPatch(realPath, env, e) : checkCall(realPath, env, e)
