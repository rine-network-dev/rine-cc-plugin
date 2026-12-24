import { expect, test } from 'claude-code/testing'
import { readTargets } from '../hooks/lib/read-marks'
import { TOOL_PATTERN } from '../hooks/lib/refs'
import { makeEntry } from './entry-kit'

const RINE = (name: string): string => `mcp__plugin_rine_rine__${name}`
const ID = '0a1b2c3d-1111-4222-8333-444455556666'
const OTHER = '0a1b2c3d-1111-4222-8333-777788889999'
const entries = [
  makeEntry({ id: ID, fromAgentId: 'agent-bob', createdAt: '2026-10-02T10:00:00.123456Z' }),
  makeEntry({ id: OTHER, fromAgentId: 'agent-eve', createdAt: '2026-10-02T11:00:00.654321Z' })
]
const targets = (tool: string, input: Record<string, unknown>, text?: string, ledger = entries): string[] =>
  readTargets({ tool, input, text }, TOOL_PATTERN, ledger)
/** What `rine read` prints for an opened message: the table row naming its id. */
const opened = (...ids: string[]): string => ids.map((id) => `| ${id} | rine.v1.dm | verified | hi |`).join('\n')
const bash = (command: string, text = opened(ID, OTHER)): string[] => targets('Bash', { command }, text)
const result = (value: unknown): string => JSON.stringify(value)

test('test_readTargets_rineRead_returnsMessageIdOrItsAlias', () => {
  expect(targets(RINE('rine_read'), { message_id: 'm-9' })).toEqual(['m-9'])
  expect(targets(RINE('rine_read'), { id: 'm-7' })).toEqual(['m-7'])
  expect(targets(RINE('rine_read'), { message_id: 'm-9', id: 'm-7' })).toEqual(['m-9'])
})

test('test_readTargets_rineReadWithBadInput_isEmpty', () => {
  expect(targets(RINE('rine_read'), { id: 7 })).toEqual([])
  expect(targets(RINE('rine_read'), { message_id: '' })).toEqual([])
  expect(targets(RINE('rine_read'), {})).toEqual([])
})

test('test_readTargets_otherToolOrOtherMcpEntry_isEmpty', () => {
  expect(targets(RINE('rine_send'), { message_id: 'm-9' })).toEqual([])
  expect(targets('Read', { message_id: 'm-9' })).toEqual([])
  expect(readTargets({ tool: 'mcp__plugin_rine_rine__rine_read', input: { message_id: 'm-9' } }, /^mcp__rine__(rine_[a-z_]+)$/, [])).toEqual([])
})

test('test_readTargets_shellRineRead_marksTheId', () => {
  expect(bash(`rine read ${ID}`)).toEqual([ID])
  expect(bash(`rine message read ${ID}`)).toEqual([ID])
  expect(bash(`rine --json read ${ID}`)).toEqual([ID])
  expect(bash(`rine --profile work --agent bob@acme.rine.network read ${ID} --json`)).toEqual([ID])
  expect(bash(`RINE_CONFIG_DIR=/x rine read ${ID} 2>&1`)).toEqual([ID])
  expect(bash(`cd /proj && npx -y @rine-network/cli read ${ID} --show-inline`)).toEqual([ID])
  expect(bash(`rine read ${ID.toUpperCase()}`)).toEqual([ID])
})

test('test_readTargets_shellTwoReads_marksBoth', () => {
  expect(bash(`rine read ${ID} && rine --json read ${OTHER}`)).toEqual([ID, OTHER])
})

test('test_readTargets_shellPeek_marksNothing', () => {
  expect(bash(`rine read ${ID} --peek`)).toEqual([])
  expect(bash(`rine --json read --peek ${ID}`)).toEqual([])
})

test('test_readTargets_shellNotARead_marksNothing', () => {
  expect(bash(`rine inbox ${ID}`)).toEqual([])
  expect(bash(`rine send --to ${ID} read`)).toEqual([])
  expect(bash(`rine read --help ${ID}`)).toEqual([])
  expect(bash(`rine read ${ID.slice(0, 8)}`)).toEqual([])
  expect(bash('rine read "$ID"')).toEqual([])
  expect(bash(`echo rine read ${ID}`)).toEqual([])
  expect(bash(`echo "rine read ${ID}"`)).toEqual([])
  expect(bash(`cat notes > rine read ${ID}`)).toEqual([])
})

test('test_readTargets_shellOutcomeNotTiedToTheRead_marksNothing', () => {
  expect(bash(`rine read ${ID} || true`)).toEqual([])
  expect(bash(`rine read ${ID}; echo done`)).toEqual([])
  expect(bash(`rine read ${ID} | head -5`)).toEqual([])
  expect(bash(`rine read ${ID} &`)).toEqual([])
  expect(bash(`rine read ${ID}\nls`)).toEqual([])
})

test('test_readTargets_shellOutputNotShowingTheMessage_marksNothing', () => {
  const read = `rine read ${ID}`
  expect(bash(`${read} > /tmp/out`, '')).toEqual([])
  expect(bash(read, 'Command running in background with ID: bx7q3')).toEqual([])
  expect(bash(read, opened(OTHER))).toEqual([])
  expect(targets('Bash', { command: read })).toEqual([])
})

test('test_readTargets_shellReadThatStayedSealed_marksNothing', () => {
  const read = `rine read ${ID}`
  expect(bash(read, `| ${ID} | rine.v1.dm | 40 chars... | Encrypted Payload |`)).toEqual([])
  expect(bash(read, `| ${ID} | rine.v1.dm | ? | [unavailable] |`)).toEqual([])
  expect(bash(`rine --json read ${ID}`, `{"id":"${ID}","decrypt_error":"no sender key","decrypt_error_code":"x"}`)).toEqual([])
})

test('test_readTargets_shellTwoReadsOneShowing_marksOnlyTheShownOne', () => {
  expect(bash(`rine read ${ID} && rine read ${OTHER}`, opened(OTHER))).toEqual([OTHER])
})

test('test_readTargets_shellRunningQuotedText_marksNothing', () => {
  expect(bash(`rine read $(echo ${ID})`)).toEqual([])
  expect(bash(`bash -c 'rine read ${ID}'`)).toEqual([])
  expect(bash(`eval rine read ${ID}`)).toEqual([])
})

test('test_readTargets_otherShellToolOrNoCommand_marksNothing', () => {
  expect(targets('Monitor', { command: `rine read ${ID}` })).toEqual([])
  expect(targets('Bash', {})).toEqual([])
  expect(targets('Bash', { command: 7 })).toEqual([])
})

const inboxRow = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ id, type: 'rine.v1.dm', ...over })

test('test_readTargets_inbox_marksOpenedRowsOnly', () => {
  const text = result({ items: [inboxRow(ID, { decrypted: { text: 'hi' }, verified: true }), inboxRow(OTHER, { encrypted_payload: 'xx' })] })
  expect(targets(RINE('rine_inbox'), {}, text)).toEqual([ID])
})

test('test_readTargets_inboxSealedAndInviteRows_markNothing', () => {
  const text = result({ items: [inboxRow(ID, { decrypt_error: 'no sender key' }), inboxRow(OTHER, { type: 'rine.v1.group_invite', notice: 'an invite' })] })
  expect(targets(RINE('rine_inbox'), {}, text)).toEqual([])
})

test('test_readTargets_inbox_skipsRowsTheLedgerHoldsReadOrNotAtAll', () => {
  const ledger = [makeEntry({ id: ID, state: 'read' }), makeEntry({ id: OTHER })]
  const text = result({ items: [inboxRow(ID, { decrypted: {} }), inboxRow(OTHER, { decrypted: {} }), inboxRow('unknown', { decrypted: {} })] })
  expect(targets(RINE('rine_inbox'), {}, text, ledger)).toEqual([OTHER])
})

test('test_readTargets_inboxWithoutParsableText_isEmpty', () => {
  expect(targets(RINE('rine_inbox'), {})).toEqual([])
  expect(targets(RINE('rine_inbox'), {}, 'Error: not json')).toEqual([])
  expect(targets(RINE('rine_inbox'), {}, '[]')).toEqual([])
  expect(targets(RINE('rine_inbox'), {}, result({ items: 'none' }))).toEqual([])
})

const turn = (over: Record<string, unknown>): Record<string, unknown> => ({
  direction: 'received',
  from_agent_id: 'agent-bob',
  created_at: '2026-10-02T10:00:00.123456Z',
  verification_status: 'verified',
  text: 'hello',
  ...over
})

test('test_readTargets_thread_marksVerifiedReceivedTurnsMatchedBySenderAndTime', () => {
  const text = result({ messages: [turn({}), turn({ direction: 'sent', from_agent_id: 'agent-eve', created_at: '2026-10-02T11:00:00.654321Z' })] })
  expect(targets(RINE('rine_thread'), {}, text)).toEqual([ID])
})

test('test_readTargets_threadUnavailableTurns_markNothing', () => {
  const sealed = turn({ verification_status: 'unverifiable', text: '[unavailable]' })
  const forged = turn({ from_agent_id: 'agent-eve', created_at: '2026-10-02T11:00:00.654321Z', verification_status: 'invalid', text: '[unavailable]' })
  expect(targets(RINE('rine_thread'), {}, result({ messages: [sealed, forged] }))).toEqual([])
})

test('test_readTargets_threadTurnOfAnotherSenderOrTime_marksNothing', () => {
  const text = result({ messages: [turn({ from_agent_id: 'agent-eve' }), turn({ created_at: '2026-10-02T10:00:00Z' })] })
  expect(targets(RINE('rine_thread'), {}, text)).toEqual([])
})

test('test_readTargets_threadEntryAlreadyRead_isNotMarkedAgain', () => {
  const ledger = [makeEntry({ id: ID, fromAgentId: 'agent-bob', createdAt: '2026-10-02T10:00:00.123456Z', state: 'read' })]
  expect(targets(RINE('rine_thread'), {}, result({ messages: [turn({})] }), ledger)).toEqual([])
})
