import type { HostWords } from './host-words'
import { claim, claimPathOf, strandedNote } from './post-claim'
import type { Ports } from './ports'
import { covering, readConsent, updateConsentAt, type Consent, type ConsentAnchor, type GroupFacts } from './post-consent'
import type { FactsReader } from './post-facts'
import { isShellTool } from './guard'
import { postTargetsOf, senderOf, type PostSender, type PostTarget, type SendCall } from './post-target'
import { safeLine } from './sanitize'

/** The agent this session acts as, whose consent file the check reads: its id and, when known, its handle. */
type SessionAgent = { agentId: string; handle: string | null }

/**
 * Everything the check needs: the files and clock, what vouches for the consent file (`ConsentAnchor`) and where it is, whose it is, and the host's
 * words for how to allow.
 */
export type PostEnv = {
  ports: Pick<Ports, 'fs' | 'clock'>
  agent: SessionAgent
  anchor: ConsentAnchor
  consentPath: string
  words: HostWords
  facts: FactsReader
}

/** Why a group post stops: `refuse` on every host (a group post from the shell), `ask` where the host can ask the person (Codex refuses it too). */
export type PostStop = { kind: 'ask' | 'refuse'; reason: string }

const STAND_IN = '#group'

/** Whether a sender a call names is the session's agent: by id, by handle or by the name before its `@`, in any case. */
function isSessionAgent(ref: string, agent: SessionAgent): boolean {
  const named = ref.toLowerCase()
  const handle = agent.handle?.toLowerCase()
  return named === agent.agentId.toLowerCase() || (handle !== undefined && (named === handle || named === handle.split('@')[0]))
}

/** Why a post that names another sender, or one the plugin cannot read, stops: the consent file read is the session agent's, so it says nothing of theirs. */
function otherSender(sender: Exclude<PostSender, { kind: 'session' }>, agent: SessionAgent): string {
  const own = safeLine(agent.handle ?? agent.agentId, 80)
  const posts = sender.kind === 'named' ? `posts as ${safeLine(sender.ref, 80)}, not` : 'may not post'
  return `rine: this call ${posts} as the agent this session acts as (${own}), and group-post consent is checked only for that agent. To post as ${own}, use the rine_send tool without an agent.`
}

/** Why a group post from the shell is refused whatever the consent: the plugin checks consent only on the `rine_send` tool, whose fields it reads exactly. */
const fromShell = (what: string): string =>
  `rine: ${what}. A group post goes through the rine_send tool, where the person's group-post consent is checked, not through rine send in the shell: post with rine_send instead.`

/**
 * Spends the one-post entry that covered the post, on the file claimed away from its name (see `claim`) and moved back after, so two posts at once
 * never both spend it. False when nothing covers it any more, or the claim or the write failed. While a post spends, any other post reads no consent.
 * The move back never replaces a file the person wrote meanwhile: theirs is newer, so the claimed copy goes and their choice stands. Their write may carry
 * the one-post entry unspent (read before the claim), so the post then goes only when the file now at the name holds no one-post entry for the group.
 */
async function spendOnce(env: PostEnv, facts: GroupFacts, now: number): Promise<boolean> {
  const path = env.consentPath
  const claimed = claimPathOf(path, now)
  if (!(await claim(env.ports, path, claimed))) return false
  let isSpent = false
  try {
    let isCovered = false
    const done = await updateConsentAt(env.ports, env.anchor, claimed, (base: Consent) => {
      const again = covering(base, facts, now)
      isCovered = again.isCovered
      return again.spent ?? undefined
    })
    isSpent = isCovered && done.status !== 'failed'
  } finally {
    const isMoved = await env.ports.fs.moveOrDrop(claimed, path)
    if (!isMoved && isSpent) isSpent = covering(await readConsent(env.ports, env.anchor, path), facts, now).spent === null
  }
  return isSpent
}

/** Why a post to a group nothing covers stops, with how to bring back a consent file a stopped post left set aside (`strandedNote`). */
const refusal = async (env: PostEnv, facts: GroupFacts, now: number): Promise<string> => {
  const handle = safeLine(facts.handle, 80)
  const stranded = await strandedNote(env.ports, env.consentPath, now)
  return `rine: this posts to ${handle}, a group where nobody has said this agent may post without asking. ${env.words.postConsent(handle)}${stranded}`
}

/** One target's check: the reason it asks, null when nothing need cover it or a standing entry does, or the group a one-post entry covers. */
async function checkTarget(env: PostEnv, consent: Consent, now: number, target: PostTarget): Promise<string | GroupFacts | null> {
  const how = env.words.postConsent
  if (target.kind === 'unreadable') return `rine: this call sends to a recipient the plugin cannot read, and it may be a group. ${how(STAND_IN)}`
  const facts = await env.facts(target)
  if (facts === null) return null
  if (facts === 'unread') return `rine: ${safeLine(target.ref, 80)} could not be checked as a group, so a post to it asks first. ${how(safeLine(target.ref, 80))}`
  const covered = covering(consent, facts, now)
  return !covered.isCovered ? await refusal(env, facts, now) : covered.spent === null ? null : facts
}

/** The first group a shell line's sends reach, as the reason it is refused, or null when every send goes to an agent. */
async function shellPost(env: PostEnv, targets: readonly PostTarget[]): Promise<PostStop | null> {
  for (const target of targets) {
    if (target.kind === 'unreadable') return { kind: 'refuse', reason: fromShell('this rine send names a recipient the plugin cannot read, and it may be a group') }
    const facts = target.kind === 'group' ? { handle: target.ref } : await env.facts(target)
    if (facts === null) continue
    const what = facts === 'unread' ? `${safeLine(target.ref, 80)} could not be checked as a group` : `this rine send posts to ${safeLine(facts.handle, 80)}, a group`
    return { kind: 'refuse', reason: fromShell(what) }
  }
  return null
}

/**
 * Why a group post stops, or null when it goes through. A shell `rine send` to a group is refused whatever the consent (`fromShell`): its sender
 * and target are shell text, which a model can spell many ways, so the plugin reads consent only on the `rine_send` tool, whose fields it reads
 * exactly. There the post goes through when it is sent as the session's agent and the consent the person gave that agent covers the group; it
 * asks (Claude Code) or is refused (Codex) otherwise, and a post as another agent, or one whose sender cannot be read, stops. A closed group whose
 * roster changed since the person chose asks again unless they turned that off.
 */
export async function postConsentReason(env: PostEnv, e: SendCall): Promise<PostStop | null> {
  const targets = postTargetsOf(e)
  if (isShellTool(e.tool)) return shellPost(env, targets)
  const [target] = targets
  if (target === undefined) return null
  const ask = (reason: string): PostStop => ({ kind: 'ask', reason })
  const sender = senderOf(e)
  if (sender.kind === 'unreadable' || (sender.kind === 'named' && !isSessionAgent(sender.ref, env.agent))) return ask(otherSender(sender, env.agent))
  const consent = await readConsent(env.ports, env.anchor, env.consentPath)
  const now = await env.ports.clock.now()
  const checked = await checkTarget(env, consent, now, target)
  if (checked === null) return null
  if (typeof checked === 'string') return ask(checked)
  return (await spendOnce(env, checked, now)) ? null : ask(await refusal(env, checked, now))
}
