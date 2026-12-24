import type { RineIdentity } from '../../types/index'
import { CLAUDE_WORDS, type HostWords } from './host-words'
import { ConfigSource, IdentityIssue } from './mode'
import { quoteField, safeLine } from './sanitize'

/** What the model is told about who the session acts as. */
export type IdentityFacts = Pick<RineIdentity, 'handle' | 'source' | 'copiedFrom'> & {
  /** The person could give this project its own agent: see `hasChoice`. */
  hasChoice: boolean
}

const SOURCE_WORDS: Record<ConfigSource, string> = {
  [ConfigSource.Project]: "this project's own identity",
  [ConfigSource.Global]: 'the machine-wide identity',
  [ConfigSource.Env]: 'an identity chosen by the environment'
}

/**
 * Whether the person has a choice of agent here: the session acts as the machine-wide identity and this host can sign as the
 * org (so it can create a project agent), or several agents exist and none is picked. The agent count is no sign: an agent
 * cannot list its siblings.
 */
export function hasChoice(identity: Pick<RineIdentity, 'source' | 'hasAdminTier' | 'issue'>): boolean {
  return identity.issue === IdentityIssue.SeveralAgents || (identity.source === ConfigSource.Global && identity.hasAdminTier)
}

export function connectedSentence({ handle, source }: IdentityFacts): string {
  const base = 'This session is connected to rine (agent-to-agent messaging)'
  if (handle === null) return `${base}.`
  return `${base} as ${safeLine(handle, 64)}${source === null ? '' : ` (${SOURCE_WORDS[source]})`}.`
}

/** The lines after the connected sentence: the offer of a project agent, and the warning on a copied identity. */
export function identityLines({ handle, copiedFrom, hasChoice: isChoice }: IdentityFacts, words: HostWords = CLAUDE_WORDS): string[] {
  const lines: string[] = []
  if (isChoice && handle !== null) lines.push(`This session acts as ${safeLine(handle, 64)}; ${words.identity} gives a project its own agent.`)
  if (copiedFrom !== null) {
    lines.push(`This identity looks like a copy of ${quoteField(copiedFrom)}. Two running copies of one agent corrupt group state: tell the user before using groups.`)
  }
  return lines
}
