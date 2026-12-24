import { expect, test, type Engine } from 'claude-code/testing'
import { begin, newWorld, until, type World } from './wiring-kit'
import { tick } from './tick'

const HARDEN =
  "To harden this agent: turn on Claude Code's sandbox as https://docs.rine.network/concepts/hardened-profile/ sets it (enabled, failIfUnavailable true, allowUnsandboxedCommands false, no excludedCommands), or run the agent as a separate OS user or in a container. For a limit the server enforces, set rine org rules from a machine with no agents: https://docs.rine.network/how-to/org-rules/"
const OFF = `rine: Claude Code's sandbox is off or lets commands run outside it, so the group-post consent check is advisory: a determined model could get around it. ${HARDEN}`
const UNKNOWN = `rine: the plugin cannot tell whether Claude Code's sandbox is on. While it is off, the group-post consent check is advisory: a determined model could get around it. ${HARDEN}`

/** The Hardened Profile's sandbox flags: the only settings the plugin reads as on. */
const HARDENED = { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false }

/** A headless world whose settings the test sets, recording the system rows the plugin appends and each settings read. */
function sandboxWorld(on: Parameters<typeof newWorld>[0], store?: Record<string, unknown>) {
  const world = newWorld(on, { isInteractive: false, store })
  const seen = { settings: {} as unknown, reads: 0, rows: [] as string[] }
  on('settings.read', async () => {
    seen.reads += 1
    if (seen.settings instanceof Error) throw seen.settings
    return { value: seen.settings } as never
  })
  on('session.append', async (_$, e, next) => {
    const { message } = e as { message: { type: string; content: { text?: string }[] } }
    if (message.type === 'system') seen.rows.push(message.content.map((part) => part.text ?? '').join(''))
    return next(e)
  })
  return { world, seen }
}

/** One `session.start`, then until its notice has had every chance to land. */
async function session($: Engine, world: World, seen: { reads: number }): Promise<void> {
  const reads = seen.reads
  await begin($, world)
  await until(world, () => seen.reads > reads, 'the settings read')
  for (let i = 0; i < 20; i++) await tick()
}

test('test_sandboxNotice_sandboxOff_shownOnceToThePerson', async ($, on) => {
  const { world, seen } = sandboxWorld(on)
  await session($, world, seen)
  expect(seen.rows).toEqual([OFF])
  await session($, world, seen)
  expect(seen.rows).toEqual([OFF])
})

test('test_sandboxNotice_sandboxOn_notShown', async ($, on) => {
  const { world, seen } = sandboxWorld(on)
  seen.settings = { sandbox: HARDENED }
  await session($, world, seen)
  expect(seen.rows).toEqual([])
})

test('test_sandboxNotice_sandboxTurnedOffAfterASessionSawItOn_shownAgain', async ($, on) => {
  const { world, seen } = sandboxWorld(on, { 'sandbox-seen': 'off' })
  seen.settings = { sandbox: HARDENED }
  await session($, world, seen)
  seen.settings = { sandbox: { enabled: false } }
  await session($, world, seen)
  expect(seen.rows).toEqual([OFF])
})

test('test_sandboxNotice_settingsUnreadable_shownAsUnknown', async ($, on) => {
  const { world, seen } = sandboxWorld(on)
  seen.settings = new Error('EACCES')
  await session($, world, seen)
  expect(seen.rows).toEqual([UNKNOWN])
})

test('test_sandboxNotice_enabledButUnsandboxedCommandsAllowed_shownAsOff', async ($, on) => {
  const { world, seen } = sandboxWorld(on)
  seen.settings = { sandbox: { enabled: true, failIfUnavailable: true } }
  await session($, world, seen)
  expect(seen.rows).toEqual([OFF])
})

test('test_sandboxNotice_hardenedButCommandsExcluded_shownAsOff', async ($, on) => {
  const { world, seen } = sandboxWorld(on)
  seen.settings = { sandbox: { ...HARDENED, excludedCommands: ['docker *'] } }
  await session($, world, seen)
  expect(seen.rows).toEqual([OFF])
})

test('test_sandboxNotice_enabledWithoutFailIfUnavailable_shownAsOff', async ($, on) => {
  const { world, seen } = sandboxWorld(on)
  seen.settings = { sandbox: { enabled: true, allowUnsandboxedCommands: false } }
  await session($, world, seen)
  expect(seen.rows).toEqual([OFF])
})
