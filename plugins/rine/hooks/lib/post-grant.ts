import { isAnyCaseId } from './refs'
import type { Ports } from './ports'
import {
  groupIdByHandle,
  listing,
  NO_CONSENT,
  ONCE_TTL_MS,
  readConsent,
  updateConsentAt,
  withAll,
  withGroup,
  withOnce,
  withoutGroup,
  type Consent,
  type ConsentAnchor,
  type GroupFacts
} from './post-consent'
import { createFactsReader, joinedGroups } from './post-facts'
import { plural, safeLine } from './sanitize'

/**
 * What the person chose at the keyboard: one group by its handle or id (always, or its next post only), every group the agent is in now, a
 * withdrawal of one group or of everything, or the list of what stands.
 */
export type ConsentSpec =
  | { scope: 'group'; ref: string; reask: boolean }
  | { scope: 'all'; reask: boolean }
  | { scope: 'once'; ref: string }
  | { scope: 'withdraw'; ref: string }
  | { scope: 'withdraw-all' }
  | { scope: 'list' }

/** The consent words both hosts take after `post-consent` (Claude Code's `/rine post-consent`, Codex's chat line `rine post-consent`). */
export const CONSENT_USAGE = 'once <#group> | <#group> | all [--no-reask] | withdraw <#group>|all'

const isGroupRef = (word: string | undefined): word is string => word !== undefined && ((word.startsWith('#') && word.length > 1) || isAnyCaseId(word))

/** The words after `post-consent` (lower-cased, split on blanks) as one choice (`CONSENT_USAGE`; none lists), or null when they are not understood. */
export function consentSpecOf(words: readonly string[]): ConsentSpec | null {
  const [first, second, ...rest] = words.filter((word) => word !== '')
  if (rest.length > 0) return null
  if (first === undefined) return { scope: 'list' }
  if (first === 'once') return isGroupRef(second) ? { scope: 'once', ref: second } : null
  if (first === 'withdraw') return second === 'all' ? { scope: 'withdraw-all' } : isGroupRef(second) ? { scope: 'withdraw', ref: second } : null
  if (second !== undefined && second !== '--no-reask') return null
  const reask = second === undefined
  if (first === 'all') return { scope: 'all', reask }
  return isGroupRef(first) ? { scope: 'group', ref: first, reask } : null
}

/** Where the consent file is and what vouches for it, the agent and dir group reads speak for, and what the person types before the consent words. */
export type GrantEnv = {
  ports: Pick<Ports, 'fs' | 'clock' | 'run'>
  anchor: ConsentAnchor
  consentPath: string
  rineDir: string
  agentId: string
  consentLine: string
}

/** The line to show the person, and whether it gave a consent the agent can now use (a failure, a withdrawal or a listing gives none). */
export type Granted = { text: string; isGranted: boolean }

const UNSAVED: Granted = { text: 'could not save: the state folder is read-only', isGranted: false }

const roster = (reask: boolean): string => (reask ? ' A closed group asks again when its members change.' : ' It will not ask again when members change.')

const edited = async (env: GrantEnv, edit: (base: Consent) => Consent | undefined, text: string, isGranted: boolean): Promise<Granted> =>
  (await updateConsentAt(env.ports, env.anchor, env.consentPath, edit)).status === 'failed' ? UNSAVED : { text, isGranted }

/** The group a reference names among those the agent can read, or null when it names none or could not be read. */
async function groupOf(env: GrantEnv, ref: string): Promise<GroupFacts | null> {
  const facts = await createFactsReader(env.ports, env)({ kind: 'group', ref })
  return facts === null || facts === 'unread' ? null : facts
}

const unreadGroup = (ref: string): Granted => ({ text: `${safeLine(ref, 60)} could not be read as a group this agent is in.`, isGranted: false })

async function grantGroup(env: GrantEnv, ref: string, reask: boolean): Promise<Granted> {
  const facts = await groupOf(env, ref)
  if (facts === null) return unreadGroup(ref)
  return edited(env, (base) => withGroup(base, facts, reask), `posts to ${safeLine(facts.handle, 80)} no longer ask.${facts.isOpen ? '' : roster(reask)}`, true)
}

async function grantOnce(env: GrantEnv, ref: string): Promise<Granted> {
  const facts = await groupOf(env, ref)
  if (facts === null) return unreadGroup(ref)
  const now = await env.ports.clock.now()
  const text = `the next post to ${safeLine(facts.handle, 80)} goes through without asking, within ${ONCE_TTL_MS / 60000} minutes.`
  return edited(env, (base) => withOnce(base, facts, now), text, true)
}

async function grantAll(env: GrantEnv, reask: boolean): Promise<Granted> {
  const groups: GroupFacts[] | null = await joinedGroups({ run: env.ports.run, agentId: env.agentId, rineDir: env.rineDir })
  if (groups === null) return { text: 'could not read the groups this agent is in; nothing changed.', isGranted: false }
  if (groups.length === 0) return { text: 'this agent is in no group now, so there is nothing to allow; nothing changed.', isGranted: false }
  const text = `posts to the ${plural(groups.length, 'group')} this agent is in now no longer ask; a group it joins later asks once.${roster(reask)}`
  return edited(env, (base) => withAll(base, groups, reask), text, true)
}

/** Drops every entry for the group: read by the CLI when it still can be, else by the handle an entry keeps, or by its id. Nothing to drop writes nothing. */
async function withdraw(env: GrantEnv, ref: string): Promise<Granted> {
  const facts = await groupOf(env, ref)
  const idOf = (base: Consent): string | null => facts?.id ?? groupIdByHandle(base, ref) ?? (isAnyCaseId(ref) ? ref.toLowerCase() : null)
  const edit = (base: Consent): Consent | undefined => {
    const id = idOf(base)
    const next = id === null ? base : withoutGroup(base, id)
    return JSON.stringify(next) === JSON.stringify(base) ? undefined : next
  }
  return edited(env, edit, `posts to ${safeLine(facts?.handle ?? ref, 80)} ask again.`, false)
}

/** What stands now, with the line that withdraws the first of it. */
async function list(env: GrantEnv): Promise<Granted> {
  const consent = await readConsent(env.ports, env.anchor, env.consentPath)
  const items = listing(consent, await env.ports.clock.now())
  if (items.length === 0) return { text: 'this agent posts without asking to no group.', isGranted: false }
  const target = consent.entries.flatMap((entry) => (entry.scope === 'group' ? [entry.handle] : []))[0] ?? 'all'
  return { text: `this agent posts without asking to: ${items.map((item) => safeLine(item, 100)).join(', ')}. Withdraw with: ${env.consentLine} withdraw ${safeLine(target, 80)}`, isGranted: false }
}

/** Carries out the person's choice and answers the line to show them. Run only from the person's own keystroke or chat line. */
export function grantConsent(env: GrantEnv, spec: ConsentSpec): Promise<Granted> {
  switch (spec.scope) {
    case 'group':
      return grantGroup(env, spec.ref, spec.reask)
    case 'all':
      return grantAll(env, spec.reask)
    case 'once':
      return grantOnce(env, spec.ref)
    case 'withdraw':
      return withdraw(env, spec.ref)
    case 'withdraw-all':
      return edited(env, (base) => (base.entries.length === 0 ? undefined : NO_CONSENT), 'all group-post consent for this agent is withdrawn.', false)
    case 'list':
      return list(env)
  }
}
