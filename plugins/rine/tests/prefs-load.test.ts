import { expect, test, type Engine } from 'claude-code/testing'
import { seal } from '../hooks/lib/envelope'
import { DEFAULT_PREFS } from '../hooks/lib/prefs'
import { dirStatePath } from '../hooks/lib/refs'
import { loadPrefs } from '../hooks/runtime/prefs-load'
import { createKit } from './kit'
import { begin, CFG, goLive, newWorld, rine, start, UNREGISTERED_WHOAMI, until, type World } from './wiring-kit'

const PREFS_FILE = dirStatePath(CFG, 'prefs')
const prefsText = (askOnAdmin: boolean): Promise<string> =>
  seal(JSON.stringify({ mutedUntil: null, isMuteExplicit: false, isPreview: false, isMotion: true, askOnAdmin }))
const bash = (command: string) => ({ tool: 'Bash', command })

/** Moves the mock clock past a few of the session's 5 s ticks. */
const pastTicks = async (world: World): Promise<void> => {
  let steps = 0
  await until(world, () => steps++ >= 120, 'the ticks to pass')
}

/** Whether the plugin's ask hook stopped the call: an asked call never reaches the engine's own `classic.PreToolUse` hooks. */
const isAsked = async ($: Engine, world: World, input: object): Promise<boolean> => {
  const reached = world.reached.length
  expect(await $.tool.call(input as never)).toEqual({ result: 'done' })
  return world.reached.length === reached
}

test('test_askAdmin_headlessSession_asksWhenThePrefIsOn', async ($, on) => {
  const identities = JSON.stringify({ identities: [{ current: true, path: CFG, source: 'env', registered: true }] })
  const world = newWorld(on, { isInteractive: false, identities, files: { [PREFS_FILE]: await prefsText(true) } })
  await begin($, world)
  expect(await isAsked($, world, bash('rine org freeze'))).toBe(true)
  world.files.delete(PREFS_FILE)
  await pastTicks(world)
  expect(await isAsked($, world, bash('rine org freeze'))).toBe(true)
})

test('test_askAdmin_unregisteredSession_asksWhenThePrefIsOn', async ($, on) => {
  const world = newWorld(on, { whoami: UNREGISTERED_WHOAMI, files: { [PREFS_FILE]: await prefsText(true) } })
  await begin($, world)
  expect(await isAsked($, world, bash('rine org freeze'))).toBe(true)
})

// Three mock-clock tick sweeps and several `rine` calls: about 4 s at load 50, past 5 s beside a full ci.sh, so it gets a longer budget.
test('test_askAdmin_liveSession_prefDeletedOrForgedByTheModel_keepsAsking', { timeoutMs: 15_000 }, async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  await rine($, world, 'ask-admin on')
  world.files.delete(PREFS_FILE)
  await pastTicks(world)
  expect(await isAsked($, world, bash('rine org freeze'))).toBe(true)
  world.files.set(PREFS_FILE, await prefsText(false))
  await pastTicks(world)
  expect(await isAsked($, world, bash('rine org freeze'))).toBe(true)
  await rine($, world, 'mute 1h')
  await pastTicks(world)
  expect(await isAsked($, world, bash('rine org freeze'))).toBe(true)
})

test('test_askAdmin_switchedOffByThePerson_stopsAskingAndStaysOffAfterTheFileGoes', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  await rine($, world, 'ask-admin on')
  await rine($, world, 'ask-admin off')
  world.files.delete(PREFS_FILE)
  await pastTicks(world)
  expect(await isAsked($, world, bash('rine org freeze'))).toBe(false)
})

test('test_askAdmin_whoamiUnreachableButTheOfflineListNamesTheDir_asksWhenThePrefIsOn', async ($, on) => {
  const identities = JSON.stringify({ identities: [{ current: true, path: CFG, source: 'env', registered: true }] })
  const world = newWorld(on, { whoami: 'not json', identities, files: { [PREFS_FILE]: await prefsText(true) } })
  await begin($, world)
  expect(await isAsked($, world, bash('rine org freeze'))).toBe(true)
  world.files.delete(PREFS_FILE)
  await pastTicks(world)
  expect(await isAsked($, world, bash('rine org freeze'))).toBe(true)
})

test('test_loadPrefs_askAlreadyRecorded_writesTheRecordOnlyOnce', async () => {
  const kit = createKit()
  kit.fs.files.set(PREFS_FILE, await prefsText(true))
  const saved: string[] = []
  const kept = new Map<string, boolean>()
  const host = {
    flag: (name: string, dir: string) => ({
      isOn: async () => kept.get(`${name}:${dir}`) === true,
      set: async (isOn: boolean) => {
        saved.push(`${name}:${dir}`)
        kept.set(`${name}:${dir}`, isOn)
      }
    })
  }
  const core = { host, ports: kit.ports, mem: { get: () => ({ prefs: DEFAULT_PREFS }) } } as unknown as Parameters<typeof loadPrefs>[0]
  for (let tick = 0; tick < 3; tick++) expect((await loadPrefs(core, CFG)).askOnAdmin).toBe(true)
  expect(saved).toEqual([`ask-admin:${CFG}`])
})
