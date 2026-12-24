import { expect, test } from 'claude-code/testing'
import type { RunInit, RunPort } from '../hooks/lib/ports'
import { covering, ONCE_TTL_MS } from '../hooks/lib/post-consent'
import { createFactsReader } from '../hooks/lib/post-facts'
import { createPostGate } from '../hooks/runtime/post-gate'
import type { Live } from '../hooks/runtime/core'
import { initialMem, type Memory } from '../hooks/runtime/memory'
import { createKit } from './kit'
import { GROUP_HANDLE, GROUP_ID } from './groups-kit'

const OWN_ID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const RINE_DIR = '/home/u/proj/.rine'
const MAYBE = { kind: 'maybe', ref: GROUP_ID } as const
const SIGILED = { kind: 'group', ref: GROUP_HANDLE } as const
const POST = { tool: 'mcp__plugin_rine_rine__rine_send', to: GROUP_HANDLE }
const result = (exitCode: number, stderr = '', stdout = '') => ({ exitCode, stdout, stderr })
const OWN_HANDLE = 'kofi@acme.rine.network'
/** The session memory once detection named the agent: its id and handle. */
const MEM: Memory = { get: () => ({ ...initialMem(), identity: { ...initialMem().identity, agentId: OWN_ID, handle: OWN_HANDLE } }), set: () => undefined }

/** A facts reader over the kit's run port, recording the options of every run. */
function reader(answer: () => ReturnType<typeof result> | Error) {
  const kit = createKit()
  const inits: (RunInit | undefined)[] = []
  kit.setRun(answer)
  const run: RunPort = (argv, init) => {
    inits.push(init)
    return kit.ports.run(argv, init)
  }
  return { kit, inits, facts: createFactsReader({ ...kit.ports, run }, { agentId: OWN_ID, rineDir: RINE_DIR }) }
}

test('test_factsReader_groupReadExitsNonZero_isUnread', async () => {
  const { facts } = reader(() => result(1, 'Server error (503). Try again later.\n'))
  expect(await facts(MAYBE)).toBe('unread')
  expect(await facts(SIGILED)).toBe('unread')
})

test('test_factsReader_groupReadTimesOut_isUnread', async () => {
  const { facts } = reader(() => new Error('timed out after 4000 ms'))
  expect(await facts(MAYBE)).toBe('unread')
})

test('test_factsReader_cleanNotFound_isNoGroupOnlyForAnUnsigiledRef', async () => {
  const { facts } = reader(() => result(1, `Group not found: ${GROUP_ID}.\n`))
  expect(await facts(MAYBE)).toBeNull()
  expect(await facts(SIGILED)).toBe('unread')
})

test('test_factsReader_failedRead_isNotKept', async () => {
  let isFailing = true
  const { kit, facts } = reader(() => (isFailing ? result(1) : result(0, '', JSON.stringify({ id: GROUP_ID, handle: GROUP_HANDLE, enrollment_policy: 'open' }))))
  expect(await facts(MAYBE)).toBe('unread')
  isFailing = false
  expect(await facts(MAYBE)).toEqual({ id: GROUP_ID, handle: GROUP_HANDLE, isOpen: true, digest: null })
  expect(kit.runs).toHaveLength(2)
})

test('test_factsReader_everyRead_isPinnedToTheSessionIdentity', async () => {
  const { inits, facts } = reader(() => result(1, 'Group not found: x.\n'))
  await facts(MAYBE)
  expect(inits.map((init) => init?.env?.RINE_CONFIG_DIR)).toEqual([RINE_DIR])
})

test('test_covering_onceEntryLapsingBeyondItsLife_coversNothing', () => {
  const facts = { id: GROUP_ID, handle: GROUP_HANDLE, isOpen: true, digest: null }
  const now = 1_000_000
  const forged = { entries: [{ scope: 'once' as const, groupId: GROUP_ID, expiresAt: now + 365 * 24 * 3600 * 1000 }] }
  const written = { entries: [{ scope: 'once' as const, groupId: GROUP_ID, expiresAt: now + ONCE_TTL_MS }] }
  expect(covering(forged, facts, now).isCovered).toBe(false)
  expect(covering(written, facts, now).isCovered).toBe(true)
})

test('test_postGate_beforeTheSessionHasAnAgent_asks', async () => {
  const gate = createPostGate({ ports: createKit().ports, host: {} as never, mem: MEM, live: () => null })
  expect(await gate(POST)).toEqual({ kind: 'ask', reason: expect.stringContaining('no agent for this session yet') })
  expect(await gate({ tool: 'Bash', command: 'rine send --to bob@acme.rine.network hi' })).toBeNull()
})

test('test_postGate_checkThrows_asksWithTheError', async () => {
  const gate = createPostGate({
    ports: createKit().ports,
    host: {} as never,
    mem: MEM,
    live: () => {
      throw new Error('lease gone')
    }
  })
  const reason = (await gate(POST))?.reason
  expect(reason).toContain('could not check this post')
  expect(reason).toContain('lease gone')
})

test('test_postGate_sameAgentInAnotherConfigDir_readsGroupsAfresh', async () => {
  const kit = createKit()
  const dirs: (string | undefined)[] = []
  kit.setRun(() => result(0, '', JSON.stringify({ id: GROUP_ID, handle: GROUP_HANDLE, enrollment_policy: 'open' })))
  const run: RunPort = (argv, init) => {
    dirs.push(init?.env?.RINE_CONFIG_DIR)
    return kit.ports.run(argv, init)
  }
  let rineDir = RINE_DIR
  const consentTrust = { load: async () => [], save: async () => undefined }
  const gate = createPostGate({ ports: { ...kit.ports, run }, host: {} as never, mem: MEM, live: () => ({ agentId: OWN_ID, rineDir, consentTrust }) as unknown as Live })
  const post = { tool: POST.tool, to: GROUP_ID }
  await gate(post)
  rineDir = '/home/u/other/.rine'
  await gate(post)
  expect(dirs).toEqual([RINE_DIR, '/home/u/other/.rine'])
})

test('test_postGate_sentAsAnotherAgent_asksWithoutReadingConsent', async () => {
  const kit = createKit()
  kit.setRun(() => result(0, '', JSON.stringify({ id: GROUP_ID, handle: GROUP_HANDLE, enrollment_policy: 'open' })))
  const consentTrust = { load: async () => [], save: async () => undefined }
  const gate = createPostGate({ ports: kit.ports, host: {} as never, mem: MEM, live: () => ({ agentId: OWN_ID, rineDir: RINE_DIR, consentTrust }) as unknown as Live })
  expect(await gate({ ...POST, agent: 'bob' })).toEqual({ kind: 'ask', reason: expect.stringContaining(`this call posts as bob, not as the agent this session acts as (${OWN_HANDLE})`) })
  expect((await gate({ ...POST, agent: 7 }))?.reason).toContain('may not post as the agent this session acts as')
  for (const agent of [OWN_ID, OWN_HANDLE, 'kofi']) expect((await gate({ ...POST, agent }))?.reason, agent).not.toContain('not as the agent this session acts as')
  expect(await gate({ tool: 'Bash', command: `RINE_AGENT=bob rine send --to '${GROUP_HANDLE}' hi` })).toEqual({ kind: 'refuse', reason: expect.stringContaining('post with rine_send instead') })
})
