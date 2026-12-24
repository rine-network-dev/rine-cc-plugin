import { test, expect } from 'claude-code/testing'
import { checkToolCall, DENY_ORG_VIEW, type GuardEnv } from '../hooks/lib/guard'
import type { RealPath } from '../hooks/lib/guard-paths'

const ENV: GuardEnv = { rineDirs: ['/home/u/proj/.rine'], hostConfigDir: '/home/u/.claude', hostGuarded: ['plugins/store'], home: '/home/u', ownerDir: undefined, ownerHints: [], cwd: '/home/u/proj' }
const real: RealPath = async (path) => path
const verdictOf = (command: string) => checkToolCall(real, ENV, { tool: 'Bash', command })

/** Command lines that run `rine tui` with the CLI word leading a command: the plain spelling and the `env`, `sudo`, `npx` and `node` wrappers, which is all the check reads. */
const RUNS_THE_ORG_VIEW = [
  'rine tui',
  'rine tui --feed',
  'rine tui --feed --once --before abc',
  'rine --profile work tui --feed',
  'rine --as bob@x.rine.network tui',
  'rine --json tui',
  '/usr/local/bin/rine tui',
  './rine tui',
  '../bin/rine tui --feed',
  'cd /tmp && rine tui --feed | head -n 5',
  'false || rine tui',
  'echo start; rine tui --feed',
  'echo a\nrine tui',
  'echo a | rine tui --feed',
  '(rine tui --feed)',
  'rine "tui" --feed',
  "rine 'tui'",
  'rine \\\n  tui --feed',
  'rine tui>out',
  'rine tui --feed 2>&1 >/dev/null',
  'cat <<EOF\nhello\nEOF\nrine tui',
  'rine.cmd tui',
  'env rine tui --feed',
  'A=1 sudo -u bob rine tui',
  'npx -y @rine-network/cli tui',
  'C:/tools/rine.exe tui --feed'
]

/** Command lines that mention the words, run another rine command or run it through a shell wrapper the check does not read. */
const DOES_NOT_RUN_THE_ORG_VIEW = [
  'rine inbox --json',
  'rine --profile work stream',
  'rine send --to bob@x.rine.network tui',
  'rine tuition',
  'rine --profile tui inbox',
  'npx @rine-network/cli whoami',
  'sudo rine inbox',
  'node dist/main.js org status',
  'git status',
  'git commit -m "docs: rine tui"',
  'echo rine tui',
  'echo "ran rine tui; done"',
  "grep 'rine tui' file",
  'grep -r "rine tui" docs | head',
  'man rine tui',
  'which rine tui',
  'rine --help tui',
  'rine --version tui',
  'ls tui',
  'cat rine/tui.ts',
  '# rine tui\nls',
  'echo "$(date) rine tui"',
  "sh -c 'echo rine tui'"
]

test('test_checkToolCall_bashSpellingsOfTheOrgView_areDenied', async () => {
  for (const command of RUNS_THE_ORG_VIEW) expect(await verdictOf(command), command).toEqual({ deny: DENY_ORG_VIEW })
})

test('test_checkToolCall_bashLinesThatOnlyMentionTheOrgView_pass', async () => {
  for (const command of DOES_NOT_RUN_THE_ORG_VIEW) expect(await verdictOf(command), command).toBeNull()
})
