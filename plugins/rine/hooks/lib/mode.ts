import type { Ports } from './ports'
import { dirStatePath, isAgentId } from './refs'
import { isRecord, nonEmpty } from './narrow'
import type { RineIdentity, RineMode } from '../../types/index'

export const RINE_CLI_TESTED_FLOOR = '0.25.0'

export type ModeEnv = {
  /** The project the session belongs to: what the CLI walks up from to find a project identity. */
  projectDir: string
  isInteractive: boolean
}

export type Detected = { mode: RineMode; identity: RineIdentity }

export type PromptEvent = { permission_mode?: string; agent_id?: string }

const VERSION = /^\d+\.\d+\.\d+$/

/** Which rung of the CLI's resolution order chose the config dir. */
export const ConfigSource = { Env: 'env', Project: 'project', Global: 'global' } as const satisfies Record<string, NonNullable<RineIdentity['source']>>
export type ConfigSource = NonNullable<RineIdentity['source']>

type Resolved = Pick<RineIdentity, 'handle' | 'agentId' | 'configDir' | 'source' | 'copiedFrom' | 'hasAdminTier' | 'issue'>

/** What the CLI told the session about its identity: nothing yet. */
const NOBODY: Resolved = { handle: null, agentId: null, configDir: '', source: null, copiedFrom: null, hasAdminTier: false, issue: null }

/** What a session knows before the CLI has answered, and after a CLI that cannot. */
export const NO_IDENTITY: RineIdentity = { ...NOBODY, cliVersion: null, isBelowFloor: false, isStateWritable: true }

export function parseCliVersion(stdout: string): string | null {
  const raw = stdout.trim()
  const cut = raw.indexOf('-')
  const version = cut < 0 ? raw : raw.slice(0, cut)
  return VERSION.test(version) ? version : null
}

export function isBelowFloor(version: string | null): boolean {
  if (version === null) return false
  const have = version.split('.').map(Number)
  const want = RINE_CLI_TESTED_FLOOR.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const h = have[i] ?? 0
    const w = want[i] ?? 0
    if (h < w) return true
    if (h > w) return false
  }
  return false
}

/** Why a ready session has no agent: it cannot say which (several to pick from) or cannot ask (the CLI did not answer). */
export const IdentityIssue = { SeveralAgents: 'several-agents', Unreachable: 'unreachable' } as const satisfies Record<string, NonNullable<RineIdentity['issue']>>
export type IdentityIssue = NonNullable<RineIdentity['issue']>

type Asked = { isRegistered: boolean; identity: Resolved }

const UNREACHABLE: Asked = { isRegistered: true, identity: { ...NOBODY, issue: IdentityIssue.Unreachable } }

const sourceOf = (value: unknown): ConfigSource | null => Object.values(ConfigSource).find((source) => source === value) ?? null

/** The CLI walks up from the project dir, and answers for the dir it finds: the session never resolves one itself. */
const cliInit = (env: ModeEnv, timeoutMs: number) => ({ timeoutMs, env: { CLAUDE_PROJECT_DIR: env.projectDir } })

async function runJson(ports: Pick<Ports, 'run'>, argv: readonly string[], init: ReturnType<typeof cliInit>): Promise<Record<string, unknown> | null> {
  try {
    const result = await ports.run(argv, init)
    if (result.exitCode !== 0) return null
    const value: unknown = JSON.parse(result.stdout)
    return isRecord(value) ? value : null
  } catch {
    return null
  }
}

/** `rine --json whoami`: the dir, the rung that chose it and the agent, or why there is none. */
async function queryWhoami(ports: Pick<Ports, 'run'>, env: ModeEnv): Promise<Asked> {
  const record = await runJson(ports, ['rine', '--json', 'whoami'], cliInit(env, 5000))
  if (record === null) return UNREACHABLE
  const configDir = nonEmpty(record.config_dir)
  const source = sourceOf(record.source)
  if (configDir === null || source === null) return UNREACHABLE
  const where = { configDir, source }
  if (record.logged_in === false) return { isRegistered: false, identity: { ...NOBODY, ...where } }
  const copiedFrom = nonEmpty(record.copied_from)
  const hasAdminTier = isRecord(record.tiers) && nonEmpty(record.tiers.admin) !== null
  const agentId = nonEmpty(record.agent_id)
  if (agentId !== null) {
    if (!isAgentId(agentId)) return UNREACHABLE
    return { isRegistered: true, identity: { handle: nonEmpty(record.agent), agentId, ...where, copiedFrom, hasAdminTier, issue: null } }
  }
  // A principal with no agent is an org with several agents and none picked: asking again cannot change that.
  const issue = nonEmpty(record.principal) === null ? IdentityIssue.Unreachable : IdentityIssue.SeveralAgents
  return { isRegistered: true, identity: { ...NOBODY, ...where, copiedFrom, hasAdminTier, issue } }
}

/** The offline `rine --json identity list`: which dir this session acts from and the rung that chose it, and whether it is registered; null when it names none. */
async function queryCurrentDir(ports: Pick<Ports, 'run'>, env: ModeEnv): Promise<{ configDir: string; source: ConfigSource; isRegistered: boolean } | null> {
  const record = await runJson(ports, ['rine', '--json', 'identity', 'list'], cliInit(env, 3000))
  const entries = record !== null && Array.isArray(record.identities) ? (record.identities as unknown[]) : []
  const current = entries.find((entry) => isRecord(entry) && entry.current === true)
  const configDir = isRecord(current) ? nonEmpty(current.path) : null
  const source = isRecord(current) ? sourceOf(current.source) : null
  return !isRecord(current) || configDir === null || source === null ? null : { configDir, source, isRegistered: current.registered === true }
}

async function detectHeadless(ports: Pick<Ports, 'run'>, env: ModeEnv): Promise<Detected> {
  const found = await queryCurrentDir(ports, env)
  if (found === null) return { mode: 'headless', identity: NO_IDENTITY }
  return { mode: found.isRegistered ? 'headless' : 'unregistered', identity: { ...NO_IDENTITY, configDir: found.configDir, source: found.source } }
}

/** A CLI that cannot answer `whoami` may still name the dir offline; with the dir the session reads its prefs and the ask-admin latch instead of running without them. */
async function withOfflineDir(ports: Pick<Ports, 'run'>, env: ModeEnv, identity: Resolved): Promise<Resolved> {
  if (identity.issue !== IdentityIssue.Unreachable || identity.configDir !== '') return identity
  const found = await queryCurrentDir(ports, env)
  return found === null ? identity : { ...identity, configDir: found.configDir, source: found.source }
}

async function isWritable(ports: Pick<Ports, 'fs'>, configDir: string): Promise<boolean> {
  try {
    await ports.fs.write(dirStatePath(configDir, 'probe'), '1')
    return true
  } catch {
    return false
  }
}

export async function detectMode(ports: Ports, env: ModeEnv): Promise<Detected> {
  // No profile and no network in a headless session: it reads the identity store only.
  if (!env.isInteractive) return detectHeadless(ports, env)
  let cliVersion: string | null = null
  try {
    const result = await ports.run(['rine', '--version'], cliInit(env, 5000))
    if (result.exitCode === 0) cliVersion = parseCliVersion(result.stdout)
  } catch {
    return { mode: 'mcp-only', identity: NO_IDENTITY }
  }
  const asked = await queryWhoami(ports, env)
  const resolved = await withOfflineDir(ports, env, asked.identity)
  const { configDir } = resolved
  return {
    mode: asked.isRegistered ? 'ready' : 'unregistered',
    identity: {
      ...resolved,
      cliVersion,
      isBelowFloor: isBelowFloor(cliVersion),
      isStateWritable: configDir === '' || (await isWritable(ports, configDir))
    }
  }
}

export function permissionModeFrom(event: PromptEvent, current: string | null): string | null {
  if (nonEmpty(event.agent_id) !== null) return current
  return nonEmpty(event.permission_mode) ?? current
}
