import { expect, test } from 'claude-code/testing'
import { seal } from '../hooks/lib/envelope'
import { bodyOf, pathOf, type LeaseBody } from './wiring-files'
import { begin, CFG, goLive, newWorld, OWN_HANDLE, OWN_ID, start, streamPhase, UNREGISTERED_WHOAMI, until, type World } from './wiring-kit'

const leaseOf = (world: World): LeaseBody => bodyOf<LeaseBody>(world, 'lease')

test('test_session_headless_startsNoStreamAndOnlyListsTheIdentities', async ($, on) => {
  const world = newWorld(on, { isInteractive: false })
  await begin($, world)
  await world.clock.advance(6000)
  expect(world.spawns).toEqual([])
  expect(world.runs).toEqual([['rine', '--json', 'identity', 'list']])
  expect(world.state.get('mode')).toBe('headless')
})

test('test_session_unregistered_asksTheCliOnlyAndStartsNoStream', async ($, on) => {
  const world = newWorld(on, { whoami: UNREGISTERED_WHOAMI })
  await begin($, world)
  await until(world, () => world.state.get('mode') === 'unregistered', 'the unregistered mode')
  expect(world.spawns).toEqual([])
  expect(world.runs).toEqual([['rine', '--version'], ['rine', '--json', 'whoami']])
})

test('test_session_mcpOnly_startsNoStream', async ($, on) => {
  const world = newWorld(on, { isRunFailing: true })
  await begin($, world)
  await until(world, () => world.state.get('mode') === 'mcp-only', 'the mcp-only mode')
  expect(world.spawns).toEqual([])
})

test('test_session_stateFolderReadOnly_streamsAndSaysSoInTheStatus', async ($, on) => {
  const world = newWorld(on)
  world.isWriteFailing = true
  await start($, world)
  await until(world, () => world.statuses[world.statuses.length - 1] === 'rine ◌ connecting… · env · state read-only', 'the read-only status')
  expect((world.state.get('identity') as { isStateWritable: boolean }).isStateWritable).toBe(false)
})

test('test_sessionEnd_clearAndResume_keepTheLeaseAndTheStream', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  for (const reason of ['clear', 'resume']) {
    await $.session.end({ reason } as never)
    await world.clock.advance(1000)
    expect(leaseOf(world).releasedAt).toBeNull()
    expect(world.state.get('isOwner')).toBe(true)
    expect(streamPhase(world)).toBe('live')
  }
})

test('test_sessionEnd_otherReason_releasesTheLeaseAndStopsTheStream', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  await $.session.end({ reason: 'other' } as never)
  await until(world, () => world.state.get('isOwner') === false, 'the lease release')
  expect(typeof leaseOf(world).releasedAt).toBe('number')
  expect(streamPhase(world)).toBe('off')
})

test('test_permissionMode_recordedFromMainPromptsOnly', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  expect(world.state.get('permissionMode')).toBeNull()
  await $.classic.UserPromptSubmit({ prompt: 'hi', permission_mode: 'acceptEdits' } as never)
  await until(world, () => world.state.get('permissionMode') === 'acceptEdits', 'the permission mode')
  await $.classic.UserPromptSubmit({ prompt: 'x', permission_mode: 'bypassPermissions', agent_id: 'sub' } as never)
  await world.clock.advance(1000)
  expect(world.state.get('permissionMode')).toBe('acceptEdits')
})

test('test_session_severalAgents_doesNotRebootOnTheTick', async ($, on) => {
  const world = newWorld(on, { whoami: JSON.stringify({ principal: 'org:o-1', config_dir: CFG, source: 'env' }) })
  await begin($, world)
  await until(world, () => (world.state.get('identity') as { issue: string | null } | undefined)?.issue === 'several-agents', 'the several-agents issue')
  const probes = world.runs.length
  await world.clock.advance(120000)
  expect(world.runs).toHaveLength(probes)
  expect(world.spawns).toEqual([])
})

test('test_session_unreachableIdentity_redetectsAfterThirtySeconds', async ($, on) => {
  const world = newWorld(on, { whoami: 'not json' })
  await begin($, world)
  await until(world, () => world.state.get('mode') === 'ready', 'the ready mode')
  const probes = world.runs.length
  await world.clock.advance(40000)
  expect(world.runs.length).toBeGreaterThan(probes)
})

const resolvedIn = (configDir: string): string => JSON.stringify({ principal: `agent:${OWN_ID}`, config_dir: configDir, source: 'project', agent: OWN_HANDLE, agent_id: OWN_ID })

test('test_session_registrationInTheSameDir_connectsTheSession', async ($, on) => {
  const world = newWorld(on, { whoami: UNREGISTERED_WHOAMI })
  await begin($, world)
  await until(world, () => world.state.get('mode') === 'unregistered', 'the unregistered mode')
  world.whoami = resolvedIn(CFG)
  await world.clock.advance(40000)
  await until(world, () => world.spawns.length > 0, 'the stream spawn')
  expect(world.state.get('mode')).toBe('ready')
})

test('test_session_laterDetectionInAnotherDir_doesNotReplaceTheIdentity', async ($, on) => {
  const world = newWorld(on, { whoami: UNREGISTERED_WHOAMI })
  await begin($, world)
  await until(world, () => world.state.get('mode') === 'unregistered', 'the unregistered mode')
  world.whoami = resolvedIn('/elsewhere')
  const probes = world.runs.length
  await until(world, () => world.runs.length > probes, 'the next detection')
  await world.clock.advance(1000)
  expect(world.state.get('mode')).toBe('unregistered')
  expect((world.state.get('identity') as { configDir: string }).configDir).toBe(CFG)
  expect(world.spawns).toEqual([])
  expect(world.logs.some((line) => line.includes('keeping /cfg'))).toBe(true)
})

test('test_session_firstStart_keepsEachAgentsStateInItsOwnFolder', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  expect(world.files.has(pathOf('lease'))).toBe(true)
  expect(world.files.has(`${CFG}/state/cc/lease.json`)).toBe(false)
})

test('test_session_oldStateFiles_areMovedIntoTheAgentsFolderOnce', async ($, on) => {
  const old = await seal(JSON.stringify({ v: 1, allow: [], deny: [] }))
  const world = newWorld(on, { files: { [`${CFG}/state/cc/lists.json`]: old } })
  await start($, world)
  await goLive(world)
  expect(world.files.get(pathOf('lists'))).toBe(old)
  expect(world.files.has(`${CFG}/state/cc/lists.json`)).toBe(false)
  expect(world.logs.filter((line) => line.includes('moved into the agent'))).toHaveLength(1)
})
