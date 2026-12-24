import { segmentsOf } from './guard-glob'
import { MOVE_OPTIONS, TARGET_OPTIONS } from './guard-remove'
import { hasOption, NO_VALUES, parseOptions, valuesOf, type Grammar } from './shell-options'

/** A write into a folder: what lands there is named by `names` (the sources' own names), or by nothing the line spells (undefined). */
export type Into = { folder: string; names: string[] | undefined }
/** What a command writes, as typed: the words that name a file or folder it writes, and the folders it writes into. */
export type Writes = { files: string[]; into: Into[] }

export const NONE: Writes = { files: [], into: [] }
/** A write into the folder the command runs in (an extract or download with no target named): `.` read from every folder the line may be in. */
export const HERE: Writes = { files: ['.'], into: [] }

/** Writes of names the line does not spell into the folders a program was given, or `HERE` when it was given none. */
export const intoOrHere = (folders: readonly string[]): Writes =>
  folders.length === 0 ? HERE : { files: [], into: folders.map((folder) => ({ folder, names: undefined })) }

/** A source name that names nothing the shell would copy by that name: empty, `.`, `..`, `~`, or one a variable fills in. */
const UNREAD_NAME = /^(?:|\.|\.\.|~)$|\$/

const readNames = (names: string[]): string[] | undefined => (names.length === 0 || names.some((name) => UNREAD_NAME.test(name)) ? undefined : names)

/** The names sources land under in a folder; undefined when one cannot be read, or (`rsync`) a trailing `/` copies a folder's contents, not the folder. */
const namesOf = (sources: readonly string[], isContentsAtSlash: boolean): string[] | undefined =>
  readNames(sources.map((source) => (isContentsAtSlash && source.endsWith('/') ? '' : segmentsOf(source).at(-1) ?? '')))

/** The first names of relative paths written inside a folder (`curl --output-dir D -o sub/file` makes `sub` in D); undefined when one cannot be read. */
export const leadingNamesOf = (paths: readonly string[]): string[] | undefined => readNames(paths.map((path) => segmentsOf(path)[0] ?? ''))

const operandWords = (after: readonly string[], grammar: Grammar): { parsed: ReturnType<typeof parseOptions>; operands: string[] } => {
  const parsed = parseOptions(after, grammar)
  return { parsed, operands: parsed.operands.map((at) => after[at] as string) }
}

/** `install`'s options with a value; `-d` makes every operand a folder it creates. */
const INSTALL: Grammar = { ...MOVE_OPTIONS, short: 'Stmog', long: new Set([...MOVE_OPTIONS.long, '--mode', '--owner', '--group', '--strip-program']) }

/** `cp`, `mv`, `ln`, `install`: the folder `-t` names, else the last of two or more operands; `-T` copies a source's contents, so its names are unread. */
function copyWrites(after: readonly string[], grammar: Grammar): Writes {
  const { parsed, operands } = operandWords(after, grammar)
  if (grammar === INSTALL && hasOption(parsed, '-d', '--directory')) return { files: operands, into: [] }
  const named = valuesOf(parsed, ...TARGET_OPTIONS)
  const [folders, sources] = named.length > 0 ? [named, operands] : operands.length < 2 ? [[], []] : [operands.slice(-1), operands.slice(0, -1)]
  const names = hasOption(parsed, '-T', '--no-target-directory') ? undefined : namesOf(sources, false)
  return { files: folders, into: folders.map((folder) => ({ folder, names })) }
}

/** `rsync`'s options with a value (`-t` is `--times`, not a target). */
const RSYNC: Grammar = {
  short: 'efBTM@',
  long: new Set([
    '--rsh', '--rsync-path', '--filter', '--exclude', '--exclude-from', '--include', '--include-from', '--files-from', '--temp-dir', '--compare-dest',
    '--copy-dest', '--link-dest', '--partial-dir', '--backup-dir', '--suffix', '--chmod', '--chown', '--usermap', '--groupmap', '--block-size',
    '--max-size', '--min-size', '--max-delete', '--bwlimit', '--timeout', '--contimeout', '--port', '--sockopts', '--out-format', '--log-file',
    '--log-file-format', '--password-file', '--modify-window', '--compress-level', '--compress-choice', '--checksum-choice', '--skip-compress',
    '--info', '--debug', '--stop-after', '--stop-at', '--iconv', '--remote-option', '--address', '--write-batch', '--only-write-batch',
    '--read-batch', '--protocol', '--checksum-seed', '--outbuf', '--max-alloc'
  ])
}

/** `rsync`: every operand but the first (an option it does not know may hold a value), into the last, and the files its log and batch options name. */
function rsyncWrites(after: readonly string[]): Writes {
  const { parsed, operands } = operandWords(after, RSYNC)
  const logs = valuesOf(parsed, '--log-file', '--write-batch', '--only-write-batch')
  const folder = operands.at(-1)
  if (operands.length < 2 || folder === undefined) return { files: logs, into: [] }
  return { files: [...logs, ...operands.slice(1)], into: [{ folder, names: namesOf(operands.slice(0, -1), true) }] }
}

/** Programs that write every operand, by their options with a value. A mode or owner operand is read as a path too, which names nothing. */
const EVERY: Readonly<Record<string, Grammar>> = {
  touch: { short: 'drt', long: new Set(['--date', '--reference']) },
  tee: NO_VALUES,
  chmod: { short: '', long: new Set(['--reference']) },
  chown: { short: '', long: new Set(['--reference', '--from']) },
  chgrp: { short: '', long: new Set(['--reference']) }
}

/** Editors that write their operands in place when given `-i`: `sed -i`, `perl -pi`. The script operand is read as a path too. */
const IN_PLACE: Readonly<Record<string, Grammar>> = {
  sed: { short: 'efl', long: new Set(['--expression', '--file', '--line-length']) },
  perl: { short: 'eEIM', long: new Set() }
}

/** `tar` writes only when it extracts: `-x`, `x` in its first cluster, `--extract` or `--get`. */
const extracts = (after: readonly string[]): boolean =>
  after.some((word, i) => word === '--extract' || word === '--get' || ((i === 0 || /^-[^-]/.test(word)) && /^-?[A-Za-z]*x/.test(word)))

const TAR: Grammar = {
  short: 'bCfFgHKLNTVX',
  long: new Set(['--directory', '--file', '--exclude', '--exclude-from', '--files-from', '--use-compress-program', '--listed-incremental', '--newer', '--owner', '--group', '--mode', '--format', '--label', '--to-command', '--suffix'])
}
const UNZIP: Grammar = { short: 'dP', long: new Set() }

/** The writers named by program, after their name: what each writes. */
export const WRITERS: Readonly<Record<string, (after: readonly string[]) => Writes>> = {
  cp: (after) => copyWrites(after, MOVE_OPTIONS),
  mv: (after) => copyWrites(after, MOVE_OPTIONS),
  ln: (after) => copyWrites(after, MOVE_OPTIONS),
  install: (after) => copyWrites(after, INSTALL),
  rsync: rsyncWrites,
  ...Object.fromEntries(Object.entries(EVERY).map(([name, grammar]) => [name, (after: readonly string[]): Writes => ({ files: operandWords(after, grammar).operands, into: [] })])),
  ...Object.fromEntries(
    Object.entries(IN_PLACE).map(([name, grammar]) => [
      name,
      (after: readonly string[]): Writes => {
        const { parsed, operands } = operandWords(after, grammar)
        return hasOption(parsed, '-i', '--in-place') ? { files: operands, into: [] } : NONE
      }
    ])
  ),
  dd: (after) => ({ files: after.flatMap((word) => (word.startsWith('of=') ? [word.slice(3)] : [])), into: [] }),
  tar: (after) => (extracts(after) ? intoOrHere(valuesOf(parseOptions(after, TAR), '-C', '--directory')) : NONE),
  unzip: (after) => intoOrHere(valuesOf(parseOptions(after, UNZIP), '-d'))
}
