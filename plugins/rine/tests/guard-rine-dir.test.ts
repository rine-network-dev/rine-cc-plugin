import { test, expect } from 'claude-code/testing'
import { checkToolCall, DENY_AGENT_SECRET, DENY_MANAGED, DENY_RINE_DIR, type GuardEnv } from '../hooks/lib/guard'
import type { RealPath } from '../hooks/lib/guard-paths'

const ENV: GuardEnv = { rineDirs: ['/home/u/proj/.rine'], hostConfigDir: '/home/u/.claude', hostGuarded: ['plugins/store'], home: '/home/u', ownerDir: undefined, ownerHints: [], cwd: '/home/u/proj' }
const RINE_DIR = { deny: DENY_RINE_DIR }
const real: RealPath = async (path) => path

const write = (file_path: string, tool = 'Write') => checkToolCall(real, ENV, { tool, file_path })
const shell = (command: string, tool = 'Bash') => checkToolCall(real, ENV, { tool, command })

test('test_checkToolCall_writeAtTheRineDirRoot_isDenied_forEveryFileTool', async () => {
  for (const tool of ['Write', 'Edit', 'MultiEdit']) {
    expect(await write('/home/u/proj/.rine/credentials.json', tool), tool).toEqual(RINE_DIR)
  }
  expect(await checkToolCall(real, ENV, { tool: 'NotebookEdit', notebook_path: '/home/u/proj/.rine/probe.ipynb' })).toEqual(RINE_DIR)
  expect(await write('/home/u/proj/.rine/some/new/dir/note.txt')).toEqual(RINE_DIR)
})

test('test_checkToolCall_writeIntoTheGlobalRineDir_isDenied', async () => {
  expect(await write('/home/u/.config/rine/config.json')).toEqual(RINE_DIR)
  expect(await write('~/.config/rine/credentials.json')).toEqual(RINE_DIR)
})

test('test_checkToolCall_theMoreSpecificRefusalsKeepTheirOwnText', async () => {
  expect(await write('/home/u/proj/.rine/state/cc/prefs.json')).toEqual({ deny: DENY_MANAGED })
  expect(await write('/home/u/proj/.rine/keys/a.key')).toEqual({ deny: DENY_AGENT_SECRET })
  expect(await write('/home/u/proj/.rine/profiles.json')).toEqual({ deny: DENY_AGENT_SECRET })
})

test('test_checkToolCall_writeBesideTheRineDir_isAllowed', async () => {
  expect(await write('/home/u/proj/.rine-notes/a.txt')).toBeNull()
  expect(await write('/home/u/proj/.rinex')).toBeNull()
  expect(await write('/home/u/proj/src/rine.ts')).toBeNull()
})

test('test_checkToolCall_writeThroughALinkIntoTheRineDir_isDenied', async () => {
  const linked: RealPath = async (path) => (path === '/home/u/work/via' ? '/home/u/proj/.rine' : path === '/home/u/work/via/credentials.json' ? undefined : path)
  expect(await checkToolCall(linked, ENV, { tool: 'Write', file_path: '/home/u/work/via/credentials.json' })).toEqual(RINE_DIR)
})

test('test_checkToolCall_readOfRineDirFiles_staysOpen', async () => {
  expect(await checkToolCall(real, ENV, { tool: 'Read', file_path: '/home/u/proj/.rine/credentials.json' })).toBeNull()
  expect(await shell('cat /home/u/proj/.rine/credentials.json')).toBeNull()
  expect(await shell('ls -la .rine')).toBeNull()
})

test('test_checkToolCall_applyPatchIntoTheRineDirRoot_isDenied', async () => {
  const patch = (paths: string[]) => checkToolCall(real, ENV, { tool: 'apply_patch', paths })
  expect(await patch(['/home/u/proj/.rine/probe-note.txt'])).toEqual(RINE_DIR)
  expect(await patch(['notes.txt', '../proj/.rine/credentials.json'])).toEqual(RINE_DIR)
  expect(await patch(['notes.txt'])).toBeNull()
})

test('test_checkToolCall_shellRedirectIntoTheRineDir_isDenied', async () => {
  for (const command of [
    'echo x > .rine/probe-note.txt',
    'echo x >> /home/u/proj/.rine/credentials.json',
    'echo x>/home/u/proj/.rine/credentials.json',
    'echo x &> ~/.config/rine/config.json',
    'cat a 2> /home/u/proj/.rine/err.log',
    'echo x >| .rine/probe-note.txt',
    'echo "x" > ".rine/probe-note.txt"'
  ]) {
    expect(await shell(command), command).toEqual(RINE_DIR)
  }
  for (const tool of ['Monitor', 'PowerShell']) expect(await shell('echo x > .rine/a.txt', tool), tool).toEqual(RINE_DIR)
})

test('test_checkToolCall_shellTeeIntoTheRineDir_isDenied', async () => {
  expect(await shell('echo x | tee /home/u/proj/.rine/credentials.json')).toEqual(RINE_DIR)
  expect(await shell('echo x | tee -a .rine/probe-note.txt other.txt')).toEqual(RINE_DIR)
  expect(await shell('echo x | /usr/bin/tee ~/.config/rine/config.json')).toEqual(RINE_DIR)
})

test('test_checkToolCall_shellRemoverInTheRineDir_isDenied', async () => {
  expect(await shell('rm /home/u/proj/.rine/credentials.json')).toEqual(RINE_DIR)
  expect(await shell('mv .rine/credentials.json /tmp/x')).toEqual(RINE_DIR)
})

test('test_checkToolCall_shellWritesElsewhere_andRineCommands_areAllowed', async () => {
  for (const command of [
    'echo x > notes.txt',
    'echo x >> /tmp/out.log',
    'echo x | tee out.txt',
    'rine whoami 2>&1',
    'rine send --to a@b.rine.network --text hi > sent.json',
    'rine agent create --name probe 2> /dev/null',
    'rine whoami >&2',
    'rm notes.txt',
    'cat .rine/credentials.json > copy.json'
  ]) {
    expect(await shell(command), command).toBeNull()
  }
})

test('test_checkToolCall_stateRedirect_keepsTheManagedText', async () => {
  expect(await shell('echo {} > .rine/state/cc/lists.json')).toEqual({ deny: DENY_MANAGED })
})

test('test_checkToolCall_shellProgramWritingIntoTheRineDir_isDenied', async () => {
  for (const command of [
    'cp notes.txt .rine/credentials.json',
    'cp -r ./backup/. ~/.config/rine',
    'cp -t .rine notes.txt',
    'cp --target-directory=/home/u/proj/.rine notes.txt',
    'mv /tmp/forged.json /home/u/proj/.rine/credentials.json',
    'sudo install -m 600 forged.json .rine/credentials.json',
    'ln -sf /tmp/forged.json .rine/credentials.json',
    'rsync -a /tmp/forged/ ~/.config/rine/',
    'touch .rine/probe-note.txt',
    "sed -i 's/a/b/' .rine/config.json",
    'sed --in-place=.bak s/a/b/ ~/.config/rine/config.json',
    'dd if=/tmp/forged.json of=.rine/credentials.json',
    'tar -xzf forged.tgz -C ~/.config/rine',
    'tar xf forged.tar --directory=.rine',
    'unzip forged.zip -d .rine'
  ]) {
    expect(await shell(command), command).toEqual(RINE_DIR)
  }
})

test('test_checkToolCall_shellWriteAfterACdIntoTheRineDir_isDenied', async () => {
  expect(await shell('cd ~/.config/rine && echo x > credentials.json')).toEqual(RINE_DIR)
  expect(await shell('cd .rine; touch probe-note.txt')).toEqual(RINE_DIR)
  expect(await shell('pushd /home/u/proj/.rine && cp /tmp/forged.json credentials.json')).toEqual(RINE_DIR)
})

test('test_checkToolCall_shellWriteThroughAConfigVariable_isDenied', async () => {
  expect(await shell('echo x > $RINE_CONFIG_DIR/credentials.json')).toEqual(RINE_DIR)
  expect(await shell('cp forged.json "${RINE_CONFIG_DIR}/credentials.json"')).toEqual(RINE_DIR)
  expect(await shell('echo x > $XDG_CONFIG_HOME/rine/config.json')).toEqual(RINE_DIR)
  expect(await shell('cd $RINE_CONFIG_DIR && rm credentials.json')).toEqual(RINE_DIR)
})

test('test_checkToolCall_shellProgramReadingFromTheRineDir_isAllowed', async () => {
  for (const command of [
    'cp .rine/config.json copy.json',
    'cp a.txt ~',
    'tar -czf backup.tgz -C ~/.config/rine .',
    "sed 's/a/b/' .rine/config.json",
    'dd if=.rine/config.json of=/tmp/copy.json',
    'cd .rine && ls',
    'cd /tmp && echo x > notes.txt',
    'touch notes.txt'
  ]) {
    expect(await shell(command), command).toBeNull()
  }
})
