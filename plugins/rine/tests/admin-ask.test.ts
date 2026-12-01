import { expect, test, type Engine } from 'claude-code/testing'
import { ASKED_TOOLS, ASK_CATALOG_FAILED, ASK_UNREADABLE, adminAskReason, loadCatalog, parseCatalog, type AdminCatalog } from '../hooks/lib/admin-ask'
import type { RunResult } from '../hooks/lib/ports'
import { CATALOG, goLive, newWorld, rine, start, until, type World } from './wiring-kit'

const catalog = (): AdminCatalog => {
  const parsed = parseCatalog(CATALOG)
  if (parsed === null) throw new Error('the kit catalog must parse')
  return parsed
}
const bash = (command: string) => ({ tool: 'Bash', command })
const MCP = 'mcp__plugin_rine_rine__'

test('test_adminAskReason_adminCommandLines_ask', () => {
  for (const command of [
    'rine org freeze',
    'rine --json org freeze',
    'rine --profile p org freeze',
    'rine --as bob agent create x',
    'rine --profile=p org freeze',
    'rine org rules show',
    'rine wallet policy set --max 5',
    'npx -y @rine-network/cli@0.25.0 agent create',
    'npx @rine-network/cli agent create',
    '/usr/local/bin/rine agent create',
    'cd proj && rine org freeze',
    'rine send hi && rine org freeze',
    'bash -c "rine agent create x"'
  ]) {
    expect(adminAskReason(catalog(), bash(command)), command).not.toBeNull()
  }
})

test('test_adminAskReason_agentCommandLines_runWithoutAsking', () => {
  for (const command of [
    'rine --json send bob@x.rine.network hi',
    'rine message send bob@x.rine.network hi',
    'rine wallet policy',
    'rine status',
    'rine auth status',
    'rine whoami',
    'rine --version',
    'ls -la',
    'echo rine',
    'git log --oneline'
  ]) {
    expect(adminAskReason(catalog(), bash(command)), command).toBeNull()
  }
})

test('test_adminAskReason_quotedEscapedOrNodeRunForms_readLikeThePlainCommand', () => {
  for (const command of ['\\rine org freeze', 'ri""ne org freeze', "'rine' org freeze", 'r"i"ne org freeze', 'eval "rine org freeze"', 'node /x/rine-cli/dist/main.js org freeze']) {
    expect(adminAskReason(catalog(), bash(command)), command).toContain('rine org freeze')
  }
})

test('test_adminAskReason_aLineThatRunsRineThroughAVariableOrXargs_asksAsUnreadable', () => {
  for (const command of ['R=rine; $R org freeze', 'echo org freeze | xargs rine', "X='rine org freeze'; eval $X", 'rine $SUB freeze']) {
    expect(adminAskReason(catalog(), bash(command)), command).toBe(ASK_UNREADABLE)
  }
  expect(adminAskReason(catalog(), bash('echo $HOME; ls $DIR'))).toBeNull()
})

test('test_adminAskReason_reasonNamesTheCommand', () => {
  expect(adminAskReason(catalog(), bash('rine --json org freeze'))).toContain('rine org freeze')
  expect(adminAskReason(catalog(), bash('rine wallet policy set'))).toContain('rine wallet policy set')
})

test('test_adminAskReason_mcpTools_askOnlyForAdminOnes', () => {
  expect(adminAskReason(catalog(), { tool: `${MCP}rine_agent_create` })).not.toBeNull()
  expect(adminAskReason(catalog(), { tool: `${MCP}rine_send` })).toBeNull()
  expect(adminAskReason(catalog(), { tool: 'Read' })).toBeNull()
})

test('test_adminAskReason_standaloneEntry_asksLikeThePluginEntry', () => {
  for (const entry of ['mcp__rine__', 'mcp__my-rine__']) {
    expect(adminAskReason(catalog(), { tool: `${entry}rine_agent_create` })).not.toBeNull()
    expect(adminAskReason(catalog(), { tool: `${entry}rine_send` })).toBeNull()
    expect(adminAskReason(null, { tool: `${entry}rine_send` })).not.toBeNull()
  }
  expect(ASKED_TOOLS.test('mcp__rine__rine_agent_create')).toBe(true)
  expect(ASKED_TOOLS.test('mcp__rine__other_tool')).toBe(false)
  expect(adminAskReason(catalog(), { tool: 'Read' })).toBeNull()
})

test('test_adminAskReason_noCatalog_everyRineCommandAndToolAsks', () => {
  for (const e of [bash('rine send hi'), bash('npx @rine-network/cli whoami'), { tool: `${MCP}rine_send` }, { tool: `${MCP}rine_whoami` }]) {
    expect(adminAskReason(null, e), e.tool).toBe(ASK_CATALOG_FAILED)
  }
  expect(adminAskReason(null, bash('ls -la'))).toBeNull()
  expect(adminAskReason(null, { tool: 'Read' })).toBeNull()
})

test('test_parseCatalog_unreadableAnswers_areNull', () => {
  for (const text of ['', 'not json', '[]', '{}', '{"operations":[]}', '{"operations":[{"id":"x","cli":"a","cli_aliases":[]}]}', '{"operations":[{"tier":"agent","cli":"a"}]}']) {
    expect(parseCatalog(text), text).toBeNull()
  }
})

test('test_parseCatalog_unknownTier_isGated', () => {
  const parsed = parseCatalog('{"operations":[{"tier":"owner","cli":"org erase","cli_aliases":[],"mcp":"rine_erase"}]}')
  expect(adminAskReason(parsed, bash('rine org erase'))).not.toBeNull()
  expect(adminAskReason(parsed, { tool: `${MCP}rine_erase` })).not.toBeNull()
})

const answering = (result: RunResult | Error) => {
  const argvs: (readonly string[])[] = []
  const run = async (argv: readonly string[]): Promise<RunResult> => {
    argvs.push(argv)
    if (result instanceof Error) throw result
    return result
  }
  return { run, argvs }
}

test('test_loadCatalog_askedOffline_runsTheCatalogCommandAndParsesIt', async () => {
  const { run, argvs } = answering({ exitCode: 0, stdout: CATALOG, stderr: '' })
  expect(await loadCatalog(run)).toEqual(catalog())
  expect(argvs).toEqual([['rine', '--json', 'catalog']])
})

test('test_loadCatalog_failedRunOrBadAnswer_isNull', async () => {
  expect(await loadCatalog(answering({ exitCode: 1, stdout: CATALOG, stderr: '' }).run)).toBeNull()
  expect(await loadCatalog(answering({ exitCode: 0, stdout: 'oops', stderr: '' }).run)).toBeNull()
  expect(await loadCatalog(answering(new Error('spawn rine ENOENT')).run)).toBeNull()
})

const catalogRuns = (world: World): number => world.runs.filter((argv) => argv.includes('catalog')).length

/** Whether the plugin's ask hook stopped the call: an asked call never reaches the engine's own `classic.PreToolUse` hooks. */
const isAsked = async ($: Engine, world: World, input: object): Promise<boolean> => {
  const reached = world.reached.length
  expect(await $.tool.call(input as never)).toEqual({ result: 'done' })
  return world.reached.length === reached
}

test('test_askAdmin_prefOffByDefault_changesNothingAndRunsNoCatalog', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  expect(await isAsked($, world, bash('rine agent create x'))).toBe(false)
  expect(await isAsked($, world, { tool: `${MCP}rine_agent_create` })).toBe(false)
  expect(catalogRuns(world)).toBe(0)
})

test('test_askAdmin_prefOn_asksForAdminOnlyAndReadsTheCatalogOnce', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  expect(((await rine($, world, 'ask-admin on')) as { text: string }).text).toContain('ask-admin on')
  expect(await isAsked($, world, bash('rine --json org freeze'))).toBe(true)
  expect(await isAsked($, world, { tool: `${MCP}rine_agent_create` })).toBe(true)
  expect(await isAsked($, world, bash('rine --json send bob@x.rine.network hi'))).toBe(false)
  expect(await isAsked($, world, { tool: 'Read', file_path: '/proj/a.txt' })).toBe(false)
  expect(catalogRuns(world)).toBe(1)
})

test('test_askAdmin_prefTurnedBackOff_stopsAsking', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  await rine($, world, 'ask-admin on')
  expect(await isAsked($, world, bash('rine org freeze'))).toBe(true)
  expect(((await rine($, world, 'ask-admin off')) as { text: string }).text).toContain('ask-admin off')
  expect(await isAsked($, world, bash('rine org freeze'))).toBe(false)
})

test('test_askAdmin_catalogFails_everyRineCallAsksAndTheStatusLineSaysSo', async ($, on) => {
  const world = newWorld(on, { catalog: null })
  await start($, world)
  await goLive(world)
  await rine($, world, 'ask-admin on')
  expect(await isAsked($, world, bash('rine send bob@x.rine.network hi'))).toBe(true)
  expect(await isAsked($, world, { tool: `${MCP}rine_whoami` })).toBe(true)
  expect(await isAsked($, world, bash('ls'))).toBe(false)
  await until(world, () => world.statuses.some((text) => text?.includes('ask-admin: catalog unreadable') === true), 'the status line problem')
  await rine($, world, 'ask-admin off')
  await until(world, () => world.statuses.at(-1)?.includes('catalog unreadable') === false, 'the status line clear')
})

test('test_askAdmin_command_isForTheKeyboardOnly', async ($, on) => {
  const world = newWorld(on)
  await start($, world)
  await goLive(world)
  const answer = (await rine($, world, 'ask-admin on', { kind: 'model' })) as { text: string }
  expect(answer.text).toBe('/rine ask-admin is for the user to run at the keyboard.')
  expect(await isAsked($, world, bash('rine org freeze'))).toBe(false)
  expect(catalogRuns(world)).toBe(0)
})
