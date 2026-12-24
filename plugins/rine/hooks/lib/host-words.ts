import { CONTROLS_TEXT } from './controls-text'
import type { SandboxWords } from './sandbox-notice'

/**
 * What the person types in their harness, and what the model is told about their controls: the model text names the entry
 * points that exist where the person is (Claude Code's slash commands, or another host's skills and terminal commands).
 */
export type HostWords = {
  /** Onboards a machine: what the person types. */
  setup: string
  /** Ends a mute: what the person types. */
  unmute: string
  /** Gives a project its own agent: what the person types. */
  identity: string
  /** The harness's launcher, for `RINE_AGENT=<name> <launcher>`. */
  launcher: string
  /** The paragraph on the person's controls (mute, wake lists), after the status line. */
  controls: string
  /** What the person does to let the agent post to this group without asking, after a post to it stopped: the commands, as the host has them. */
  postConsent: (handle: string) => string
  /** What the person types before the consent words (`once #g`, `withdraw all`, ...), as the listing's withdraw hint names it. */
  consentLine: string
  /** The host and how its sandbox is turned on, as the session-start sandbox notice names them. */
  sandbox: SandboxWords
}

const CLAUDE_CONSENT_LINE = '/rine post-consent'

const postConsentCommands = (handle: string): string =>
  `Allowing this prompt lets this one post through. To stop asking, the person types ${CLAUDE_CONSENT_LINE} ${handle} (always for this group) or ${CLAUDE_CONSENT_LINE} all (every group the agent is in now).`

export const CLAUDE_WORDS: HostWords = {
  setup: '/rine-setup',
  unmute: '/rine unmute',
  identity: '/rine-identity',
  launcher: 'claude',
  controls: CONTROLS_TEXT,
  postConsent: postConsentCommands,
  consentLine: CLAUDE_CONSENT_LINE,
  sandbox: { host: 'Claude Code', turnOn: "turn on Claude Code's sandbox as https://docs.rine.network/concepts/hardened-profile/ sets it (enabled, failIfUnavailable true, allowUnsandboxedCommands false, no excludedCommands)" }
}
