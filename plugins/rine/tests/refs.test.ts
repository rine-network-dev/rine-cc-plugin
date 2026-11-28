import { expect, test } from 'claude-code/testing'
import { agentStatePath, dirStatePath, isAgentId, stateDir } from '../hooks/lib/refs'
import { AGENT, DIR, OTHER_AGENT } from './entry-kit'

test('test_agentStatePath_twoAgents_getFoldersOfTheirOwn', () => {
  expect(agentStatePath(DIR, AGENT, 'lists')).toBe(`${DIR}/state/cc/agents/${AGENT}/lists.json`)
  expect(agentStatePath(DIR, OTHER_AGENT, 'lists')).not.toBe(agentStatePath(DIR, AGENT, 'lists'))
})

test('test_dirStatePath_prefsAndProbe_areSharedByEveryAgentOfTheDir', () => {
  expect(dirStatePath(DIR, 'prefs')).toBe(`${DIR}/state/cc/prefs.json`)
  expect(dirStatePath(DIR, 'probe')).toBe(`${DIR}/state/cc/.probe`)
})

test('test_agentStatePath_everyFile_sitsUnderTheGuardRoot', () => {
  for (const file of ['lease', 'ledger', 'lists', 'requests'] as const) {
    expect(agentStatePath(DIR, AGENT, file).startsWith(`${stateDir(DIR)}/`)).toBe(true)
  }
})

test('test_agentStatePath_notAnAgentId_throwsInsteadOfBuildingAPath', () => {
  for (const bad of ['', '..', '../x', 'a-1', AGENT.toUpperCase(), `${AGENT}/..`, `${AGENT}\n`]) {
    expect(() => agentStatePath(DIR, bad, 'lists'), bad).toThrow('rine: not an agent id')
    expect(isAgentId(bad), bad).toBe(false)
  }
  expect(isAgentId(AGENT)).toBe(true)
})
