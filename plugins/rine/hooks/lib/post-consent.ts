import { digestHex, readSealed, updateSealed, type Sealer, type Updated } from './envelope'
import { isRecord, isSet } from './narrow'
import type { Ports, TrustPort } from './ports'
import { agentStatePath } from './refs'
import { plural } from './sanitize'

/** A one-post consent (`rine post-consent once #group` in the Codex chat) is good for this long. */
export const ONCE_TTL_MS = 10 * 60 * 1000
export const MAX_CONSENT_ENTRIES = 200

/** What the plugin knows of the group a post goes to. `digest` is the roster's (sorted member agent ids), null for an open group, which never asks again when its members change. */
export type GroupFacts = { id: string; handle: string; isOpen: boolean; digest: string | null }

/** Always for one group. A closed group's entry keeps the roster the person saw and asks again when it differs, unless `reask` is off. */
export type GroupConsent = { scope: 'group'; groupId: string; handle: string; reask: boolean; digest?: string }
/** Always, for the groups the agent was in when the person chose: a snapshot, so a group joined later asks once. `digests` holds the closed ones' rosters. */
export type AllConsent = { scope: 'all'; groupIds: string[]; digests: Record<string, string>; reask: boolean }
/** The next post to this group, within ten minutes, spent by that post. Codex has no prompt to allow, so this is its "just this post". `handle` names it in a listing. */
export type OnceConsent = { scope: 'once'; groupId: string; expiresAt: number; handle?: string }
export type ConsentEntry = GroupConsent | AllConsent | OnceConsent
export type Consent = { entries: ConsentEntry[] }

export const NO_CONSENT: Consent = { entries: [] }

const DIGEST = /^[0-9a-f]{64}$/
const isDigest = (value: unknown): value is string => typeof value === 'string' && DIGEST.test(value)

function entryOf(value: unknown): ConsentEntry | null {
  if (!isRecord(value)) return null
  if (value.scope === 'group' && isSet(value.groupId) && isSet(value.handle) && typeof value.reask === 'boolean') {
    return { scope: 'group', groupId: value.groupId, handle: value.handle, reask: value.reask, ...(isDigest(value.digest) ? { digest: value.digest } : {}) }
  }
  if (value.scope === 'once' && isSet(value.groupId) && typeof value.expiresAt === 'number' && Number.isFinite(value.expiresAt)) {
    return { scope: 'once', groupId: value.groupId, expiresAt: value.expiresAt, ...(isSet(value.handle) ? { handle: value.handle } : {}) }
  }
  if (value.scope === 'all' && Array.isArray(value.groupIds) && isRecord(value.digests) && typeof value.reask === 'boolean') {
    const groupIds = value.groupIds.filter(isSet)
    const digests = Object.entries(value.digests).filter(([id, digest]) => groupIds.includes(id) && isDigest(digest)) as [string, string][]
    return { scope: 'all', groupIds, digests: Object.fromEntries(digests), reask: value.reask }
  }
  return null
}

/** The entries a file holds that read as entries (anything else is dropped, so a bad entry covers nothing), the first `all` only; null when it is not a consent file. */
export function normalizeConsent(value: unknown): Consent | null {
  if (!isRecord(value) || !Array.isArray(value.entries)) return null
  const entries = value.entries.slice(0, MAX_CONSENT_ENTRIES).flatMap((raw) => entryOf(raw) ?? [])
  return { entries: entries.filter((entry, at) => entry.scope !== 'all' || entries.findIndex((other) => other.scope === 'all') === at) }
}

/** An open group always passes; a closed one passes while its roster is the one the person saw, or when asking again is off. */
const isRosterKept = (reask: boolean, saved: string | undefined, facts: GroupFacts): boolean => facts.isOpen || !reask || (saved !== undefined && saved === facts.digest)

/** A one-post entry is live from its writing until `ONCE_TTL_MS` later; one that lapses further out than that was not written by `withOnce`, and covers nothing. */
const isLive = (entry: OnceConsent, now: number): boolean => entry.expiresAt > now && entry.expiresAt <= now + ONCE_TTL_MS

/** Whether a standing entry, or a live one-post entry (which `spent` removes), lets a post to this group go without asking. */
export function covering(consent: Consent, facts: GroupFacts, now: number): { isCovered: boolean; spent: Consent | null } {
  const isStanding = consent.entries.some(
    (entry) =>
      (entry.scope === 'group' && entry.groupId === facts.id && isRosterKept(entry.reask, entry.digest, facts)) ||
      (entry.scope === 'all' && entry.groupIds.includes(facts.id) && isRosterKept(entry.reask, entry.digests[facts.id], facts))
  )
  if (isStanding) return { isCovered: true, spent: null }
  const once = consent.entries.findIndex((entry) => entry.scope === 'once' && entry.groupId === facts.id && isLive(entry, now))
  return once < 0 ? { isCovered: false, spent: null } : { isCovered: true, spent: { entries: consent.entries.filter((_, at) => at !== once) } }
}

/** The roster as `Audience.digest` of the pocket reads it: the member agent ids but the poster's own, sorted, one per line, hashed. */
export const rosterDigestOf = (memberIds: readonly string[], agentId: string): Promise<string> =>
  digestHex(memberIds.filter((id) => id !== agentId).sort().join('\n'))

const rosterOf = (facts: GroupFacts): { digest?: string } => (facts.isOpen || facts.digest === null ? {} : { digest: facts.digest })
const rosterEntry = (facts: GroupFacts): [string, string][] => {
  const { digest } = rosterOf(facts)
  return digest === undefined ? [] : [[facts.id, digest]]
}

export const withGroup = (consent: Consent, facts: GroupFacts, reask: boolean): Consent => ({
  entries: [
    ...consent.entries.filter((entry) => entry.scope !== 'group' || entry.groupId !== facts.id),
    { scope: 'group', groupId: facts.id, handle: facts.handle, reask, ...rosterOf(facts) }
  ]
})

export const withAll = (consent: Consent, groups: readonly GroupFacts[], reask: boolean): Consent => ({
  entries: [
    ...consent.entries.filter((entry) => entry.scope !== 'all'),
    { scope: 'all', groupIds: groups.map((group) => group.id), digests: Object.fromEntries(groups.flatMap((group) => rosterEntry(group))), reask }
  ]
})

/** A one-post entry for the group, in place of any earlier one and of every lapsed one. */
export const withOnce = (consent: Consent, group: Pick<GroupFacts, 'id' | 'handle'>, now: number): Consent => ({
  entries: [
    ...consent.entries.filter((entry) => entry.scope !== 'once' || (entry.groupId !== group.id && entry.expiresAt > now)),
    { scope: 'once', groupId: group.id, expiresAt: now + ONCE_TTL_MS, handle: group.handle }
  ]
})

/** Every entry for the group gone: its standing and one-post entries, and its place in an `all` snapshot (an `all` left with no group goes too). */
export const withoutGroup = (consent: Consent, groupId: string): Consent => ({
  entries: consent.entries.flatMap((entry): ConsentEntry[] => {
    if (entry.scope !== 'all') return entry.groupId === groupId ? [] : [entry]
    const groupIds = entry.groupIds.filter((id) => id !== groupId)
    const digests = Object.fromEntries(Object.entries(entry.digests).filter(([id]) => id !== groupId))
    return groupIds.length === 0 ? [] : [{ ...entry, groupIds, digests }]
  })
})

/** The id of a group an entry names by this handle (any case), for a withdrawal whose group can no longer be read. */
export const groupIdByHandle = (consent: Consent, handle: string): string | null =>
  consent.entries.find((entry): entry is GroupConsent | OnceConsent => entry.scope !== 'all' && entry.handle?.toLowerCase() === handle.toLowerCase())?.groupId ?? null

/** What each live entry lets through, as the person reads it: `#a (always)`, `#b (next post, 7 min left)`, `the 3 groups ... (always)`. */
export const listing = (consent: Consent, now: number): string[] =>
  consent.entries.flatMap((entry) => {
    if (entry.scope === 'group') return [`${entry.handle} (always${entry.reask ? '' : ', even when members change'})`]
    if (entry.scope === 'all') return [`the ${plural(entry.groupIds.length, 'group')} it was in when the person chose all (always)`]
    return isLive(entry, now) ? [`${entry.handle ?? entry.groupId} (next post, ${Math.max(1, Math.ceil((entry.expiresAt - now) / 60000))} min left)`] : []
  })

type FileIo = Pick<Ports, 'fs' | 'clock'>

/**
 * What makes a consent file the person's: Claude Code's host store holds the digest of the file the person last wrote (out of the model's reach), and
 * Codex's keyed MAC (its `keyedSealer`) is made only by the hook that reads the person's chat line. A file neither vouches for covers nothing.
 */
export type ConsentAnchor = { store: TrustPort } | { sealer: Sealer }

const sealerOf = (anchor: ConsentAnchor): Sealer | undefined => ('sealer' in anchor ? anchor.sealer : undefined)

/** Whether the anchor vouches for a body that opened under its sealer. */
const isVouched = async (anchor: ConsentAnchor, body: string): Promise<boolean> => !('store' in anchor) || (await anchor.store.load()).includes(await digestHex(body))

/** Where an agent's consent file lives in its rine dir (Claude Code's; Codex keeps its own under the plugin's data folder). */
export const consentPathOf = (rineDir: string, agentId: string): string => agentStatePath(rineDir, agentId, 'postConsent')

/** What the file at `path` lets through: nothing when it is absent, damaged, or not vouched for by the anchor. */
export async function readConsent(ports: FileIo, anchor: ConsentAnchor, path: string): Promise<Consent> {
  const sealed = await readSealed(ports, path, sealerOf(anchor))
  const consent = sealed.status === 'ok' ? normalizeConsent(sealed.value) : null
  if (sealed.status !== 'ok' || consent === null) return NO_CONSENT
  return (await isVouched(anchor, sealed.body)) ? consent : NO_CONSENT
}

/**
 * The person's edit (or the hook spending a one-post entry) of the consent file at `path`: the file itself, or the name a post claimed it under.
 * `edit` gets the consent the file holds, or an empty one when it is not vouched for (a grant replaces what an outside writer put there), and answers
 * the next consent, or undefined for no change. With a store the new digest is recorded beside the old before the write and alone once it read back.
 */
export async function updateConsentAt(ports: FileIo, anchor: ConsentAnchor, path: string, edit: (base: Consent) => Consent | undefined): Promise<Updated<Consent>> {
  const store = 'store' in anchor ? anchor.store : null
  const seen: { before: readonly string[]; next: string | null } = { before: [], next: null }
  const out = await updateSealed<Consent>(
    ports,
    path,
    async (current) => {
      const stored = current.status === 'ok' && (await isVouched(anchor, current.body)) ? normalizeConsent(current.value) : null
      const next = edit(stored ?? NO_CONSENT)
      if (next !== undefined && store !== null) {
        seen.before = await store.load()
        seen.next = await digestHex(JSON.stringify(next))
        await store.save([...seen.before, seen.next])
      }
      return next
    },
    undefined,
    sealerOf(anchor)
  )
  if (store !== null && seen.next !== null) await store.save(out.status === 'ok' ? [seen.next] : seen.before)
  return out
}
