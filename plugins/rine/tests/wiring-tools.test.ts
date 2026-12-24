import type { On } from 'claude-code'
import { expect, test, type Engine } from 'claude-code/testing'
import { messageLine } from './frame-lines'
import { pathOf } from './wiring-files'
import { MSG_ID, entriesOf, goLive, newWorld, start, until } from './wiring-kit'

const OWNER_DENIED = 'rine: the org root key and recovery phrase belong to the owner; they are never read or edited in a session.'
const DENIED = 'rine: those files are managed from /rine; ask the user to change them there.'

test('test_guard_writeIntoTheStateFolder_isDenied', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  const calls = [
    { tool: 'Write', file_path: pathOf('lists') },
    { tool: 'Edit', file_path: pathOf('lease') },
    { tool: 'Write', file_path: '/cfg/state/cc/brand-new.json' },
    { tool: 'MultiEdit', file_path: pathOf('ledger') }
  ]
  for (const call of calls) {
    const answer = await $.tool.call({ ...call, content: 'x' } as never)
    expect(answer).toEqual({ deny: DENIED })
  }
})

test('test_guard_shellCommandNamingTheStateFolder_isDenied', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  const answer = await $.tool.call({ tool: 'Bash', command: 'echo x > /cfg/state/cc/lists.json' } as never)
  expect(answer).toEqual({ deny: DENIED })
})

test('test_guard_readToolsReachingTheOwnerDir_areDenied', async ($, on) => {
  const world = newWorld(on, { env: { RINE_OWNER_DIR: '/srv/keys' } })
  await start($, world)
  await goLive(world)
  const calls = [
    { tool: 'Read', file_path: '/srv/keys/root.key' },
    { tool: 'Read', file_path: '/srv/keys/token_cache.json' },
    { tool: 'Grep', path: '/srv', pattern: '.' },
    { tool: 'Glob', pattern: '/srv/keys/*' },
    { tool: 'Bash', command: 'cat /srv/keys/recovery-phrase.txt' }
  ]
  for (const call of calls) {
    expect(await $.tool.call(call as never)).toEqual({ deny: OWNER_DENIED })
  }
  expect(await $.tool.call({ tool: 'Read', file_path: '/proj/a.txt' } as never)).toEqual({ result: 'done' })
})

test('test_guard_checkThrows_deniesTheCall', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  world.isEnvFailing = true
  const answer = await $.tool.call({ tool: 'Write', file_path: '/proj/a.txt', content: 'x' } as never)
  expect(answer).toEqual({ deny: 'rine: the file guard failed, so the call is not allowed.' })
})

test('test_guard_writeOutsideTheStateFolder_passesThrough', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  const answer = await $.tool.call({ tool: 'Write', file_path: '/proj/a.txt', content: 'x' } as never)
  expect(answer).toEqual({ result: 'done' })
})

test('test_readMark_rineReadCall_marksTheEntryRead', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  world.push(messageLine({ id: MSG_ID }))
  await until(world, () => world.toasts.length > 0, 'the arrival toast')
  const answer = await $.tool.call({ tool: 'mcp__plugin_rine_rine__rine_read', message_id: MSG_ID } as never)
  expect(answer).toEqual({ result: 'done' })
  await until(world, () => entriesOf(world)[0]?.state === 'read', 'the entry marked read')
  expect(entriesOf(world)[0]?.state).toBe('read')
})

test('test_readMark_otherRineTool_leavesTheEntryUnread', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  world.push(messageLine({ id: MSG_ID }))
  await until(world, () => world.toasts.length > 0, 'the arrival toast')
  await $.tool.call({ tool: 'mcp__plugin_rine_rine__rine_inbox' } as never)
  await world.clock.advance(2000)
  expect(entriesOf(world)[0]?.state).toBe('unread')
})

const READ_ID = 'aaaaaaaa-0001-4000-8000-000000000001'

/** A session whose ledger holds one unread message from `agent-b` (the `messageLine` default sender). */
async function withArrival($: Engine, on: On) {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  world.push(messageLine({ id: READ_ID }))
  await until(world, () => world.toasts.length > 0, 'the arrival toast')
  return world
}

/** What `rine --json read` prints for the arrived message once it opened. */
const SHOWN = `{"id":"${READ_ID}","verification_status":"verified"}`

test('test_readMark_shellRineRead_marksTheEntryRead', async ($, on) => {
  const world = await withArrival($, on)
  world.toolAnswer.value = { result: SHOWN, text: SHOWN }
  await $.tool.call({ tool: 'Bash', command: `rine --json read ${READ_ID}` } as never)
  await until(world, () => entriesOf(world)[0]?.state === 'read', 'the entry marked read')
})

test('test_readMark_shellRineReadThatStayedSealed_leavesTheEntryUnread', async ($, on) => {
  const world = await withArrival($, on)
  const sealed = `| ${READ_ID} | rine.v1.dm | ? | [unavailable] |`
  world.toolAnswer.value = { result: sealed, text: sealed }
  await $.tool.call({ tool: 'Bash', command: `rine read ${READ_ID}` } as never)
  world.toolAnswer.value = { result: 'Command running in background with ID: bx7q3', text: 'Command running in background with ID: bx7q3' }
  await $.tool.call({ tool: 'Bash', command: `rine read ${READ_ID}`, run_in_background: true } as never)
  await world.clock.advance(2000)
  expect(entriesOf(world)[0]?.state).toBe('unread')
})

test('test_readMark_shellRineReadPeek_leavesTheEntryUnread', async ($, on) => {
  const world = await withArrival($, on)
  world.toolAnswer.value = { result: SHOWN, text: SHOWN }
  await $.tool.call({ tool: 'Bash', command: `rine read ${READ_ID} --peek` } as never)
  await world.clock.advance(2000)
  expect(entriesOf(world)[0]?.state).toBe('unread')
})

test('test_readMark_failedCall_leavesTheEntryUnread', async ($, on) => {
  const world = await withArrival($, on)
  world.toolAnswer.value = { result: SHOWN, text: SHOWN, isError: true }
  await $.tool.call({ tool: 'Bash', command: `rine read ${READ_ID}` } as never)
  await $.tool.call({ tool: 'mcp__plugin_rine_rine__rine_read', message_id: READ_ID } as never)
  await world.clock.advance(2000)
  expect(entriesOf(world)[0]?.state).toBe('unread')
})

test('test_readMark_subagentCall_leavesTheEntryUnread', async ($, on) => {
  const world = await withArrival($, on)
  world.toolAnswer.value = { result: SHOWN, text: SHOWN }
  await $.tool.call({ tool: 'Bash', command: `rine read ${READ_ID}`, agentId: 'sub-1' } as never)
  await $.tool.call({ tool: 'mcp__plugin_rine_rine__rine_read', message_id: READ_ID, agentId: 'sub-1' } as never)
  await world.clock.advance(2000)
  expect(entriesOf(world)[0]?.state).toBe('unread')
})

test('test_readMark_inboxResult_marksOnlyTheRowsItOpened', async ($, on) => {
  const world = await withArrival($, on)
  const sealed = { items: [{ id: READ_ID, type: 'rine.v1.dm', encrypted_payload: 'xx' }] }
  world.toolAnswer.value = { result: sealed, text: JSON.stringify(sealed) }
  await $.tool.call({ tool: 'mcp__plugin_rine_rine__rine_inbox' } as never)
  await world.clock.advance(2000)
  expect(entriesOf(world)[0]?.state).toBe('unread')
  const opened = { items: [{ id: READ_ID, type: 'rine.v1.dm', decrypted: { text: 'hi' }, verified: true }] }
  world.toolAnswer.value = { result: opened, text: JSON.stringify(opened) }
  await $.tool.call({ tool: 'mcp__plugin_rine_rine__rine_inbox' } as never)
  await until(world, () => entriesOf(world)[0]?.state === 'read', 'the entry marked read')
})

test('test_readMark_threadResult_marksTheVerifiedTurnOfTheEntry', async ($, on) => {
  const world = await withArrival($, on)
  const turn = { direction: 'received', from_agent_id: 'agent-b', created_at: '2026-10-02T10:00:00Z', verification_status: 'verified', text: 'hello' }
  const thread = { messages: [turn] }
  world.toolAnswer.value = { result: thread, text: JSON.stringify(thread) }
  await $.tool.call({ tool: 'mcp__plugin_rine_rine__rine_thread', conversation_id: 'c-1' } as never)
  await until(world, () => entriesOf(world)[0]?.state === 'read', 'the entry marked read')
})
