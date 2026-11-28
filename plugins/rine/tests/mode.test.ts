import { test, expect } from 'claude-code/testing'
import { createKit, type Kit } from './kit'
import {
  ConfigSource,
  detectMode,
  IdentityIssue,
  isBelowFloor,
  parseCliVersion,
  permissionModeFrom,
  RINE_CLI_TESTED_FLOOR
} from '../hooks/lib/mode'
import { AGENT } from './entry-kit'

const interactive = { projectDir: '/work', isInteractive: true }
const headless = { projectDir: '/work', isInteractive: false }
const LINK = '/work/.rine'

const whoami = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({ principal: `agent:${AGENT}`, config_dir: LINK, source: 'project', agent: 'alice@acme.rine.network', agent_id: AGENT, ...over })

/** A CLI at `version` whose `rine --json whoami` answers `answer`. */
function cli(kit: Kit, answer: { exitCode: number; stdout: string } | Error, version = '0.25.0\n'): void {
  kit.setRun((argv) => (argv[1] === '--version' ? { exitCode: 0, stdout: version, stderr: '' } : answer instanceof Error ? answer : { ...answer, stderr: '' }))
}

const answers = (stdout: string, exitCode = 0) => ({ exitCode, stdout })

test('test_detectMode_headless_readsTheIdentityStoreAndWritesNothing', async () => {
  const kit = createKit()
  const list = { identities: [{ name: 'p', path: LINK, source: 'project', current: true, registered: true }] }
  kit.setRun(() => ({ exitCode: 0, stdout: JSON.stringify(list), stderr: '' }))
  const detected = await detectMode(kit.ports, headless)
  expect(detected.mode).toBe('headless')
  expect(detected.identity.configDir).toBe(LINK)
  expect(detected.identity.source).toBe(ConfigSource.Project)
  expect(kit.runs).toEqual([['rine', '--json', 'identity', 'list']])
  expect(kit.fs.files.size).toBe(0)
})

test('test_detectMode_headlessWithoutARegisteredIdentity_isUnregisteredNotConnected', async () => {
  const kit = createKit()
  const list = { identities: [{ name: 'p', path: LINK, source: 'global', current: true, registered: false }] }
  kit.setRun(() => ({ exitCode: 0, stdout: JSON.stringify(list), stderr: '' }))
  const detected = await detectMode(kit.ports, headless)
  expect(detected.mode).toBe('unregistered')
  expect(detected.identity.configDir).toBe(LINK)
  expect(kit.fs.files.size).toBe(0)
})

test('test_detectMode_headlessCliAnswersNothing_staysHeadlessWithNoDir', async () => {
  const kit = createKit()
  kit.setRun(() => new Error('ENOENT'))
  const detected = await detectMode(kit.ports, headless)
  expect(detected.mode).toBe('headless')
  expect(detected.identity.configDir).toBe('')
})

test('test_detectMode_runRejects_isMcpOnly', async () => {
  const kit = createKit()
  kit.setRun(() => new Error('ENOENT'))
  const detected = await detectMode(kit.ports, interactive)
  expect(detected.mode).toBe('mcp-only')
  expect(detected.identity.cliVersion).toBeNull()
  expect(detected.identity.isBelowFloor).toBe(false)
  expect(detected.identity.configDir).toBe('')
})

test('test_detectMode_cliResolvesAnAgent_isReadyWithTheDirTheCliNamed', async () => {
  const kit = createKit()
  cli(kit, answers(whoami()))
  const detected = await detectMode(kit.ports, interactive)
  expect(detected.mode).toBe('ready')
  expect(detected.identity).toEqual({
    handle: 'alice@acme.rine.network',
    agentId: AGENT,
    configDir: LINK,
    source: ConfigSource.Project,
    copiedFrom: null,
    hasAdminTier: false,
    issue: null,
    cliVersion: '0.25.0',
    isBelowFloor: false,
    isStateWritable: true
  })
})

test('test_detectMode_whoamiNamesACopiedIdentity_carriesTheOrigin', async () => {
  const kit = createKit()
  cli(kit, answers(whoami({ copied_from: '/home/u/.config/rine-ids/shared' })))
  const detected = await detectMode(kit.ports, interactive)
  expect(detected.identity.copiedFrom).toBe('/home/u/.config/rine-ids/shared')
})

test('test_detectMode_whoamiNamesAnAdminTier_marksTheHostAsAbleToCreateAgents', async () => {
  const kit = createKit()
  cli(kit, answers(whoami({ tiers: { agent: `agent:${AGENT}`, admin: 'org:1' } })))
  expect((await detectMode(kit.ports, interactive)).identity.hasAdminTier).toBe(true)
  cli(kit, answers(whoami({ tiers: { agent: `agent:${AGENT}`, admin: null } })))
  expect((await detectMode(kit.ports, interactive)).identity.hasAdminTier).toBe(false)
})

test('test_detectMode_loggedOut_isUnregisteredWithTheDirItWouldUse', async () => {
  const kit = createKit()
  cli(kit, answers(JSON.stringify({ logged_in: false, config_dir: LINK, source: 'global' })))
  const detected = await detectMode(kit.ports, interactive)
  expect(detected.mode).toBe('unregistered')
  expect(detected.identity.agentId).toBeNull()
  expect(detected.identity.configDir).toBe(LINK)
  expect(detected.identity.source).toBe(ConfigSource.Global)
})

test('test_detectMode_everyRunCarriesTheProjectDirAndNothingElse', async () => {
  const kit = createKit()
  const envs: (Record<string, string> | undefined)[] = []
  const inner = kit.ports.run
  kit.ports.run = async (argv, init) => {
    envs.push(init?.env)
    return inner(argv, init)
  }
  cli(kit, answers(whoami()))
  await detectMode(kit.ports, interactive)
  expect(envs).toEqual([{ CLAUDE_PROJECT_DIR: '/work' }, { CLAUDE_PROJECT_DIR: '/work' }])
})

test('test_detectMode_probeWriteFails_marksStateReadOnly', async () => {
  const kit = createKit()
  kit.fs.isWriteFailing = true
  cli(kit, answers(whoami()))
  const detected = await detectMode(kit.ports, interactive)
  expect(detected.identity.isStateWritable).toBe(false)
})

test('test_detectMode_probe_isWrittenInTheDirTheCliNamed', async () => {
  const kit = createKit()
  cli(kit, answers(whoami()))
  await detectMode(kit.ports, interactive)
  expect([...kit.fs.files.keys()]).toEqual([`${LINK}/state/cc/.probe`])
})

test('test_parseCliVersion', async () => {
  expect(parseCliVersion('0.25.0\n')).toBe('0.25.0')
  expect(parseCliVersion('0.21.0-rc.1')).toBe('0.21.0')
  expect(parseCliVersion('garbage')).toBeNull()
  expect(parseCliVersion('')).toBeNull()
  expect(parseCliVersion('1.2')).toBeNull()
})

test('test_isBelowFloor', async () => {
  expect(RINE_CLI_TESTED_FLOOR).toBe('0.25.0')
  expect(isBelowFloor('0.19.0')).toBe(true)
  expect(isBelowFloor('0.24.99')).toBe(true)
  expect(isBelowFloor('0.25.0')).toBe(false)
  expect(isBelowFloor('0.25.1')).toBe(false)
  expect(isBelowFloor('1.0.0')).toBe(false)
  expect(isBelowFloor('0.100.0')).toBe(false)
  expect(isBelowFloor(null)).toBe(false)
})

test('test_detectMode_cliBelowFloor_flagsIsBelowFloor', async () => {
  const kit = createKit()
  cli(kit, answers(whoami()), '0.19.0')
  const detected = await detectMode(kit.ports, interactive)
  expect(detected.identity.isBelowFloor).toBe(true)
})

test('test_detectMode_versionNonZeroExit_cliVersionNull_notBelowFloor', async () => {
  const kit = createKit()
  kit.setRun(() => ({ exitCode: 1, stdout: '', stderr: 'nope' }))
  const detected = await detectMode(kit.ports, interactive)
  expect(detected.identity.cliVersion).toBeNull()
  expect(detected.identity.isBelowFloor).toBe(false)
})

test('test_detectMode_versionUnparseable_cliVersionNull_notBelowFloor', async () => {
  const kit = createKit()
  kit.setRun(() => ({ exitCode: 0, stdout: 'garbage', stderr: '' }))
  const detected = await detectMode(kit.ports, interactive)
  expect(detected.identity.cliVersion).toBeNull()
  expect(detected.identity.isBelowFloor).toBe(false)
})

test('test_permissionModeFrom_mainLoopEvent_recorded', async () => {
  expect(permissionModeFrom({ permission_mode: 'plan' }, null)).toBe('plan')
})

test('test_permissionModeFrom_subagentEvent_ignored', async () => {
  expect(permissionModeFrom({ permission_mode: 'plan', agent_id: 'sub-1' }, 'acceptEdits')).toBe('acceptEdits')
})

test('test_permissionModeFrom_missingMode_keepsCurrent', async () => {
  expect(permissionModeFrom({}, 'acceptEdits')).toBe('acceptEdits')
})

test('test_permissionModeFrom_startsNull', async () => {
  expect(permissionModeFrom({}, null)).toBeNull()
})

test('test_detectMode_principalWithoutAgentId_isSeveralAgents', async () => {
  const kit = createKit()
  cli(kit, answers(JSON.stringify({ principal: 'org:o-1', config_dir: LINK, source: 'env' })))
  const detected = await detectMode(kit.ports, interactive)
  expect(detected.mode).toBe('ready')
  expect(detected.identity.agentId).toBeNull()
  expect(detected.identity.issue).toBe(IdentityIssue.SeveralAgents)
  expect(detected.identity.configDir).toBe(LINK)
})

test('test_detectMode_whoamiFailsOrIsUnusable_isUnreachable', async () => {
  const unusable = [
    answers('', 1),
    answers('not json'),
    answers('{"logged_in":false}'),
    answers(JSON.stringify({ agent_id: AGENT })),
    answers(whoami({ source: 'registry' })),
    answers(whoami({ config_dir: '' })),
    answers(whoami({ agent_id: '../../etc' })),
    answers(whoami({ agent_id: 'a-1' })),
    answers(JSON.stringify({ config_dir: LINK, source: 'env' }))
  ]
  for (const result of unusable) {
    const kit = createKit()
    cli(kit, result)
    const { identity } = await detectMode(kit.ports, interactive)
    expect(identity.issue, result.stdout).toBe(IdentityIssue.Unreachable)
    expect(identity.agentId, result.stdout).toBeNull()
  }
})

test('test_detectMode_whoamiFailsButTheOfflineListNamesTheDir_keepsTheDirAndTheIssue', async () => {
  const kit = createKit()
  const list = { identities: [{ name: 'p', path: LINK, source: 'project', current: true, registered: true }] }
  kit.setRun((argv) => argv[1] === '--version' ? { exitCode: 0, stdout: '0.25.0\n', stderr: '' } : argv.includes('whoami') ? { exitCode: 1, stdout: '', stderr: '' } : { exitCode: 0, stdout: JSON.stringify(list), stderr: '' })
  const { identity } = await detectMode(kit.ports, interactive)
  expect(identity.issue).toBe(IdentityIssue.Unreachable)
  expect(identity.agentId).toBeNull()
  expect(identity.configDir).toBe(LINK)
  expect(identity.source).toBe(ConfigSource.Project)
})

test('test_detectMode_whoamiRejects_isReadyButUnreachable', async () => {
  const kit = createKit()
  cli(kit, new Error('boom'))
  const detected = await detectMode(kit.ports, interactive)
  expect(detected.mode).toBe('ready')
  expect(detected.identity.issue).toBe(IdentityIssue.Unreachable)
})

test('test_detectMode_resolvedAgent_hasNoIssue', async () => {
  const kit = createKit()
  cli(kit, answers(whoami()))
  expect((await detectMode(kit.ports, interactive)).identity.issue).toBeNull()
})
