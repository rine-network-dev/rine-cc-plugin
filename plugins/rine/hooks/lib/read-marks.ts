import type { RineEntry } from '../../types/index'
import { isRecord, nonEmpty } from './narrow'
import { isAnyCaseId } from './refs'
import { cliReading, codeView, readingOf } from './shell-commands'
import { ASSIGNMENT, isRineWord } from './shell-words'

/** A finished main-session tool call: its tool, its input, and `text`, the result as the model read it (the engine's `ToolCallResult.text`). */
export type ReadCall = { tool: string; input: Record<string, unknown>; text?: string }

/** Programs that run the CLI's entry file or package for the person; the flags between them and it (`npx -y`) are skipped. */
const LAUNCHERS = new Set(['npx', 'node'])
/** `&&` and a descriptor copy (`2>&1`, `>&2`, `&>`) join no failed command to a later success; every other break (`;`, `|`, `||`, `&`, a newline) can. */
const SAFE_JOINS = /&&|\d*>&\d*|&>>?/g
const UNSAFE_BREAK = /[;|&\n]/

/** The words after the CLI word, when the command starts with the CLI (past `NAME=value` words and a launcher), else null. */
function cliWordsOf(words: readonly string[]): string[] | null {
  let at = words.findIndex((word) => !ASSIGNMENT.test(word))
  if (at < 0) return null
  if (LAUNCHERS.has(words[at] ?? '')) {
    at += 1
    while (words[at]?.startsWith('-') === true) at += 1
  }
  return isRineWord(words[at] ?? '') ? words.slice(at + 1) : null
}

/** The message `rine read <id>` (or `rine message read <id>`) opens and marks delivered: null for `--peek`, help, or an argument that is not a message id. */
function readIdOf(after: readonly string[]): string | null {
  const { words, isHelp } = cliReading(after)
  if (isHelp || after.includes('--peek')) return null
  const [first, second, third] = words
  const id = first === 'read' ? second : first === 'message' && second === 'read' ? third : undefined
  return id !== undefined && isAnyCaseId(id) ? id : null
}

/**
 * The messages a shell line reads with `rine read`. A line is read only when its outcome says each command ran: `&&` joins and descriptor copies
 * are allowed, any other break is not, since `rine read <id> || true` succeeds when the read failed. A line that may run quoted text as code is skipped.
 */
function shellReadIds(command: string): string[] {
  const { commands, isRunningText } = readingOf(command)
  if (isRunningText || UNSAFE_BREAK.test(command.replace(SAFE_JOINS, ''))) return []
  return commands.flatMap(({ words, isRedirect }) => {
    const after = isRedirect ? null : cliWordsOf(codeView(words))
    const id = after === null ? null : readIdOf(after)
    return id === null ? [] : [id]
  })
}

/** What `rine read` prints for a message it did not open: the sealed table's column, the unavailable sentinel, and the `--json` refusal field. It exits 0 either way. */
const NOT_OPENED = /Encrypted Payload|\[unavailable\]|"decrypt_error"/

/**
 * Of the ids a shell line reads, those whose result the model saw: the output names the id and shows no refusal. A read sent to a file, a read left
 * running in the background, one that stayed sealed, and one whose output the host did not give (`text` undefined) are not shown. The ledger spells ids lower case.
 */
function shownIds(ids: readonly string[], text: string | undefined): string[] {
  if (text === undefined || NOT_OPENED.test(text)) return []
  const output = text.toLowerCase()
  return ids.map((id) => id.toLowerCase()).filter((id) => output.includes(id))
}

function parsedRecord(text: string | undefined): Record<string, unknown> | null {
  if (text === undefined) return null
  try {
    const value: unknown = JSON.parse(text)
    return isRecord(value) ? value : null
  } catch {
    return null
  }
}

function rowsOf(result: Record<string, unknown>, key: 'items' | 'messages'): Record<string, unknown>[] {
  const rows = result[key]
  return Array.isArray(rows) ? rows.filter(isRecord) : []
}

/** `rine_inbox` shows a row's content when the row carries `decrypted`: a row that stayed sealed, or one the tool hid or stripped (an invite), has none. */
function inboxReadIds(result: Record<string, unknown>, entries: readonly RineEntry[]): string[] {
  const unread = new Set(entries.filter((entry) => entry.state === 'unread').map((entry) => entry.id))
  const shown = rowsOf(result, 'items').filter((row) => 'decrypted' in row)
  return shown.flatMap((row) => (typeof row.id === 'string' && unread.has(row.id) ? [row.id] : []))
}

/**
 * `rine_thread` turns carry no message id, so a received turn is matched to its ledger entry by sender and creation time. Only a `verified` turn
 * counts as shown: a turn that could not be opened, or failed its signature, renders as unavailable text, whatever its words.
 */
function threadReadIds(result: Record<string, unknown>, entries: readonly RineEntry[]): string[] {
  const shown = rowsOf(result, 'messages').filter((row) => row.direction === 'received' && row.verification_status === 'verified')
  return entries.flatMap((entry) =>
    entry.state === 'unread' && shown.some((row) => row.from_agent_id === entry.fromAgentId && row.created_at === entry.createdAt) ? [entry.id] : []
  )
}

/**
 * The ledger ids a successful call shows the person's agent the content of: `rine_read` with `message_id` (or its alias `id`), a shell
 * `rine read <id>` without `--peek` whose output shows the message, and the opened rows of a `rine_inbox` or `rine_thread` result. `pattern` is the host's rine tool pattern (`Host.toolPattern`).
 */
export function readTargets(call: ReadCall, pattern: RegExp, entries: readonly RineEntry[]): string[] {
  if (call.tool === 'Bash') return typeof call.input.command === 'string' ? shownIds(shellReadIds(call.input.command), call.text) : []
  const name = pattern.exec(call.tool)?.[1]
  if (name === 'rine_read') return [nonEmpty(call.input.message_id) ?? nonEmpty(call.input.id)].filter((id): id is string => id !== null)
  const result = name === 'rine_inbox' || name === 'rine_thread' ? parsedRecord(call.text) : null
  if (result === null) return []
  return name === 'rine_inbox' ? inboxReadIds(result, entries) : threadReadIds(result, entries)
}
