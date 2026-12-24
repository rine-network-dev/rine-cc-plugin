import { FETCHERS } from './guard-fetch'
import { WRITERS, type Writes } from './guard-writers'
import { codeView, readingOf } from './shell-commands'
import { isVariable } from './shell-hidden'
import { ASSIGNMENT } from './shell-words'

const PROGRAMS = new Map(Object.entries({ ...WRITERS, ...FETCHERS }))

/** What the writer a word names writes, its folder dropped (`/bin/cp` is `cp`); undefined for a word that names none. */
const writerOf = (word: string): ((after: readonly string[]) => Writes) | undefined => PROGRAMS.get(word.slice(word.lastIndexOf('/') + 1))

const merge = (all: readonly Writes[]): Writes => ({ files: all.flatMap((writes) => writes.files), into: all.flatMap((writes) => writes.into) })

/** What one command writes: for each word that names a writer (so `sudo cp …` and `find … -exec cp …` read through), what it writes of the words after it. */
function commandWrites(words: readonly string[]): Writes {
  return merge(codeView(words).flatMap((word, at) => writerOf(word)?.(words.slice(at + 1)) ?? []))
}

/** Whether a line names a writer anywhere it could run one: a word, or the value of a `NAME=` a later `$NAME` runs. */
const namesWriter = (code: readonly string[][]): boolean => code.some((words) => words.some((word) => writerOf(word.replace(ASSIGNMENT, '')) !== undefined))

/**
 * What a command line writes, read as typed: the target of each redirect, the operands of `touch`, `tee`, `chmod` and `chown`, the destination of
 * `cp`, `mv`, `install`, `ln` and `rsync` (and the folder it copies into, by the names it copies), the files of `sed -i` and `perl -i`, `dd of=`,
 * the folder `tar -x`, `unzip`, `curl -O` or `wget` writes into (the line's own folder when none is named), the files `curl` and `wget` options
 * name, and the tree a `git` subcommand that may write works in. A line whose words cannot be read reliably (it runs text as code, or a variable
 * leads a command) and names a writer writes every word it spells: a wider reading, never a narrower one. An interpreter's own writes are not read.
 */
export function writtenWords(command: string): Writes {
  const { commands, isRunningText } = readingOf(command)
  const code = commands.map(({ words }) => codeView(words))
  const redirected = commands.flatMap(({ words, isRedirect }) => (isRedirect ? words.slice(0, 1) : []))
  const written = merge([{ files: redirected, into: [] }, ...commands.map(({ words }) => commandWrites(words))])
  const isUnread = isRunningText || code.some((words) => isVariable(words[0]))
  return isUnread && namesWriter(code) ? { files: [...written.files, ...commands.flatMap(({ words }) => words)], into: written.into } : written
}
