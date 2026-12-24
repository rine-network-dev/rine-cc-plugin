import { CLAUDE_WORDS } from '../lib/host-words'
import { postConsentReason, type PostStop } from '../lib/post-gate'
import { consentPathOf } from '../lib/post-consent'
import { createFactsReader, type FactsReader } from '../lib/post-facts'
import { postTargetsOf, type SendCall } from '../lib/post-target'
import type { Core } from './core'

const NOT_READY = 'rine: this call may post to a group, but the plugin has no agent for this session yet, so it cannot tell whether the group may be posted to without asking.'

const askUncheckable = (error: unknown): PostStop => ({
  kind: 'ask',
  reason: `rine could not check this post against the group consent (${error instanceof Error ? error.message : String(error)}). Approve it only if you meant to post to a group.`
})

/**
 * The group-post check of `classic.PreToolUse`: why the call stops (`PostStop`), or null to let it through. A call that is no group post costs
 * nothing; a shell send to a group is refused; a `rine_send` reads the person's consent file for the session's agent, and one sent as another
 * agent asks. Anything that throws while checking asks, with the error's message.
 */
export function createPostGate({ ports, host, live, mem }: Pick<Core, 'ports' | 'host' | 'live' | 'mem'>): (e: SendCall) => Promise<PostStop | null> {
  let reader: { agentId: string; rineDir: string; facts: FactsReader } | null = null
  return async (e) => {
    try {
      if (postTargetsOf(e).length === 0) return null
      const now = live()
      if (now === null) return { kind: 'ask', reason: NOT_READY }
      if (reader?.agentId !== now.agentId || reader.rineDir !== now.rineDir) reader = { agentId: now.agentId, rineDir: now.rineDir, facts: createFactsReader(ports, now) }
      const consent = { anchor: { store: now.consentTrust }, consentPath: consentPathOf(now.rineDir, now.agentId) }
      const { identity } = mem.get()
      const agent = { agentId: now.agentId, handle: identity.agentId === now.agentId ? identity.handle : null }
      return await postConsentReason({ ports, agent, ...consent, words: host.words ?? CLAUDE_WORDS, facts: reader.facts }, e)
    } catch (error) {
      return askUncheckable(error)
    }
  }
}
