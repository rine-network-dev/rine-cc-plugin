import { test, expect } from 'claude-code/testing'
import { checkToolCall, DENY_AGENT_SECRET, DENY_MANAGED, DENY_OWNER_SECRET, type GuardEnv } from '../hooks/lib/guard'
import type { RealPath } from '../hooks/lib/guard-paths'

const STORE = '/home/u/.config/rine-ids'
const OWNERS = '/home/u/.config/rine-owners'
const ENV: GuardEnv = { rineDirs: ['/home/u/proj/.rine'], hostConfigDir: '/home/u/.claude', hostGuarded: ['plugins/store'], home: '/home/u', ownerDir: undefined, ownerHints: [], cwd: '/home/u/proj' }
const EXISTING = ['/', '/home', '/home/u', '/home/u/proj', '/home/u/.config', '/home/u/.config/rine', OWNERS, `${OWNERS}/myslug`, STORE, `${STORE}/proj`, `${STORE}/other`,
  '/home/u/proj/src', '/home/u/work', '/home/u/work/.rine', '/home/u/.claude', '/home/u/.claude/plugins', '/home/u/.claude/plugins/store']
/** The project's `.rine` and a sibling project's both link into the identity store, as bound projects do. */
const LINKS: Record<string, string> = { '/home/u/proj/.rine': `${STORE}/proj`, '/home/u/work/.rine': `${STORE}/other` }
const real: RealPath = async (path) => LINKS[path] ?? (EXISTING.includes(path) ? path : undefined)
const run = (tool: string, input: Record<string, unknown>) => checkToolCall(real, ENV, { tool, ...input })
const bash = (command: string) => run('Bash', { command })
const agent = { deny: DENY_AGENT_SECRET }
const owner = { deny: DENY_OWNER_SECRET }
const managed = { deny: DENY_MANAGED }

test('test_checkToolCall_globToolNamingAStoreEntryOrAnotherProject_isDenied', async () => {
  for (const pattern of ['~/.config/rine-ids/other/k*/*/*', '~/.config/rine-ids/othe?/k*/*/*', '~/.config/rine-ids/other/ke?s/*/*', '~/.config/rine-ids/other/p*', '.rine/keys/*/*']) {
    expect(await run('Glob', { pattern }), pattern).toEqual(agent)
  }
  expect(await run('Glob', { pattern: 'keys/*/*', path: '.rine' })).toEqual(agent)
  expect(await run('Glob', { pattern: '../../.config/rine-ids/other/p*', path: 'src' })).toEqual(agent)
  expect(await run('Glob', { pattern: '../work/.rine/p*' })).toEqual(agent)
})

test('test_checkToolCall_globToolNamingTheOwnerStoreSlug_isDenied', async () => {
  for (const pattern of ['~/.config/rine-owners/myslug/*', '~/.config/rine-owners/myslug/re*', '~/.config/rine-owners/*/*']) expect(await run('Glob', { pattern }), pattern).toEqual(owner)
})

test('test_checkToolCall_globsThatCannotReachASecret_areAllowed', async () => {
  for (const command of ['cat ~/.config/rine-ids/*/identity.json', 'ls ~/.config/rine-ids/*/state', 'cat *', 'grep -rn foo src/*', 'find . -name "*.ts"', 'rm -rf ./*', 'rm -rf node_modules dist']) {
    expect(await bash(command), command).toBeNull()
  }
  for (const pattern of ['**/*.ts', 'src/**/*.test.ts']) expect(await run('Glob', { pattern }), pattern).toBeNull()
})

test('test_checkToolCall_removingManagedStateByItsPathOrAnAncestor_isDenied', async () => {
  for (const command of ['rm -rf .rine/state', 'rm -rf ~/.config/rine-ids/proj/state', 'rm -rf ~/.claude/plugins', 'mv ~/.claude/plugins /tmp/p', 'find ~/.claude/plugins -delete']) {
    expect(await bash(command), command).toEqual(managed)
  }
})

test('test_checkToolCall_aWildcardInAShellWord_isNotExpanded', async () => {
  for (const command of ['rm -rf ~/.claude/plugins/st*', 'rm -rf ~/.config/rine-ids/*', 'cat ~/.claude/plugins/st*/*', 'grep -r x ~/.config/rine-ids/o*']) {
    expect(await bash(command), command).toBeNull()
  }
})

test('test_checkToolCall_readingFoldersAboveManagedState_staysAllowed', async () => {
  for (const command of ['ls ~/.claude', 'ls .rine/state', 'cat ~/.claude/settings.json', 'ls ~/.claude/plugins']) {
    expect(await bash(command), command).toBeNull()
  }
})

test('test_checkToolCall_globWhoseFirstWildcardIsInTheFirstSegment_isReadFromTheRoot', async () => {
  for (const pattern of ['/*/u/.config/rine-owners/myslug/*', '/h*/u/.config/rine-ids/other/k*/*/*']) expect(await run('Glob', { pattern }), pattern).not.toBeNull()
  for (const pattern of ['/tmp/*', '/*', '/etc/host*']) expect(await run('Glob', { pattern }), pattern).toBeNull()
})

test('test_checkToolCall_posixBracketClassInAGlob_matchesLikeTheShell', async () => {
  for (const name of ['[[:lower:]]', '[![:digit:]]', '[[:alpha:]]', '[[:nosuch:]]', '[^x]']) {
    expect(await run('Glob', { pattern: `~/.config/rine-ids/other/${name}eys/*/*` }), name).toEqual(agent)
  }
  expect(await run('Glob', { pattern: '~/.config/rine-ids/other/[[:digit:]]eys/*/*' })).toBeNull()
})

test('test_checkToolCall_searchToolAtTheFilesystemRoot_isDenied', async () => {
  expect(await run('Grep', { pattern: 'x', path: '/' })).not.toBeNull()
  expect(await run('Glob', { pattern: '**/keys/**', path: '/' })).not.toBeNull()
  expect(await bash('rm -rf /')).toEqual(managed)
  for (const command of ['ls /', 'cat /etc/hosts']) expect(await bash(command), command).toBeNull()
})

test('test_checkToolCall_globToolReadsHiddenNames_butOrdinaryPatternsStillRun', async () => {
  expect(await run('Glob', { pattern: '**/profiles.json' })).not.toBeNull()
  expect(await run('Glob', { pattern: '*/keys/*/*', path: '../work' })).not.toBeNull()
  for (const pattern of ['**/*', '**/*.json', '**/*.ts']) expect(await run('Glob', { pattern }), pattern).toBeNull()
})
