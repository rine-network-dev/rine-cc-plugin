import { test, expect } from 'claude-code/testing'
import { checkToolCall, DENY_MANAGED, type GuardEnv } from '../hooks/lib/guard'
import type { RealPath } from '../hooks/lib/guard-paths'

/** A project whose `.rine` is a real folder, so a removal over the project folder reaches managed state. */
const ENV: GuardEnv = { rineDirs: ['/srv/real/.rine'], hostConfigDir: '/home/u/.claude', hostGuarded: ['plugins/store'], home: '/home/u', ownerDir: undefined, ownerHints: [], cwd: '/srv/real' }
const EXISTING = ['/', '/home', '/home/u', '/home/u/.config', '/home/u/.claude', '/home/u/.claude/plugins', '/home/u/.claude/plugins/store', '/tmp', '/srv', '/srv/real', '/srv/real/.rine',
  '/srv/real/.rine/state', '/srv/real/.rine/state/cc']
const real: RealPath = async (path) => (EXISTING.includes(path) ? path : undefined)
const bash = (command: string) => checkToolCall(real, ENV, { tool: 'Bash', command })
const managed = { deny: DENY_MANAGED }

test('test_checkToolCall_removalInItsOwnSimpleCommand_doesNotTaintItsNeighbours', async () => {
  for (const command of ['mv notes.txt ~', 'mv notes.txt ~/', 'rm -f a.log; cd ~', 'git rm --cached x; ls ~', 'cp a.txt ~ && rm a.txt', 'rm -f out.log && ls .',
    'rm -rf dist/ build/ && mkdir dist', 'find . -type f -print', 'mv a.txt ~/docs/', 'rm -rf /tmp/x']) {
    expect(await bash(command), command).toBeNull()
  }
})

test('test_checkToolCall_findRemovalBoundedByAName_isJudgedByWhatTheNameCanMatch', async () => {
  for (const command of ['find . -name "*.pyc" -delete', 'find . -type d -name __pycache__ -delete', 'find /tmp -name x -delete', 'find . -name "*.log" -exec rm {} \\;']) {
    expect(await bash(command), command).toBeNull()
  }
  for (const command of ['find . -delete', "find . -name 'prefs.json' -delete", "find . -name '*.json' -delete", "find . -not -name '*.ts' -delete",
    'find ~ -name prefs.json -delete', 'find ~/.claude -delete -name zzz', "find ~ -path '*/state/*' -delete"]) {
    expect(await bash(command), command).toEqual(managed)
  }
})

test('test_checkToolCall_removingAnAncestorOfManagedState_isDeniedInAnyPartOfTheLine', async () => {
  for (const command of ['rm -rf ~/.claude', 'rm -rf ~/.config', 'mv ~/.claude /tmp/x', 'rm -rf .rine/state', 'rm -rf .',
    'true && rm -rf ~/.claude/plugins', 'rm -rf ~/.claude/plugins; echo done', 'sudo rm -rf ~/.claude/plugins', 'mv ~/.claude/plugins /tmp/gone && echo ok']) {
    expect(await bash(command), command).toEqual(managed)
  }
})
