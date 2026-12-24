import { expect, test, type Engine } from 'claude-code/testing'
import { seal } from '../hooks/lib/envelope'
import { agentStatePath } from '../hooks/lib/refs'
import { postConsentReason } from '../hooks/lib/post-gate'
import { CLAUDE_WORDS } from '../hooks/lib/host-words'
import { createKit } from './kit'
import { GROUP_HANDLE, GROUP_ID, OTHER_GROUP_HANDLE, OTHER_GROUP_ID, PEER_IDS } from './groups-kit'
import { CFG, OWN_ID, drive, goLive, newWorld, rine, start, type World } from './wiring-kit'

const MCP = 'mcp__plugin_rine_rine__'
const POST = { tool: `${MCP}rine_send`, to: GROUP_HANDLE }
const consentPath = agentStatePath(CFG, OWN_ID, 'postConsent')

/** A live session whose agent sits in a closed group of two peers and an open one. */
async function session($: Engine, on: Parameters<typeof newWorld>[0]): Promise<World> {
  const world = newWorld(on)
  world.groups.logistics = { id: GROUP_ID, handle: GROUP_HANDLE, enrollment_policy: 'closed', members: [OWN_ID, ...PEER_IDS] }
  world.groups.ops = { id: OTHER_GROUP_ID, handle: OTHER_GROUP_HANDLE, enrollment_policy: 'open', members: [OWN_ID, PEER_IDS[0] as string] }
  await start($, world)
  await goLive(world)
  return world
}

/** Whether the plugin's ask hook stopped the call: an asked call never reaches the engine's own `classic.PreToolUse` hooks. */
async function isAsked($: Engine, world: World, input: object): Promise<boolean> {
  const reached = world.reached.length
  expect(await drive(world, $.tool.call(input as never))).toEqual({ result: 'done' })
  return world.reached.length === reached
}

/** The text a refused call resolves with: a refusal neither reaches the engine's hooks nor resolves done, as an ask does. */
async function refusalOf($: Engine, world: World, input: object): Promise<string> {
  const reached = world.reached.length
  const answer = await drive(world, $.tool.call(input as never))
  expect(world.reached.length).toBe(reached)
  expect(answer).not.toEqual({ result: 'done' })
  return JSON.stringify(answer)
}

/** The person's keystroke, then the plugin's 30 s keep of group facts and its one-minute run budget running out, so the next post reads the groups afresh. */
async function consent($: Engine, world: World, args: string): Promise<string> {
  const answer = (await rine($, world, `post-consent ${args}`)) as { text: string }
  await world.clock.advance(61000)
  return answer.text
}

test('test_postConsent_noEntry_asksNamingGroup', async ($, on) => {
  const world = await session($, on)
  expect(await isAsked($, world, POST)).toBe(true)
  const kit = createKit()
  const reason = await postConsentReason({ ports: kit.ports, agent: { agentId: OWN_ID, handle: null }, anchor: { store: { load: async () => [], save: async () => undefined } }, consentPath, words: CLAUDE_WORDS, facts: async () => ({ id: GROUP_ID, handle: GROUP_HANDLE, isOpen: true, digest: null }) }, POST)
  expect(reason?.kind).toBe('ask')
  expect(reason?.reason).toContain(GROUP_HANDLE)
  expect(reason?.reason).toContain('/rine post-consent')
})

test('test_postConsent_groupEntry_passes', async ($, on) => {
  const world = await session($, on)
  expect(await consent($, world, GROUP_HANDLE)).toContain('no longer ask')
  expect(await isAsked($, world, POST)).toBe(false)
  expect(await isAsked($, world, { tool: `${MCP}rine_send`, to: OTHER_GROUP_HANDLE })).toBe(true)
})

test('test_postConsent_allEntry_coversTheGroupsTheAgentIsInNowOnly', async ($, on) => {
  const world = await session($, on)
  expect(await consent($, world, 'all')).toContain('2 groups')
  expect(await isAsked($, world, POST)).toBe(false)
  expect(await isAsked($, world, { tool: `${MCP}rine_send`, to: OTHER_GROUP_HANDLE })).toBe(false)
  world.groups.late = { id: '9a5d4e62-7f81-4203-8aeb-3a4b5c6d7e8f', handle: '#late@acme.rine.network', enrollment_policy: 'open', members: [OWN_ID] }
  expect(await isAsked($, world, { tool: `${MCP}rine_send`, to: '#late@acme.rine.network' })).toBe(true)
})

test('test_postConsent_closedGroupRosterChanged_asksAgain', async ($, on) => {
  const world = await session($, on)
  await consent($, world, GROUP_HANDLE)
  expect(await isAsked($, world, POST)).toBe(false)
  world.groups.logistics?.members.push('0b6e5f73-8092-4314-9bfc-4b5c6d7e8f90')
  await world.clock.advance(61000)
  expect(await isAsked($, world, POST)).toBe(true)
})

test('test_postConsent_openGroupRosterChanged_staysQuiet', async ($, on) => {
  const world = await session($, on)
  await consent($, world, OTHER_GROUP_HANDLE)
  world.groups.ops?.members.push('0b6e5f73-8092-4314-9bfc-4b5c6d7e8f90')
  await world.clock.advance(61000)
  expect(await isAsked($, world, { tool: `${MCP}rine_send`, to: OTHER_GROUP_HANDLE })).toBe(false)
})

test('test_postConsent_noReask_passesAfterRosterChange', async ($, on) => {
  const world = await session($, on)
  expect(await consent($, world, `${GROUP_HANDLE} --no-reask`)).toContain('will not ask again')
  world.groups.logistics?.members.push('0b6e5f73-8092-4314-9bfc-4b5c6d7e8f90')
  await world.clock.advance(61000)
  expect(await isAsked($, world, POST)).toBe(false)
})

test('test_postConsent_withdraw_asksAgain', async ($, on) => {
  const world = await session($, on)
  await consent($, world, GROUP_HANDLE)
  await consent($, world, OTHER_GROUP_HANDLE)
  expect(await consent($, world, '')).toContain(`Withdraw with: /rine post-consent withdraw ${GROUP_HANDLE}`)
  expect(await consent($, world, `withdraw ${GROUP_HANDLE}`)).toContain('ask again')
  expect(await isAsked($, world, POST)).toBe(true)
  expect(await isAsked($, world, { tool: `${MCP}rine_send`, to: OTHER_GROUP_HANDLE })).toBe(false)
  expect(await consent($, world, 'withdraw all')).toContain('withdrawn')
  expect(await isAsked($, world, { tool: `${MCP}rine_send`, to: OTHER_GROUP_HANDLE })).toBe(true)
})

test('test_postConsent_onceEntry_coversOnePost', async ($, on) => {
  const world = await session($, on)
  expect(await consent($, world, `once ${GROUP_HANDLE}`)).toContain('next post')
  expect(await isAsked($, world, POST)).toBe(false)
  expect(await isAsked($, world, POST)).toBe(true)
})

test('test_postConsent_untrustedFile_asks', async ($, on) => {
  const world = await session($, on)
  const entry = { scope: 'group', groupId: GROUP_ID, handle: GROUP_HANDLE, reask: false }
  world.files.set(consentPath, await seal(JSON.stringify({ entries: [entry] })))
  expect(await isAsked($, world, POST)).toBe(true)
})

test('test_postConsent_oneToOneSend_untouched', async ($, on) => {
  const world = await session($, on)
  expect(await isAsked($, world, { tool: `${MCP}rine_send`, to: 'bob@acme.rine.network' })).toBe(false)
  expect(await isAsked($, world, { tool: `${MCP}rine_reply` })).toBe(false)
  expect(await isAsked($, world, { tool: 'Bash', command: 'rine send --to bob@acme.rine.network hi' })).toBe(false)
  expect(world.runs.some((argv) => argv.includes('group'))).toBe(false)
})

test('test_postConsent_shellSendToGroup_refusedWithTheToolHint_evenWithConsent', async ($, on) => {
  const world = await session($, on)
  const shell = { tool: 'Bash', command: `rine send --to '${GROUP_HANDLE}' hi` }
  expect(await refusalOf($, world, shell)).toContain(`this rine send posts to ${GROUP_HANDLE}, a group`)
  await consent($, world, GROUP_HANDLE)
  expect(await refusalOf($, world, shell)).toContain('post with rine_send instead')
  expect(await refusalOf($, world, { tool: 'Bash', command: `rine send --to ${GROUP_ID.toUpperCase()} hi` })).toContain(`posts to ${GROUP_HANDLE}`)
  expect(await isAsked($, world, POST)).toBe(false)
})

test('test_postConsent_setupBeforeAShellSend_changesNothing', async ($, on) => {
  const world = await session($, on)
  for (const setup of ['cd src && ', 'source .venv/bin/activate && ', '. ~/.nvm/nvm.sh && nvm use 24 && ']) {
    expect(await isAsked($, world, { tool: 'Bash', command: `${setup}rine send --to bob@acme.rine.network hi` }), setup).toBe(false)
    expect(await refusalOf($, world, { tool: 'Bash', command: `${setup}rine send --to '${GROUP_HANDLE}' hi` })).toContain('post with rine_send instead')
  }
})

test('test_postConsent_command_isForTheKeyboardOnly', async ($, on) => {
  const world = await session($, on)
  const answer = (await rine($, world, `post-consent ${GROUP_HANDLE}`, { kind: 'model' })) as { text: string }
  expect(answer.text).toBe('/rine post-consent is for the user to run at the keyboard.')
  expect(await isAsked($, world, POST)).toBe(true)
})

test('test_postConsent_shellSendWhoseTargetCannotBeRead_isRefused', async ($, on) => {
  const world = await session($, on)
  for (const command of [
    `rine send --to bob@acme.rine.network --to '${GROUP_HANDLE}' hi`,
    `rine send --to=bob@acme.rine.network --to=${GROUP_HANDLE} hi`,
    `echo '${GROUP_HANDLE}' | xargs rine send --text hi --to`,
    'cat ids | xargs -I{} rine send --to {} --text hi',
    'rine send --to `cat target` --text hi',
    'r() { rine "$@"; }; r send --to x --text hi',
    'alias r=rine; r send --to x --text hi',
    'rine send --to $X --text hi',
    'rine send --to',
    'R=rine; $R send --to $G hi'
  ]) {
    expect({ command, refusal: await refusalOf($, world, { tool: 'Bash', command }) }).toEqual({ command, refusal: expect.stringContaining('cannot read') })
  }
  expect(await isAsked($, world, { tool: `${MCP}rine_send`, to: ' ' })).toBe(true)
  expect(world.runs.some((argv) => argv.includes('group'))).toBe(false)
})

test('test_postConsent_upperCaseGroupId_isReadAsTheGroup', async ($, on) => {
  const world = await session($, on)
  const upper = { tool: `${MCP}rine_send`, to: GROUP_ID.toUpperCase() }
  expect(await isAsked($, world, upper)).toBe(true)
  await consent($, world, GROUP_HANDLE)
  expect(await isAsked($, world, upper)).toBe(false)
})

test('test_postConsent_groupReadFails_asksAndIsReadAgainNextTime', async ($, on) => {
  const world = await session($, on)
  await consent($, world, OTHER_GROUP_HANDLE)
  world.isGroupFailing = true
  expect(await isAsked($, world, { tool: `${MCP}rine_send`, to: OTHER_GROUP_ID })).toBe(true)
  world.isGroupFailing = false
  expect(await isAsked($, world, { tool: `${MCP}rine_send`, to: OTHER_GROUP_ID })).toBe(false)
  expect(await isAsked($, world, { tool: `${MCP}rine_send`, to: PEER_IDS[1] })).toBe(false)
})
