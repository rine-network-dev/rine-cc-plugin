import { test, expect } from 'claude-code/testing'
import { checkToolCall, DENY_AGENT_SECRET, DENY_BOUND_DIRS, DENY_MANAGED, DENY_OWNER_SECRET, type GuardEnv } from '../hooks/lib/guard'
import type { RealPath } from '../hooks/lib/guard-paths'
import { ownerHints } from '../hooks/lib/owner-hint'
import { createKit } from './kit'

const AGENT = '1b4e28ba-2fa1-41d2-883f-0016d3cca427'
const STORE = '/home/u/.config/rine-ids'
const ENV: GuardEnv = { rineDirs: ['/home/u/proj/.rine'], hostConfigDir: '/home/u/.claude', hostGuarded: ['plugins/store'], home: '/home/u', ownerDir: undefined, ownerHints: [], cwd: '/home/u/proj' }
const EXISTING = ['/', '/home', '/home/u', '/home/u/proj', '/home/u/proj/.rine', '/home/u/.config', '/home/u/.config/rine',
  STORE, `${STORE}/proj`, `${STORE}/other`, '/home/u/work', '/srv', '/srv/cfg']

/** An in-memory `realPath`: existing paths map to themselves unless `links` redirects them. */
function fakeReal(links: Record<string, string> = {}): RealPath {
  return async (path) => (path in links ? links[path] : EXISTING.includes(path) ? path : undefined)
}
/** The session's project holds a `.rine` link into the identity store, as every bound project does. */
const LINKED = fakeReal({ '/home/u/proj/.rine': `${STORE}/proj` })

const FILE_TOOLS = [
  { tool: 'Read', field: 'file_path' },
  { tool: 'Edit', field: 'file_path' },
  { tool: 'Write', field: 'file_path' },
  { tool: 'MultiEdit', field: 'file_path' },
  { tool: 'NotebookEdit', field: 'notebook_path' },
  { tool: 'Grep', field: 'path' },
  { tool: 'Glob', field: 'path' }
] as const
const call = (tool: string, field: string, path: string) => ({ tool, [field]: path, pattern: 'x' })
const DENY = { deny: DENY_AGENT_SECRET }

test('test_checkToolCall_everyToolOnTheSessionKeysAndProfiles_isDenied', async () => {
  for (const { tool, field } of FILE_TOOLS) {
    for (const path of [`/home/u/proj/.rine/keys/${AGENT}/sign.key`, '/home/u/proj/.rine/profiles.json']) {
      expect(await checkToolCall(fakeReal(), ENV, call(tool, field, path)), `${tool} ${path}`).toEqual(DENY)
    }
  }
})

test('test_checkToolCall_rineConfigDirFromTheEnvironment_isProtectedLikeTheSessionDir', async () => {
  const env = { ...ENV, rineDirs: ['/home/u/proj/.rine', '/srv/cfg'] }
  expect(await checkToolCall(fakeReal(), env, { tool: 'Read', file_path: '/srv/cfg/profiles.json' })).toEqual(DENY)
  expect(await checkToolCall(fakeReal(), env, { tool: 'Read', file_path: `/srv/cfg/keys/${AGENT}/read.key` })).toEqual(DENY)
  expect(await checkToolCall(fakeReal(), env, { tool: 'Read', file_path: '/srv/cfg/identity.json' })).toBeNull()
})

test('test_checkToolCall_globalConfigDirKeys_areProtectedWhateverTheSessionDirIs', async () => {
  expect(await checkToolCall(fakeReal(), ENV, { tool: 'Read', file_path: `/home/u/.config/rine/keys/${AGENT}/sign.key` })).toEqual(DENY)
  expect(await checkToolCall(fakeReal(), ENV, { tool: 'Edit', file_path: '/home/u/.config/rine/profiles.json' })).toEqual(DENY)
})

test('test_checkToolCall_symlinkedProjectRine_landsOnTheStoreEntryAndIsDenied', async () => {
  expect(await checkToolCall(LINKED, ENV, { tool: 'Read', file_path: '/home/u/proj/.rine/profiles.json' })).toEqual(DENY)
  expect(await checkToolCall(LINKED, ENV, { tool: 'Read', file_path: `/home/u/proj/.rine/keys/${AGENT}/sign.key` })).toEqual(DENY)
  expect(await checkToolCall(LINKED, ENV, { tool: 'Write', file_path: `${STORE}/proj/profiles.json` })).toEqual(DENY)
})

test('test_checkToolCall_anyStoreEntryKeysAndProfiles_areDenied_otherStoreFilesAreNot', async () => {
  expect(await checkToolCall(LINKED, ENV, { tool: 'Read', file_path: `${STORE}/other/keys/${AGENT}/sign.key` })).toEqual(DENY)
  expect(await checkToolCall(LINKED, ENV, { tool: 'Read', file_path: `${STORE}/other/profiles.json` })).toEqual(DENY)
  expect(await checkToolCall(LINKED, ENV, { tool: 'Read', file_path: `${STORE}/other/identity.json` })).toBeNull()
  expect(await checkToolCall(LINKED, ENV, { tool: 'Read', file_path: `${STORE}/other/profiles.json.md` })).toBeNull()
})

test('test_checkToolCall_unresolvedProjectRineKeys_areDeniedByPath', async () => {
  const deny = (path: string) => checkToolCall(fakeReal(), ENV, { tool: 'Read', file_path: path })
  expect(await deny(`/home/u/work/clone/.rine/keys/${AGENT}/sign.key`)).toEqual(DENY)
  expect(await deny('/home/u/work/clone/.rine/profiles.json')).toEqual(DENY)
  expect(await deny('/home/u/work/clone/.rine/identity.json')).toBeNull()
  expect(await deny(`/home/u/work/clone/.rinex/keys/${AGENT}`)).toBeNull()
})

test('test_checkToolCall_aProfilesJsonOfAnotherProject_isNotDeniedByNameInAPath', async () => {
  expect(await checkToolCall(fakeReal(), ENV, { tool: 'Read', file_path: '/home/u/work/profiles.json' })).toBeNull()
  expect(await checkToolCall(fakeReal(), ENV, { tool: 'Edit', file_path: '/home/u/work/profiles.json' })).toBeNull()
})

test('test_checkToolCall_searchFromAFolderHoldingProtectedFiles_isDenied', async () => {
  for (const { tool, path } of [
    { tool: 'Grep', path: STORE },
    { tool: 'Grep', path: `${STORE}/proj` },
    { tool: 'Glob', path: '/home/u/.config/rine' },
    { tool: 'Glob', path: '/home/u/work/clone/.rine' }
  ]) {
    expect(await checkToolCall(LINKED, ENV, { tool, path, pattern: 'x' }), `${tool} ${path}`).toEqual(DENY)
  }
  for (const path of ['/home/u/proj', `${STORE}/proj/state`, '/home/u/work']) {
    expect(await checkToolCall(LINKED, ENV, { tool: 'Grep', path, pattern: 'x' }), path).toBeNull()
  }
})

test('test_checkToolCall_shellCommandNamingProfilesOrKeys_isDenied', async () => {
  for (const command of [
    'cat .rine/profiles.json',
    `cat keys/${AGENT}/sign.key`,
    'cat ~/.config/rine/profiles.json',
    `cat $HOME/.config/rine/keys/${AGENT}/sign.key`,
    'cat ~/.config/rine-ids/*/profiles.json',
    'tar c ~/.config/rine/keys/*',
    'grep -r id /home/u/.config/rine-ids/other/keys'
  ]) {
    expect(await checkToolCall(LINKED, ENV, { tool: 'Bash', command }), command).toEqual(DENY)
  }
})

test('test_checkToolCall_identityCommandsThatNameNoFile_stayAllowed', async () => {
  for (const command of ['rine identity show', 'rine whoami --json', 'rine --json identity list', 'ls .rine']) {
    expect(await checkToolCall(LINKED, ENV, { tool: 'Bash', command }), command).toBeNull()
  }
})

test('test_checkToolCall_writesUnderTheStateFolderOfALinkedRine_stayDenied', async () => {
  expect(await checkToolCall(LINKED, ENV, { tool: 'Write', file_path: '/home/u/proj/.rine/state/cc/prefs.json' })).toEqual({ deny: DENY_MANAGED })
})

test('test_checkToolCall_writeToTheBoundDirsRegistry_isDenied_butReadingItIsNot', async () => {
  const registry = '/home/u/.config/rine/bound-dirs.json'
  for (const tool of ['Edit', 'Write', 'NotebookEdit']) {
    const input = tool === 'NotebookEdit' ? { tool, notebook_path: registry } : { tool, file_path: registry }
    expect(await checkToolCall(LINKED, ENV, input), tool).toEqual({ deny: DENY_BOUND_DIRS })
  }
  expect(await checkToolCall(LINKED, ENV, { tool: 'Read', file_path: registry })).toBeNull()
  const link = fakeReal({ '/home/u/work/b.json': registry })
  expect(await checkToolCall(link, ENV, { tool: 'Write', file_path: '/home/u/work/b.json' })).toEqual({ deny: DENY_BOUND_DIRS })
})

test('test_checkToolCall_shellCommandNamingTheBoundDirsRegistry_isDenied', async () => {
  for (const command of ['echo {} > ~/.config/rine/bound-dirs.json', 'cat bound-dirs.json', 'rm -f $HOME/.config/rine/bound-dirs.json']) {
    expect(await checkToolCall(LINKED, ENV, { tool: 'Bash', command }), command).toEqual({ deny: DENY_BOUND_DIRS })
  }
  expect(await checkToolCall(LINKED, ENV, { tool: 'Bash', command: 'rine identity adopt --confirm bob@x.rine.network' })).toBeNull()
})

const OWNER = { deny: DENY_OWNER_SECRET }
const MANAGED = { deny: DENY_MANAGED }
const bash = (command: string, env: GuardEnv = ENV) => checkToolCall(LINKED, env, { tool: 'Bash', command })

test('test_checkToolCall_ownerStoreAndIdentityOwnerDirHint_areOwnerSecrets', async () => {
  const read = (file_path: string, env: GuardEnv = ENV) => checkToolCall(LINKED, env, { tool: 'Read', file_path })
  const hinted = { ...ENV, ownerHints: ['/srv/owner'] }
  expect(await read('/home/u/.config/rine-owners/proj/token_cache.json')).toEqual(OWNER)
  expect(await bash('cat ~/.config/rine-owners/proj/token_cache.json')).toEqual(OWNER)
  expect(await bash('cat /srv/owner/token_cache.json')).toBeNull()
  expect(await read('/srv/owner/token_cache.json', hinted)).toEqual(OWNER)
  expect(await bash('cat /srv/owner/token_cache.json', hinted)).toEqual(OWNER)
})

test('test_checkToolCall_readPathSpelledWithHomeOrRelative_landsWhereItOpens', async () => {
  const env = { ...ENV, rineDirs: [...ENV.rineDirs, '/home/u/cfg'], cwd: '/home/u/cfg' }
  const read = (file_path: string) => checkToolCall(LINKED, env, { tool: 'Read', file_path })
  expect(await read('~/cfg/profiles.json')).toEqual(DENY)
  expect(await read('profiles.json')).toEqual(DENY)
  expect(await read('~/.config/rine-owner/root.key')).toEqual(OWNER)
  expect(await read('~someone/.config/rine/profiles.json')).toEqual(DENY)
  expect(await read('~/anything/at/all.ts')).toBeNull()
  expect(await read('src/a.ts')).toBeNull()
})

test('test_ownerHints_identityJsonOwnerDir_isRead', async () => {
  const kit = createKit()
  kit.fs.files.set('/cfg/identity.json', JSON.stringify({ home: 'x', owner_dir: '/srv/owner' }))
  kit.fs.files.set('/other/identity.json', 'not json')
  expect(await ownerHints(kit.ports.fs, ['/cfg', '/other', '/none'])).toEqual(['/srv/owner'])
})

test('test_checkToolCall_stateCcOfAnyConfigDir_isManagedForWrites', async () => {
  const write = (file_path: string, via: RealPath = LINKED) => checkToolCall(via, ENV, { tool: 'Write', file_path })
  for (const path of ['/home/u/.config/rine/state/cc/prefs.json', '/home/u/work/clone/.rine/state/cc/prefs.json', `${STORE}/other/state/cc/prefs.json`]) {
    expect(await write(path), path).toEqual(MANAGED)
  }
  expect(await write('/data/rine/state/cc/prefs.json', async (path) => (path === '/home/u/.config/rine' ? '/data/rine' : LINKED(path)))).toEqual(MANAGED)
  expect(await write('/home/u/work/clone/.rine/state/other.json')).toBeNull()
})

test('test_checkToolCall_shellWritingStateCc_isManagedByTheWordsItSpells', async () => {
  for (const command of ['cp x ~/.config/rine/state/cc/prefs.json', `echo {} > ${STORE}/proj/state/cc/prefs.json`, "echo {} > .rine/state/'cc'/prefs.json"]) {
    expect(await bash(command), command).toEqual(MANAGED)
  }
})
