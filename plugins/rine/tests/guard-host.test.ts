import { test, expect } from 'claude-code/testing'
import { checkToolCall, DENY_MANAGED, DENY_PLUGIN_CMD, DENY_UNPLACED, type GuardEnv, type GuardInput } from '../hooks/lib/guard'
import type { RealPath } from '../hooks/lib/guard-paths'

const CLAUDE: GuardEnv = { rineDirs: ['/home/u/proj/.rine'], hostConfigDir: '/home/u/.claude', hostGuarded: ['plugins/store'], home: '/home/u', ownerDir: undefined, ownerHints: [], cwd: '/home/u/proj' }
const CODEX: GuardEnv = { ...CLAUDE, hostConfigDir: '/home/u/.codex', hostGuarded: ['config.toml', 'hooks.json', 'plugins'] }
const real: RealPath = async (path) => path

const patch = (paths: unknown, env = CLAUDE) => checkToolCall(real, env, { tool: 'apply_patch', paths })
const shell = (command: string, env = CLAUDE) => checkToolCall(real, env, { tool: 'Bash', command })
const write = (file_path: string, env: GuardEnv): Promise<unknown> => checkToolCall(real, env, { tool: 'Write', file_path })

test('test_checkToolCall_applyPatchIntoStateDir_isDenied', async () => {
  expect(await patch(['/home/u/proj/.rine/state/cc/prefs.json'])).toEqual({ deny: DENY_MANAGED })
})

test('test_checkToolCall_applyPatchAmongHarmlessPaths_isDeniedOnTheBadOne', async () => {
  expect(await patch(['/home/u/proj/src/a.ts', '/home/u/proj/.rine/state/cc/lists.json', '/home/u/proj/b.ts'])).toEqual({ deny: DENY_MANAGED })
})

test('test_checkToolCall_applyPatchRelativeAndDotDotPaths_areReadFromTheSessionFolder', async () => {
  expect(await patch(['.rine/state/cc/prefs.json'])).toEqual({ deny: DENY_MANAGED })
  expect(await patch(['src/../.rine/state/cc/prefs.json'])).toEqual({ deny: DENY_MANAGED })
  expect(await patch(['~/proj/.rine/state/cc/prefs.json'])).toEqual({ deny: DENY_MANAGED })
})

test('test_checkToolCall_applyPatchHarmlessPaths_isAllowed', async () => {
  expect(await patch(['/home/u/proj/src/a.ts', 'docs/readme.md'])).toBeNull()
})

test('test_checkToolCall_applyPatchWithoutUsablePaths_isDeniedUnplaced', async () => {
  for (const paths of [undefined, [], 'a.ts', [4], ['']]) {
    expect(await patch(paths)).toEqual({ deny: DENY_UNPLACED })
  }
  expect(await patch(['a.ts'], { ...CLAUDE, cwd: undefined })).toEqual({ deny: DENY_UNPLACED })
})

test('test_checkToolCall_hostGuardedNames_followTheHostConfigDir', async () => {
  expect(await write('/home/u/.codex/config.toml', CODEX)).toEqual({ deny: DENY_MANAGED })
  expect(await write('/home/u/.codex/hooks.json', CODEX)).toEqual({ deny: DENY_MANAGED })
  expect(await write('/home/u/.codex/plugins/cache/rine/x.json', CODEX)).toEqual({ deny: DENY_MANAGED })
  expect(await write('/home/u/.codex/sessions/s.jsonl', CODEX)).toBeNull()
  expect(await shell('sed -i s/a/b/ ~/.codex/config.toml', CODEX)).toEqual({ deny: DENY_MANAGED })
  expect(await shell('rm -rf ~/.codex', CODEX)).toEqual({ deny: DENY_MANAGED })
  expect(await patch(['/home/u/.codex/config.toml'], CODEX)).toEqual({ deny: DENY_MANAGED })
})

test('test_checkToolCall_hostConfigVariableInItsPlainForms_reachesTheGuardedNames', async () => {
  const codex: GuardEnv = { ...CODEX, hostConfigVariable: 'CODEX_HOME' }
  for (const command of ['echo x >> $CODEX_HOME/config.toml', 'cp /tmp/c ${CODEX_HOME}/config.toml', "sed -i 's/a/b/' $CODEX_HOME/hooks.json"]) {
    expect({ command, verdict: await shell(command, codex) }).toEqual({ command, verdict: { deny: DENY_MANAGED } })
  }
  const claude: GuardEnv = { ...CLAUDE, hostConfigVariable: 'CLAUDE_CONFIG_DIR' }
  expect(await shell('cp /tmp/x $CLAUDE_CONFIG_DIR/plugins/store/rine/a.json', claude)).toEqual({ deny: DENY_MANAGED })
  expect(await shell('echo x >> $CODEX_HOME/config.toml', claude)).toBeNull()
  expect(await shell('ls ~/.c* && cat /tmp/*', codex)).toBeNull()
})

test('test_checkToolCall_everydayBraceListsAndTerminalWords_allowed', async () => {
  const lines = ['for i in {1..100}; do echo $i; done', 'touch file{1..200}.txt', 'cat /tmp/{1..100}.log', 'grep -rn TIOCSTI src', 'strace -e ioctl -p 21522', 'tmux source-file ~/.tmux.conf']
  for (const command of lines) expect({ command, verdict: await shell(command, CODEX) }).toEqual({ command, verdict: null })
})

test('test_checkToolCall_claudeHostGuard_leavesCodexNamesAlone', async () => {
  expect(await write('/home/u/.claude/config.toml', CLAUDE)).toBeNull()
  expect(await write('/home/u/.claude/plugins/store/rine/a.json', CLAUDE)).toEqual({ deny: DENY_MANAGED })
})

const EDITS_PLUGIN_PREFS = [
  'rine plugin mute',
  'rine plugin mute 8h',
  'rine plugin unmute',
  'rine --profile work plugin unmute',
  '/usr/local/bin/rine plugin mute forever',
  'cd /tmp && rine plugin mute',
  'echo a; rine plugin unmute',
  'RINE_CONFIG_DIR=/x rine plugin mute forever',
  'A=1 B=2 rine plugin unmute',
  'env rine plugin mute',
  'env -u HOME FOO=1 rine plugin mute',
  'command rine plugin mute',
  'sudo rine plugin mute',
  'sudo -u bob env X=1 rine plugin unmute',
  'npx @rine-network/cli plugin mute',
  'npx -y @rine-network/cli@0.25.0 plugin mute forever',
  'node /home/u/rine/rine-cli/dist/main.js plugin mute',
  'node --no-warnings ./cli/dist/main.js plugin unmute',
  'bash -c "rine plugin mute"',
  'eval rine plugin unmute',
  'echo plugin mute | xargs rine',
  'p=plugin; rine $p mute',
  'rine $(echo plugin) mute',
  'R=rine; $R plugin mute',
  'r() { rine "$@"; }; r plugin mute forever',
  'alias r=rine; r plugin unmute',
  'node $(which rine) plugin mute',
  'v=post-consent; rine plugin $v',
  'timeout 5 rine plugin mute',
  'nohup rine plugin mute &',
  'nice -n 10 rine plugin mute',
  'exec rine plugin unmute',
  'time rine plugin mute',
  'stdbuf -oL rine plugin mute',
  'setsid rine plugin mute',
  'watch -n 60 rine plugin mute',
  '{ rine plugin mute; }',
  'if true; then rine plugin mute; fi',
  '! rine plugin mute',
  "rine plugin mute forever 'x -h' <<< y",
  'rine plugin mute forever -- -h',
  'rine plugin unmute -- --help',
  'rine --profile -h plugin unmute',
  'rine --as --help plugin unmute',
  'rine plugin mute 1h --agent -h',
  'echo mute 1h | xargs rine plugin',
  'R=rine; echo mute | xargs $R --json plugin',
  'R=rine; $R plugin --json mute 1h',
  'echo plugin --json unmute | xargs rine',
  'echo mute | xargs -n1 rine --json plugin'
]

const DOES_NOT_EDIT_PLUGIN_PREFS = [
  String.raw`rine send --to kofi@acme.rine.network --payload "{\"text\":\"$USER asked to mute the build bot\"}"`,
  String.raw`rine send --to kofi@acme.rine.network --payload "{\"text\":\"Build $VERSION of the plugin is out\"}"`,
  'MSG="please mute the bot"; rine send --to kofi@acme.rine.network --payload "$MSG"',
  'docker compose -f compose.cc.yml run --rm cc bash -c "claude plugin install rine@local"',
  'grep -rn mute rine-cli/src | xargs -n1 echo',
  'rine plugin status',
  'rine plugin status --json',
  'rine plugin',
  'rine plugin --help',
  'rine --help plugin mute',
  'rine plugin mute 1h -h',
  'rine plugin post-consent group',
  'rine plugin post-consent all',
  'r() { rine "$@"; }; r plugin post-consent all',
  'find /mnt/storage/build/rine/rine-cli/src -name "*.ts" | xargs grep -n plugin',
  'git ls-files rine/ | xargs grep -ln plugin',
  'rine plugin -h mute',
  'rine --profile work plugin mute --help',
  'echo rine plugin mute',
  'git commit -m "docs: rine plugin mute"',
  'rine inbox --json',
  'rine send --to bob@x.rine.network plugin mute',
  'env rine plugin status',
  'echo sudo rine plugin mute',
  'sudo rine inbox --json',
  'npx @rine-network/cli plugin status',
  'node server.js plugin mute',
  'echo $HOME; rine plugin status',
  'bash -c "rine plugin status"',
  'R=rine; $R inbox --json'
]

test('test_checkToolCall_rinePluginEdit_isDeniedFromTheModelShell', async () => {
  for (const command of EDITS_PLUGIN_PREFS) {
    expect({ command, verdict: await shell(command) }).toEqual({ command, verdict: { deny: DENY_PLUGIN_CMD } })
  }
})

test('test_checkToolCall_rinePluginStatusAndMentions_areAllowed', async () => {
  for (const command of DOES_NOT_EDIT_PLUGIN_PREFS) {
    expect({ command, verdict: await shell(command) }).toEqual({ command, verdict: null })
  }
})

test('test_checkToolCall_otherToolsWithPaths_ignoreThePathsField', async () => {
  const input: GuardInput = { tool: 'Write', file_path: '/home/u/proj/a.ts', paths: ['/home/u/proj/.rine/state/cc/prefs.json'] }
  expect(await checkToolCall(real, CLAUDE, input)).toBeNull()
})
