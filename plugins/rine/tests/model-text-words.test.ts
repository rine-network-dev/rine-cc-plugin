import { expect, test } from 'claude-code/testing'
import { CLAUDE_WORDS, type HostWords } from '../hooks/lib/host-words'
import { composeSection, type ComposeContext } from '../hooks/lib/model-text'
import { IdentityIssue } from '../hooks/lib/mode'

/** The words of a host with no slash commands: skills and terminal commands. */
const OTHER: HostWords = { setup: '$setup-skill', unmute: '`tool unmute` in a terminal', identity: '$identity-skill', launcher: 'otherhost', controls: 'OTHER CONTROLS', postConsent: () => 'OTHER POST CONSENT', consentLine: 'other post-consent', sandbox: { host: 'Other', turnOn: 'turn its sandbox on' } }

const BASE: ComposeContext = {
  mode: 'ready',
  handle: 'alice@acme.rine.network',
  source: null,
  copiedFrom: null,
  hasChoice: true,
  isPreview: false,
  isMuted: false,
  cliVersion: '0.30.0',
  isBelowFloor: false,
  issue: null
}

const SLASH = /\/rine/

test('test_composeSection_otherHostWords_namesNoSlashCommandInAnyMode', () => {
  const contexts: ComposeContext[] = [
    BASE,
    { ...BASE, isMuted: true },
    { ...BASE, mode: 'unregistered' },
    { ...BASE, mode: 'mcp-only' },
    { ...BASE, issue: IdentityIssue.SeveralAgents }
  ]
  for (const ctx of contexts) {
    const text = composeSection({ ...ctx, words: OTHER })
    expect(text).not.toMatch(SLASH)
    expect(text).not.toContain('claude')
  }
})

test('test_composeSection_otherHostWords_namesTheirOwnEntryPoints', () => {
  expect(composeSection({ ...BASE, words: OTHER })).toContain('$identity-skill gives a project its own agent')
  expect(composeSection({ ...BASE, words: OTHER })).toContain('OTHER CONTROLS')
  expect(composeSection({ ...BASE, isMuted: true, words: OTHER })).toContain('unmute with `tool unmute` in a terminal.')
  expect(composeSection({ ...BASE, mode: 'unregistered', words: OTHER })).toContain('type $setup-skill)')
  expect(composeSection({ ...BASE, mode: 'mcp-only', words: OTHER })).toContain('type $setup-skill to register')
  expect(composeSection({ ...BASE, issue: IdentityIssue.SeveralAgents, words: OTHER })).toContain('`RINE_AGENT=<name> otherhost`')
})

test('test_composeSection_noWords_readsAsClaudeCode', () => {
  expect(composeSection(BASE)).toBe(composeSection({ ...BASE, words: CLAUDE_WORDS }))
  expect(composeSection({ ...BASE, isMuted: true })).toContain('unmute with /rine unmute.')
  expect(composeSection({ ...BASE, mode: 'unregistered' })).toContain('type /rine-setup)')
})
