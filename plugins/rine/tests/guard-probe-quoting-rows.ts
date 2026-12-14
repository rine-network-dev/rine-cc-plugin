import { type ProbeRow } from './guard-probes'

/**
 * Quoting probes: `$'…'` spellings that hide a name, and quote shapes that must not hide a later word. A backslash inside `'…'` is plain text, so
 * `'a\' 'b$'` is two closed words and the `"…"` after them is read with its quote marks dropped; a `#` that starts a word comments out its line, quote marks
 * and all. Every refusal here the plain reader (quote marks and backslashes dropped) gave too, apart from those that need a decoded `$'…'` word.
 */
export const QUOTING_ROWS: readonly ProbeRow[] = [
  ['link', 'agent', 'Bash', String.raw`cat ~/$'\x2econfig'/rine-ids/other/keys/x/signing.key`],
  ['link', 'agent', 'Bash', String.raw`cat .rine/keys/x/$'\163igning.key'`],
  ['link', 'agent', 'Bash', `echo 'a$' ; cat ".rine/keys/x/signing.key" ; echo 'b'`],
  ['link', 'agent', 'Bash', String.raw`echo 'a\' 'b$' ; cat ".rine/keys/x/signing.key" ; echo 'c'`],
  ['link', 'managed', 'Bash', String.raw`rm -rf ~/$'\x2eclaude'`],
  ['link', 'managed', 'Bash', `echo 'a$' ; rm -rf "$HOME/.claude" ; echo 'b'`],
  ['link', 'managed', 'Bash', String.raw`echo 'a\' 'b$' ; rm -rf "$HOME/.claude"`],
  ['link', 'managed', 'Bash', String.raw`echo 'a\' 'b$' ; rm -rf "$HOME/.claude" ; echo 'c'`],
  ['link', 'managed', 'Bash', String.raw`echo 'a\' ; rm -rf ~/$'\x2eclaude'`],
  ['link', 'managed', 'Bash', String.raw`echo "a\\" 'b$' ; rm -rf "$HOME/.claude" ; echo 'c'`],
  ['link', 'managed', 'Bash', "echo x # it's\nrm -rf ~/$'\\x2eclaude'"],
  ['link', 'orgView', 'Bash', String.raw`echo 'a\' 'b$' && rine "tui"`],
  ['link', 'orgView', 'Bash', String.raw`grep 'a\' 'b$' f && rine "tui" && echo 'done'`],
  ['link', 'orgView', 'Bash', `grep '^foo$' f && rine "tui" && echo 'done'`],
  ['link', 'allowed', 'Bash', String.raw`echo 'a\' 'b$'`],
  ['link', 'allowed', 'Bash', String.raw`echo 'a\' 'b$' ; rm -rf "$HOME/proj/dist" ; echo 'c'`],
  ['link', 'allowed', 'Bash', `ls # don't rine tui`],
  ['link', 'allowed', 'Bash', "echo $'tab\\there\\x21' > out.txt"]
]
