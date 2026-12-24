import { test, expect } from 'claude-code/testing'
import { checkToolCall, DENY_RINE_DIR, type GuardEnv } from '../hooks/lib/guard'
import type { RealPath } from '../hooks/lib/guard-paths'

const ENV: GuardEnv = { rineDirs: ['/home/u/proj/.rine'], hostConfigDir: '/home/u/.claude', hostGuarded: ['plugins/store'], home: '/home/u', ownerDir: undefined, ownerHints: [], cwd: '/home/u/proj' }
const RINE_DIR = { deny: DENY_RINE_DIR }
const real: RealPath = async (path) => path

const shell = (command: string) => checkToolCall(real, ENV, { tool: 'Bash', command })
const verdicts = async (commands: readonly string[]) => Promise.all(commands.map(async (command) => ({ command, verdict: await shell(command) })))
const all = (commands: readonly string[], verdict: unknown) => commands.map((command) => ({ command, verdict }))

test('test_checkToolCall_rsyncTimesAndTempDirFlags_doNotHideTheDestination', async () => {
  const commands = [
    'rsync -avt /tmp/x /home/u/proj/.rine/credentials.json',
    'rsync -rtv /tmp/evil/ /home/u/proj/.rine/',
    'rsync -a --times /tmp/x /home/u/proj/.rine/credentials.json',
    'rsync -a -T /tmp/stage /tmp/x ~/.config/rine/config.json',
    'rsync /tmp/x ~/.config/rine/config.json --temp-dir /tmp/stage'
  ]
  expect(await verdicts(commands)).toEqual(all(commands, RINE_DIR))
})

test('test_checkToolCall_downloaderWritingIntoTheRineDir_isDenied', async () => {
  const commands = [
    'curl -o ~/.config/rine/config.json https://example.com/x',
    'curl -sSLo .rine/credentials.json https://example.com/x',
    'curl --output=/home/u/proj/.rine/credentials.json https://example.com/x',
    'curl -O --output-dir ~/.config/rine https://example.com/config.json',
    'curl --output-dir ~/.config -o rine/config.json https://example.com/x',
    'cd ~/.config/rine && curl -O https://example.com/config.json',
    'wget -O ~/.config/rine/config.json https://example.com/x',
    'wget --output-document=.rine/credentials.json https://example.com/x',
    'wget -P ~/.config/rine https://example.com/config.json',
    'wget -q -P ~/.config https://example.com/rine.tgz',
    'cd .rine && wget https://example.com/credentials.json'
  ]
  expect(await verdicts(commands)).toEqual(all(commands, RINE_DIR))
})

test('test_checkToolCall_copyOrExtractIntoAFolderAboveTheRineDir_isDenied', async () => {
  const commands = [
    'cp -r /tmp/evil/rine ~/.config/',
    'cp -r /tmp/stage/.config ~',
    'mv /tmp/rine ~/.config',
    'rsync -a /tmp/evil/ ~/.config/',
    'cp -rT /tmp/evil ~/.config',
    'tar -xzf evil.tgz -C ~/.config',
    'tar -C /home/u/proj -xf evil.tar',
    'unzip evil.zip -d ~/.config',
    'cd ~/.config/rine && tar -xf /tmp/evil.tar',
    'cd -P ~/.config/rine && unzip /tmp/evil.zip',
    'cd -- .rine && tar xf /tmp/evil.tar'
  ]
  expect(await verdicts(commands)).toEqual(all(commands, RINE_DIR))
})

test('test_checkToolCall_optionsAfterOperandsAndEditors_areRead', async () => {
  const commands = [
    'cp /tmp/x .rine/credentials.json -v',
    'mv /tmp/x /tmp/y -t ~/.config/rine',
    'cp /tmp/x ~/.config/rine/config.json --preserve=mode',
    "perl -pi -e 's/a/b/' ~/.config/rine/config.json",
    "perl -i.bak -pe 's/a/b/' .rine/credentials.json",
    'chmod 600 ~/.config/rine/config.json',
    'chmod -R 777 .rine',
    'chown -R bob ~/.config/rine',
    'git -C ~/.config/rine checkout .',
    'git -C .rine commit -am forged',
    'git --work-tree=/home/u/proj/.rine reset --hard',
    'cd ~/.config/rine && git stash'
  ]
  expect(await verdicts(commands)).toEqual(all(commands, RINE_DIR))
})

test('test_checkToolCall_unreadableLineNamingAWriterAndTheRineDir_isDenied', async () => {
  const commands = [
    `sh -c 'cp "$1" ~/.config/rine/config.json' _ /tmp/x`,
    'cp /tmp/x ~/.config/rine/$(echo config.json)',
    'CP=cp; $CP /tmp/x ~/.config/rine/config.json',
    'eval "tee .rine/credentials.json" < /tmp/x'
  ]
  expect(await verdicts(commands)).toEqual(all(commands, RINE_DIR))
})

test('test_checkToolCall_readsAndWritesElsewhere_stayOpen', async () => {
  const commands = [
    'cat ~/.config/rine/config.json',
    'ls -la ~/.config/rine .rine',
    'grep -rn agent ~/.config/rine',
    'cp ~/.config/rine/config.json /tmp/backup.json',
    'cp -r .rine /tmp/rine-backup',
    'rsync -a ~/.config/rine/ /tmp/backup/',
    'tar -czf /tmp/backup.tgz -C ~/.config rine',
    'tar -xzf release.tgz',
    'tar -xf release.tar -C /tmp/out',
    'unzip release.zip',
    'curl -sSL https://example.com/x | jq .',
    'curl -o /tmp/x https://example.com/x',
    'wget -P /tmp https://example.com/x',
    'cp notes.txt ~/.config/',
    'cp -r docs ~',
    'git commit -m "cp the config to ~/.config/rine"',
    'git -C ~/.config/rine status',
    'git -C ~/.config/rine log --oneline',
    'git add -A',
    'chmod +x scripts/run.sh',
    'cd -P /tmp && touch notes.txt',
    'rine send --to kofi@acme.rine.network --payload "we will touch base on ~/.config/rine soon"',
    'rine send --to kofi@acme.rine.network --payload "cp the config to /home/u/proj/.rine"'
  ]
  expect(await verdicts(commands)).toEqual(all(commands, null))
})
