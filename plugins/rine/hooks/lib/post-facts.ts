import { isRecord, isSet } from './narrow'
import type { Ports, RunPort } from './ports'
import { rosterDigestOf, type GroupFacts } from './post-consent'
import type { PostTarget } from './post-target'

const READ_MS = 4000
/** A group's facts are read again after this long: a roster read costs a CLI call, and the plugin's runs are rate-limited. */
const KEEP_MS = 30000

/**
 * The lead the CLI's group refusal opens with when the reference names no group the agent can read (`GROUP_NOT_FOUND_LEAD` in rine-core; pinned by
 * `tests/helpers_client_paths.py`). Only that answer says "no group"; any other failure (a timeout, a 5xx, a refused token) says nothing.
 */
export const GROUP_NOT_FOUND_LEAD = 'Group not found'

/** The agent the reads speak for, and the config dir its identity was read from: every read is pinned to it, as the session's own identity. */
export type Reader = { run: RunPort; agentId: string; rineDir: string }

/** The group a reference names; `unread` when it may be a group but could not be read; null when the CLI said it names no group the agent knows (an agent). */
export type FactsReader = (target: Exclude<PostTarget, { kind: 'unreadable' }>) => Promise<GroupFacts | 'unread' | null>

type Answer = { value: unknown } | { isMiss: boolean }

async function ask(who: Reader, argv: readonly string[]): Promise<Answer> {
  try {
    const done = await who.run(['rine', '--json', ...argv], { timeoutMs: READ_MS, env: { RINE_CONFIG_DIR: who.rineDir } })
    if (done.exitCode === 0) return { value: JSON.parse(done.stdout) as unknown }
    return { isMiss: done.stderr.split('\n').some((line) => line.startsWith(GROUP_NOT_FOUND_LEAD)) }
  } catch {
    return { isMiss: false }
  }
}

async function json(who: Reader, argv: readonly string[]): Promise<unknown> {
  const answer = await ask(who, argv)
  return 'value' in answer ? answer.value : null
}

async function rosterDigest(who: Reader, groupId: string): Promise<string | null> {
  const page = await json(who, ['group', 'members', groupId])
  if (!isRecord(page) || !Array.isArray(page.items)) return null
  return rosterDigestOf(page.items.flatMap((item) => (isRecord(item) && isSet(item.agent_id) ? [item.agent_id] : [])), who.agentId)
}

/** The facts of one `group get` / `group list` row: open groups need no roster, closed ones are read for theirs. */
async function factsOfRow(who: Reader, row: unknown): Promise<GroupFacts | 'unread'> {
  if (!isRecord(row) || !isSet(row.id) || !isSet(row.handle)) return 'unread'
  if (row.enrollment_policy === 'open') return { id: row.id, handle: row.handle, isOpen: true, digest: null }
  const digest = await rosterDigest(who, row.id)
  return digest === null ? 'unread' : { id: row.id, handle: row.handle, isOpen: false, digest }
}

/** A reference by its sigil is a group whatever the CLI answers; another is no group only when the CLI says so, and unread on any other failure. */
async function readFacts(who: Reader, ref: string, isSigiled: boolean): Promise<GroupFacts | 'unread' | null> {
  const answer = await ask(who, ['group', 'get', ref])
  if ('value' in answer) return factsOfRow(who, answer.value)
  return answer.isMiss && !isSigiled ? null : 'unread'
}

/** Every group the agent is seated in, with its facts; null when the list or any roster could not be read, so a grant never covers a group half-seen. */
export async function joinedGroups(who: Reader): Promise<GroupFacts[] | null> {
  const page = await json(who, ['group', 'list'])
  if (!isRecord(page) || !Array.isArray(page.items)) return null
  const mine = page.items.filter((row) => isRecord(row) && Array.isArray(row.member_agent_ids) && row.member_agent_ids.includes(who.agentId))
  const all = await Promise.all(mine.map((row) => factsOfRow(who, row)))
  return all.every((facts) => facts !== 'unread') ? (all as GroupFacts[]) : null
}

/** Reads `rine --json group get` (and, for a closed group, `group members`), keeping each answer but `unread` for a short while. */
export function createFactsReader(ports: Pick<Ports, 'run' | 'clock'>, who: Omit<Reader, 'run'>): FactsReader {
  const kept = new Map<string, { at: number; facts: GroupFacts | 'unread' | null }>()
  return async (target) => {
    const now = await ports.clock.now()
    const hit = kept.get(target.ref)
    if (hit !== undefined && now - hit.at < KEEP_MS) return hit.facts
    const facts = await readFacts({ ...who, run: ports.run }, target.ref, target.kind === 'group')
    if (facts !== 'unread') kept.set(target.ref, { at: now, facts })
    return facts
  }
}
