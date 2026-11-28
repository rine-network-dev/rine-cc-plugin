import { expect, test } from 'claude-code/testing'
import { DEFAULT_PREFS } from '../hooks/lib/prefs'
import type { RunResult } from '../hooks/lib/ports'
import { createAdminGate } from '../hooks/runtime/admin-gate'
import { initialMem, type Mem, type Memory } from '../hooks/runtime/memory'
import { CATALOG } from './wiring-kit'

const bash = (command: string) => ({ tool: 'Bash', command })
const answered: RunResult = { exitCode: 0, stdout: CATALOG, stderr: '' }

/** A gate over a memory whose `set` may throw, with the ask-admin pref on. */
function gateWith(options: { set?: Memory['set']; prefsReady?: () => Promise<void> } = {}) {
  const mem: Mem = { ...initialMem(), prefs: { ...DEFAULT_PREFS, askOnAdmin: true } }
  const memory: Memory = { get: () => mem, set: options.set ?? ((patch) => void Object.assign(mem, patch)) }
  return createAdminGate({ ports: { run: async () => answered } as never, mem: memory, prefsReady: options.prefsReady ?? (async () => {}) })
}

test('test_adminGate_checkThrowsAfterTheCatalogRead_asksWithTheMessage', async () => {
  const gate = gateWith({
    set: () => {
      throw new Error('catalog store broke')
    }
  })
  const reason = await gate(bash('rine --json send bob@x.rine.network hi'))
  expect(reason).toBe('rine could not check this call against the admin list (catalog store broke). Approve it only if you meant to run an admin operation.')
  expect(await gate(bash('rine --json send bob@x.rine.network hi'))).toBe(reason)
})

test('test_adminGate_prefsReadyRejects_asksWithTheMessage', async () => {
  const gate = gateWith({ prefsReady: () => Promise.reject(new Error('prefs gone')) })
  expect(await gate(bash('ls'))).toContain('(prefs gone)')
})

test('test_adminGate_checkWorks_adminAsksAndAgentRunsAsBefore', async () => {
  const gate = gateWith()
  expect(await gate(bash('rine org freeze'))).toContain('rine org freeze')
  expect(await gate(bash('rine --json send bob@x.rine.network hi'))).toBeNull()
})
