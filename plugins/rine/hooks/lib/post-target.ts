import { isShellTool } from './guard'
import { nonEmpty } from './narrow'
import { ANY_ENTRY_TOOL_PATTERN, isAnyCaseId } from './refs'
import { cliReading, codeView, commandsOf } from './shell-commands'
import { hidesRine } from './shell-hidden'
import { isRineWord, unquoted } from './shell-words'

/**
 * Where a call posts, as far as its words say. `group` names a group by its sigil (`#logistics@acme`); `maybe` is a reference that is
 * a group only if the groups the agent is in say so (a group id, or on the MCP tool a plain group name); `unreadable` is a send whose target cannot be read.
 */
export type PostTarget = { kind: 'group' | 'maybe'; ref: string } | { kind: 'unreadable' }

const UNREADABLE: PostTarget[] = [{ kind: 'unreadable' }]

/** `rine_send` takes a group by handle, by plain name or by id (in either case); the CLI's `--to` takes a bare name as an agent. */
function classify(ref: string, isNameAGroup: boolean): PostTarget[] {
  if (ref.startsWith('#')) return [{ kind: 'group', ref }]
  return (isNameAGroup && !ref.includes('@')) || isAnyCaseId(ref) ? [{ kind: 'maybe', ref }] : []
}

/** `rine send` and its `rine message send` spelling. */
const isSend = (words: readonly string[]): boolean => words[0] === 'send' || (words[0] === 'message' && words[1] === 'send')

/** A recipient the shell fills in when it runs (a variable or substitution, a `find -exec` / `xargs -I` slot), which the plugin cannot read. */
const FILLED_IN = /\$|^\{\}$/
/** A `--to` whose value a backtick substitution supplies; the backtick is a word break, so it is read on the line. */
const TO_SUBSTITUTED = /--to(?:=|[ \t]+)`/

/** Every value of `--to` in the words after `rine`, a `--to` with no word after it (or an empty `--to=`) as null. */
const toValues = (after: readonly string[]): (string | null)[] =>
  after.flatMap((word, i) => (word === '--to' ? [nonEmpty(after[i + 1])] : word.startsWith('--to=') ? [nonEmpty(word.slice(5))] : []))

/**
 * The target of one `rine send`. No `--to` posts nothing (the CLI refuses the send), unless `xargs` may supply it. Commander keeps the last of
 * repeated `--to`s, so more than one is unreadable, as is a `--to` with no value, a value the shell fills in, or any send `xargs` runs.
 */
function sendTarget(words: readonly string[], after: readonly string[], isSubstituted: boolean): PostTarget[] {
  const values = toValues(after)
  if (words.includes('xargs') || isSubstituted) return UNREADABLE
  if (values.length === 0) return []
  const [ref] = values
  return values.length > 1 || ref === null || ref === undefined || FILLED_IN.test(ref) ? UNREADABLE : classify(ref, false)
}

/**
 * The sends one shell line runs: `rine send --to <x>` wherever the CLI word stands in its command, with a command that runs rine in a form that
 * cannot be read (`hidesRine`) counting as a send when it says `send`. Words are read as `commandsOf` reads them, so a quoted message is data;
 * the `--to` value is read as typed.
 */
function shellTargets(command: string): PostTarget[] {
  const text = unquoted(command)
  const commands = commandsOf(command)
  const lines = commands.map(({ words }) => codeView(words))
  const hides = hidesRine(text, lines)
  return commands.flatMap(({ words }, i): PostTarget[] => {
    const code = lines[i] ?? []
    const at = code.findIndex(isRineWord)
    if (at < 0) return hides(code) && code.includes('send') ? UNREADABLE : []
    return isSend(cliReading(code.slice(at + 1)).words) ? sendTarget(code, words.slice(at + 1), TO_SUBSTITUTED.test(text)) : []
  })
}

/** The keys `rine_send` reads the agent it posts as from (rine-mcp's `SEND_ACTOR_KEYS`): `agent`, and the retired `as` and `from`. */
const SENDER_KEYS = ['agent', 'as', 'from'] as const

/** A call that may send: the tool, its shell command, and the recipient and sender arguments of `rine_send`. */
export type SendCall = { tool: string; command?: unknown; to?: unknown } & Partial<Record<(typeof SENDER_KEYS)[number], unknown>>

/** The group posts a tool call may make: none for a call that is not a send, or sends to an agent. A gate asks this first, before it reads anything else. */
export function postTargetsOf(e: SendCall): PostTarget[] {
  if (isShellTool(e.tool)) return typeof e.command === 'string' ? shellTargets(e.command) : []
  if (ANY_ENTRY_TOOL_PATTERN.exec(e.tool)?.[1] !== 'rine_send') return []
  const ref = typeof e.to === 'string' ? e.to.trim() : ''
  return ref === '' ? UNREADABLE : classify(ref, true)
}

/** The agent a `rine_send` call says it posts as: the session's own (it names none), one it names as typed, or one the plugin cannot read. */
export type PostSender = { kind: 'session' } | { kind: 'named'; ref: string } | { kind: 'unreadable' }

/**
 * The sender of a `rine_send` call: no value and an empty string name none; values that differ only in case (as the CLI compares them, rine-core
 * `singleActorValue`) name one; two that differ otherwise, a non-string, or one the shell would fill in cannot be read.
 */
export function senderOf(e: SendCall): PostSender {
  const named = SENDER_KEYS.map((key) => e[key]).filter((value) => value !== undefined && value !== null && (typeof value !== 'string' || value.trim() !== ''))
  if (named.length === 0) return { kind: 'session' }
  const refs = named.map((value) => (typeof value === 'string' ? value.trim() : null))
  const [ref] = refs
  const isOne = typeof ref === 'string' && refs.every((other) => other?.toLowerCase() === ref.toLowerCase())
  return isOne && !FILLED_IN.test(ref) ? { kind: 'named', ref } : { kind: 'unreadable' }
}
