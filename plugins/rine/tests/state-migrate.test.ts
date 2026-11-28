import { expect, test } from 'claude-code/testing'
import { migrateLegacyState } from '../hooks/lib/state-migrate'
import { agentStatePath, stateDir } from '../hooks/lib/refs'
import { AGENT, DIR, OTHER_AGENT } from './entry-kit'
import { createKit } from './kit'

const legacy = (file: string): string => `${stateDir(DIR)}/${file}`

function seeded() {
  const kit = createKit()
  kit.fs.files.set(legacy('lists.json'), 'old-lists')
  kit.fs.files.set(legacy('ledger.json'), 'old-ledger')
  kit.fs.files.set(legacy('requests.json'), 'old-requests')
  kit.fs.files.set(legacy('lease.json'), 'old-lease')
  kit.fs.files.set(legacy('prefs.json'), 'old-prefs')
  const logs: string[] = []
  return { kit, logs, run: (agent = AGENT) => migrateLegacyState(kit.ports, DIR, agent, (text) => logs.push(text)) }
}

test('test_migrateLegacyState_oldFiles_moveIntoTheAgentsFolder', async () => {
  const { kit, logs, run } = seeded()
  await run()
  expect(kit.fs.files.get(agentStatePath(DIR, AGENT, 'lists'))).toBe('old-lists')
  expect(kit.fs.files.get(agentStatePath(DIR, AGENT, 'ledger'))).toBe('old-ledger')
  expect(kit.fs.files.get(agentStatePath(DIR, AGENT, 'requests'))).toBe('old-requests')
  expect(kit.fs.files.has(legacy('lists.json'))).toBe(false)
  expect(kit.fs.files.has(legacy('ledger.json'))).toBe(false)
  expect(kit.fs.files.has(legacy('requests.json'))).toBe(false)
  expect(logs).toHaveLength(3)
  expect(logs).toContain("rine: state lists.json moved into the agent's folder")
})

test('test_migrateLegacyState_theOldLease_staysAndIsNotCarriedOver', async () => {
  const { kit, run } = seeded()
  await run()
  expect(kit.fs.files.get(legacy('lease.json'))).toBe('old-lease')
  expect(kit.fs.files.has(agentStatePath(DIR, AGENT, 'lease'))).toBe(false)
  expect(kit.fs.files.get(legacy('prefs.json'))).toBe('old-prefs')
})

test('test_migrateLegacyState_aFileTheAgentAlreadyHas_isNeverOverwritten', async () => {
  const { kit, logs, run } = seeded()
  kit.fs.files.set(agentStatePath(DIR, AGENT, 'lists'), 'newer-lists')
  await run()
  expect(kit.fs.files.get(agentStatePath(DIR, AGENT, 'lists'))).toBe('newer-lists')
  expect(logs).toHaveLength(2)
})

test('test_migrateLegacyState_secondRun_changesNothing', async () => {
  const { kit, logs, run } = seeded()
  await run()
  const after = new Map(kit.fs.files)
  logs.length = 0
  await run()
  expect(kit.fs.files).toEqual(after)
  expect(logs).toEqual([])
})

test('test_migrateLegacyState_twoAgents_onlyTheFirstGetsTheOldFiles', async () => {
  const { kit, run } = seeded()
  await run(AGENT)
  await run(OTHER_AGENT)
  expect(kit.fs.files.get(agentStatePath(DIR, AGENT, 'lists'))).toBe('old-lists')
  expect(kit.fs.files.has(agentStatePath(DIR, OTHER_AGENT, 'lists'))).toBe(false)
  expect(kit.fs.files.has(agentStatePath(DIR, OTHER_AGENT, 'ledger'))).toBe(false)
  expect(kit.fs.files.has(agentStatePath(DIR, OTHER_AGENT, 'requests'))).toBe(false)
})

test('test_migrateLegacyState_noOldFiles_writesNothing', async () => {
  const kit = createKit()
  await migrateLegacyState(kit.ports, DIR, AGENT, () => undefined)
  expect(kit.fs.files.size).toBe(0)
})

test('test_migrateLegacyState_unwritableFolder_isSilentAndKeepsTheOldFiles', async () => {
  const { kit, logs, run } = seeded()
  kit.fs.isWriteFailing = true
  await run()
  expect(logs).toEqual([])
  expect(kit.fs.files.get(legacy('lists.json'))).toBe('old-lists')
})
