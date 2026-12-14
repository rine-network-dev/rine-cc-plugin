import { test, expect } from 'claude-code/testing'
import { segments, unquoted } from '../hooks/lib/shell-words'
import { PROBE_ROWS } from './guard-probe-rows'

/** The reader this guard had before it decoded `$'…'` (master at 72029c664): every backslash and quote mark dropped. The oracle for what must stay refused. */
const plainReading = (text: string): string => text.replace(/\\\n/g, '').replace(/\\(.)/gs, '$1').replace(/["']/g, '')

/** Quote shapes the audits and the triage named, and the ones around them: a closing backslash, a lone dollar, an escaped quote, a comment, an unclosed span. */
const TRICKY: readonly string[] = [
  String.raw`echo 'a\' 'b$' ; rm -rf "$HOME/.claude"`,
  String.raw`echo 'a\' 'b$' && rine "tui"`,
  String.raw`grep 'a\' 'b$' f && rine "tui" && echo 'done'`,
  `echo 'a$' ; rm -rf "$HOME/.claude" ; echo 'b'`,
  `echo "$'" ; rm -rf "$HOME/.claude" ; echo "'"`,
  `echo 'a$' ; cat ".rine/keys/x/signing.key" ; echo 'b'`,
  `grep '^foo$' f && rine "tui" && echo 'done'`,
  String.raw`echo "a\\" 'b$' ; rm -rf "$HOME/.claude" ; echo 'c'`,
  String.raw`echo "a\"" 'b$' ; rm -rf "$HOME/.claude" ; echo 'c'`,
  String.raw`echo \' 'b$' ; rm -rf "$HOME/.claude" ; echo 'c'`,
  String.raw`echo "$(echo '"')" 'a$' ; rm -rf "$HOME/.claude" ; echo 'b'`,
  "echo x # it's\nrm -rf ~/$'\\x2eclaude'",
  "echo x # it's\nrm -rf \"$HOME/.claude\" ; echo 'b$' 'c'",
  String.raw`echo $'a\'' 'b$' ; rm -rf "$HOME/.claude" ; echo 'c'`,
  String.raw`rm -rf ~/$'\x2eclaude`,
  "echo a\\\nb 'c$' ; rm -rf \"$HOME/.claude\" ; echo 'd'"
]

/** Every shell command the probe table keeps, as typed. */
const PROBED: readonly string[] = PROBE_ROWS.flatMap(([, , , input]) => (typeof input === 'string' ? [input] : []))

/** Every string of up to `length` characters over the quote-relevant ones. */
function* strings(alphabet: readonly string[], length: number, prefix = ''): Generator<string> {
  yield prefix
  if (prefix.length < length) for (const char of alphabet) yield* strings(alphabet, length, prefix + char)
}

/** Whether the reading is the plain one, or the plain one follows it on a line of its own. */
const keepsPlain = (command: string): boolean => {
  const [plain, read] = [plainReading(command), unquoted(command)]
  return read === plain || read.endsWith(`\n${plain}`)
}

test('test_unquoted_keepsThePlainReading_whenQuotesAreTricky', () => {
  expect([...TRICKY, ...PROBED].filter((command) => !keepsPlain(command))).toEqual([])
})

test('test_unquoted_keepsThePlainReading_forEveryShortQuotingShape', () => {
  const alphabet = ["'", '"', '\\', '$', '#', ' ', ';', '\n', 'a']
  expect([...strings(alphabet, 5)].filter((command) => !keepsPlain(command))).toEqual([])
})

test('test_segments_decodeAnsiCWord_whenAClosingBackslashPrecedesItInSingleQuotes', () => {
  expect(segments(String.raw`echo 'a\' $'\x2e'x`)).toContainEqual(['echo', 'a\\', '.x'])
})

test('test_segments_leaveDollarQuotePlain_whenItIsInsideQuotes', () => {
  expect(segments(`echo 'a$' "$'" b`)).toContainEqual(['echo', 'a$', "$'", 'b'])
})

test('test_segments_decodeAnsiCWord_whenAQuoteMarkSitsInAnEarlierComment', () => {
  expect(segments("echo x # it's\nls $'\\x2e'")).toEqual(expect.arrayContaining([['echo', 'x'], ['ls', '.']]))
})
