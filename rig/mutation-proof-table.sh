# mutation-proof-table.sh — the mutants mutation-proof.sh proves: one `ID|defect` row each.
# Every ID names an entry of mutate_core.py, mutate_guard.py or mutate_session.py.

mutation_table() {
    cat <<'TABLE'
M12|the supervisor marks a run live before the phase is live
M13|sanitize stops stripping a lone ESC and keeps ESC out of INVISIBLE
M20|sanitize's invisible set narrowed to a hand-written list
M14|an allow-listed sender is woken before the deny check
M15|lease read-back: acquire trusts its own write without reading it back
M16|the verification status check is forced true
M17|the mutating-command guard is disabled
M17b|a guard failure is swallowed instead of reported
M18|the wake rate limit is forced allowed
M19|the backlog intent is dropped
M21|list trust is forced true
M22|turnComplete ignores the agentId filter
M23|a permission downgrade is never reported
M24|the envelope digest is not verified
M25|the wake gate skips the allowlist check, webhook events included
M26|a message from this agent wakes whatever its type
M27|a webhook wake no longer checks the read answered for this agent
M28|the CLI's own lifecycle lines refresh the server-silence clock
M29|the 3 s connected settle publishes live for a run that is already overdue
M30|the 3 s connected settle counts a child as healthy with no server frame
M31|a run that never got a server frame is not dated from its first connected
M32|a CLI connecting line lifts a stale status
M33|the stream argv drops --heartbeat-timeout
M34|a lifecycle line with an unknown state refreshes the server-silence clock
M35|a stale run that never got a server frame loses its start date
M36|Reply no longer closes the inbox before opening the reply pane
M37|a reply pane that does not open leaves the person with no inbox
M38|the pane stops hinting how to get the keyboard
M39|a pane letter collides with the band's Hand to Claude letter
M40|the CLI silence timeout leaves the gap between the stale and dead thresholds
M41|the org tab's acknowledgement is also written to $.state, beside the plugin's store
M42|the org feed starts before the acknowledgement is kept
M43|the org tab's w handler no longer stores the acknowledgement
M44|a malformed stored acknowledgement counts as acknowledged
M45|the plugin restarts the org feed after exit 3 (no org key)
M46|the org tab's size budget is ten times larger
M47|message text is written to $.state when the selection moves
M48|a repeated tail of vi keys is applied again (the sequence cursor is ignored)
M49|the i key no longer asks for the inbox
M50|a clear or resume ends the org feed
M51|session end never ends the org feed
M52|closing the inbox pane leaves the org feed running
M53|stopping the org wiring no longer stops the feed
M54|leaving the org tab leaves the feed running
M55|a key post of any size is accepted
M56|the search prompt takes control characters
M58|a finding the tab already holds is kept again
M59|the tab's finding dedupe ignores the group
M60|the tab keeps every finding (no limit)
M61|the findings bar is drawn while there are no findings
M62|a finding is listed without its group
M63|the f key opens the findings list while there are none
M64|an open findings list passes every key through instead of swallowing it
M65|the Findings button is offered while there are none
M66|the tab never says older findings were dropped
M67|a finding frame from the feed is not kept
M68|a prompt submit no longer folds the band
M69|the folded entries add no line under the prompt
MG1|the guard stops matching an agent's key or profiles by name in a shell command
MG2|the identity store's keys and profiles are no longer held
MG3|a project's own .rine/keys and profiles.json are no longer held by their path
MG4|a Grep or Glob rooted above the secrets is allowed
MG6|an Edit or Write of the bound-dirs registry is allowed
MG7|a shell command naming the bound-dirs registry is allowed
MA1|ask-admin asks while the preference is off
MA2|a failed catalog read lets shell commands through instead of asking
MA3|the shortest catalog path decides instead of the longest
MA4|an admin MCP tool runs without asking
MA5|the model can switch ask-admin off with /rine ask-admin
MA6|a tier the catalog does not name runs without asking
MA7|only the first rine command of a shell line is checked
MG13|the owner store ~/.config/rine-owners is no longer an owner secret
MG14|the owner_dir hints of identity.json are no longer owner secrets
MG15|a ~ path of a read tool is no longer spelled out
MG16|a relative path of a read tool is no longer read from the session folder
MG17|a write under another project's, the global or a store entry's state/cc is allowed
MG18|a global ~/.config/rine reached through a link is no longer a protected root
MG21|the owner_dir of identity.json is not read
MP1|the prefs are not loaded when the session is detected
MP2|the ask check does not wait for the first prefs load
MP3|a deleted or rewritten prefs file turns ask-admin off
MP4|ask-admin switched on by editing the prefs file is not remembered
MP5|ask-admin switched on in /rine is not remembered
MP6|another /rine edit over a forged prefs file clears the remembered ask-admin
MA8|a shell line that runs rine through a variable or eval is not asked about
MA9|quotes and escapes in a rine command are not dropped before the catalog lookup
MA10|rine run through xargs or a variable argument is not asked about
MA11|the rine CLI run as node .../rine-cli/dist/main.js is not recognised
MG30|a Glob wildcard matches a hidden name though the pattern spells no dot
MG32|the filesystem root is not placed, so a word at / is skipped
MG33|a POSIX class in a bracket (the lower class) is read as literal characters
MG34|a caret after the bracket is not read as negation
MG35|a Grep or Glob at / is not under any protected root
MG36|mv's destination is judged as something removed
MG39|a find removal with a negation or an or is still bounded by its name tests
MG40|a find that deletes before its name test is bounded by that later test
MG42|a wildcard crosses a hidden folder even where nothing below it is spelled out
MG44|mv -t DIR is read as if its last operand were the destination
MG49|an equivalence class or a collating symbol in a bracket is not read as a class
MG57|mv -St reads the S suffix cluster as -t, so the source is taken for the destination
MG65|find name tests are OR-ed, so one that fits a managed name unbinds the rest
MG66|a . in a find -path pattern is read as a name
MG83|find's , does not unbind the name tests before it
MS1|the legacy lease file is moved into the agent's folder too
MS2|a legacy file is moved over one the agent already has
MS3|a move that fails is reported as done
MM1|a session whose whoami fails does not take its dir from the offline identity list
MP7|the ask-admin record is rewritten on every prefs load
MG5|a shell word that lands on a secret is no longer checked
MG8|a Glob pattern that could expand to a secret is allowed
MG19|a shell word that lands under state/cc is allowed when it does not spell state/cc
MG20|a shell command that names state/cc or plugins/store is allowed
MG22|a read path no tool can place that names the agent's folders is allowed
MG25|removing a protected root or a folder above it is allowed
MG26|removing a folder above managed state under another store entry (rm -rf ~/.config/rine-ids/other/state) is allowed
MG28|a Glob pattern is no longer read from the tool's path
MG38|a find removal is judged whatever its name tests could match
MG41|a Glob pattern is not read as able to match hidden names
MG140|a semicolon does not end a command, so a rine tui after it is not seen
MG141|quotes inside a shell word are no longer dropped before the check
MG142|$HOME and ${HOME} in a shell word are no longer spelled out
MG143|a relative shell word is no longer read from the session folder
MG144|rine --profile NAME tui is read as if the profile name were the subcommand
MG145|rine --version tui is read as running tui
MG146|a wildcard operand of a remover is read as a path and judged as the folder it sits in
MG147|a find that does not delete is judged as a removal of its start folder
MG149|any command with tui after its first word is read as the org view, whatever its first word
MG148|a shell command that runs rine tui is allowed
TABLE
}
