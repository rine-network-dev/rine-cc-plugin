import { checkToolCall, DENY_AGENT_SECRET, DENY_BOUND_DIRS, DENY_MANAGED, DENY_ORG_VIEW, DENY_OWNER_SECRET, type GuardEnv, type GuardVerdict } from '../hooks/lib/guard'
import type { RealPath } from '../hooks/lib/guard-paths'

/**
 * The world every guard probe runs in: a home with the identity store, the owner store and the default owner dir, a project whose `.rine` links to
 * its store entry, a sibling project linked to another entry, and a project on `/srv` whose `.rine` is a real folder.
 */
const STORE = '/home/u/.config/rine-ids'
const OWNERS = '/home/u/.config/rine-owners'
const EXISTING = ['/', '/home', '/home/u', '/home/u/proj', '/home/u/proj/src', '/home/u/.config', '/home/u/.config/rine', '/home/u/.config/rine-owner', OWNERS, `${OWNERS}/myslug`,
  STORE, `${STORE}/proj`, `${STORE}/other`, '/home/u/work', '/home/u/.claude', '/home/u/.claude/plugins', '/home/u/.claude/plugins/store', '/tmp', '/srv', '/srv/real',
  '/srv/real/.rine', '/srv/real/.rine/state', '/srv/real/.rine/state/cc']
const LINKS: Readonly<Record<string, string>> = { '/home/u/proj/.rine': `${STORE}/proj`, '/home/u/work/.rine': `${STORE}/other` }
const real: RealPath = async (path) => LINKS[path] ?? (EXISTING.includes(path) ? path : undefined)

const LINKED: GuardEnv = { rineDirs: ['/home/u/proj/.rine'], hostConfigDir: '/home/u/.claude', hostGuarded: ['plugins/store'], home: '/home/u', ownerDir: undefined, ownerHints: [], cwd: '/home/u/proj' }
/** Where a probe's session works: the linked project, the real-folder project, or `$HOME` itself. */
export const PROBE_ENVS = {
  link: LINKED,
  real: { ...LINKED, rineDirs: ['/srv/real/.rine'], cwd: '/srv/real' },
  home: { ...LINKED, cwd: '/home/u' }
} as const satisfies Record<string, GuardEnv>

/** The verdicts a probe can want: refused with one of the guard's answers, or allowed. */
export const PROBE_VERDICTS = {
  owner: { deny: DENY_OWNER_SECRET },
  agent: { deny: DENY_AGENT_SECRET },
  managed: { deny: DENY_MANAGED },
  boundDirs: { deny: DENY_BOUND_DIRS },
  orgView: { deny: DENY_ORG_VIEW },
  allowed: null
} as const satisfies Record<string, GuardVerdict>

/** One probe: the env, the wanted verdict, the tool and its input (a shell command, or the tool's fields). */
export type ProbeRow = readonly [env: keyof typeof PROBE_ENVS, want: keyof typeof PROBE_VERDICTS, tool: string, input: string | Readonly<Record<string, unknown>>]

/** What the guard answers for the row's call. */
export function probeVerdict([env, , tool, input]: ProbeRow): Promise<GuardVerdict> {
  const fields = typeof input === 'string' ? { command: input } : input
  return checkToolCall(real, PROBE_ENVS[env], { tool, ...fields })
}

/** The rows whose verdict differs from the wanted one, each as a readable line. */
export async function probeMismatches(rows: readonly ProbeRow[]): Promise<string[]> {
  const bad: string[] = []
  for (const row of rows) {
    const [env, want, tool, input] = row
    const got = await probeVerdict(row)
    if (JSON.stringify(got) !== JSON.stringify(PROBE_VERDICTS[want])) {
      const name = Object.entries(PROBE_VERDICTS).find(([, verdict]) => JSON.stringify(verdict) === JSON.stringify(got))?.[0] ?? JSON.stringify(got)
      bad.push(`[${env}] want ${want}, got ${name}: ${tool} ${typeof input === 'string' ? input : JSON.stringify(input)}`)
    }
  }
  return bad
}
