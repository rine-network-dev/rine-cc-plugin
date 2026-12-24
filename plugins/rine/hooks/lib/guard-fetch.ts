import { HERE, intoOrHere, leadingNamesOf, NONE, type Writes } from './guard-writers'
import { hasOption, parseOptions, valuesOf, type Grammar } from './shell-options'

const CURL: Grammar = {
  short: 'AbcCdDeEFHKmoPQrtTuUwxXyYz',
  long: new Set(['--output', '--dump-header', '--cookie-jar', '--trace', '--trace-ascii', '--stderr', '--etag-save', '--output-dir', '--libcurl', '--config'])
}
/** The `curl` options that name a file it writes. */
const CURL_FILES = ['-o', '--output', '-D', '--dump-header', '-c', '--cookie-jar', '--trace', '--trace-ascii', '--stderr', '--etag-save', '--libcurl']

/** `curl`: the files its options name, and a remote-named download (`-O`) into `--output-dir`, else into the folder it runs in. */
function curlWrites(after: readonly string[]): Writes {
  const parsed = parseOptions(after, CURL)
  const files = valuesOf(parsed, ...CURL_FILES)
  const isRemoteNamed = hasOption(parsed, '-O', '--remote-name', '--remote-name-all')
  const folders = valuesOf(parsed, '--output-dir')
  if (folders.length === 0) return { files: isRemoteNamed ? [...files, ...HERE.files] : files, into: [] }
  const names = isRemoteNamed ? undefined : leadingNamesOf(valuesOf(parsed, '-o', '--output'))
  return { files, into: folders.map((folder) => ({ folder, names })) }
}

const WGET: Grammar = {
  short: 'OoaPeiBtTwQUlARDXI',
  long: new Set(['--output-document', '--output-file', '--append-output', '--directory-prefix', '--save-cookies', '--execute', '--input-file', '--base', '--tries', '--timeout', '--wait', '--quota', '--user-agent', '--level', '--accept', '--reject', '--domains', '--header', '--user', '--password', '--post-data', '--post-file', '--load-cookies', '--referer'])
}

/** `wget`: the files its options name, a download into `-P`, else (no `-O`) into the folder it runs in. */
function wgetWrites(after: readonly string[]): Writes {
  const parsed = parseOptions(after, WGET)
  const files = valuesOf(parsed, '-O', '--output-document', '-o', '--output-file', '-a', '--append-output', '--save-cookies')
  if (valuesOf(parsed, '-O', '--output-document').length > 0) return { files, into: [] }
  const download = intoOrHere(valuesOf(parsed, '-P', '--directory-prefix'))
  return { files: [...files, ...download.files], into: download.into }
}

/** `git`'s options before its subcommand that take a value; `-C`, `--git-dir` and `--work-tree` name the tree it works in. */
const GIT: Grammar = { short: 'Cc', long: new Set(['--git-dir', '--work-tree', '--namespace', '--config-env']) }
/** Subcommands that only read the tree. */
const GIT_READS = new Set([
  'status', 'log', 'diff', 'show', 'grep', 'blame', 'ls-files', 'ls-tree', 'rev-parse', 'describe', 'help', 'version', 'shortlog', 'cat-file',
  'show-ref', 'for-each-ref', 'name-rev', 'count-objects', 'check-ignore', 'ls-remote', 'whatchanged', 'rev-list', 'var', 'cherry', 'show-branch',
  'verify-commit', 'verify-tag', 'fsck'
])

/** `git`: a subcommand that may write writes the tree its options name, else the folder it runs in. Only the options before the subcommand are its own. */
function gitWrites(after: readonly string[]): Writes {
  const at = parseOptions(after, GIT).operands[0]
  const subcommand = at === undefined ? undefined : after[at]
  if (subcommand === undefined || GIT_READS.has(subcommand)) return NONE
  const trees = valuesOf(parseOptions(after.slice(0, at), GIT), '-C', '--git-dir', '--work-tree')
  return trees.length > 0 ? { files: trees, into: [] } : HERE
}

/** The fetchers and `git`, named by program, after their name: what each writes. */
export const FETCHERS: Readonly<Record<string, (after: readonly string[]) => Writes>> = { curl: curlWrites, wget: wgetWrites, git: gitWrites }
