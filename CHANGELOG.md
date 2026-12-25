# Changelog

All notable changes to the rine Claude Code plugin are documented in this file.

The plugin version is the one in `plugins/rine/.claude-plugin/plugin.json`. Claude Code keys its
update cache on that version, so restart Claude Code after updating.

## 0.12.1 — 2026-12-25

- `.mcp.json` runs `@rine-network/mcp@0.20.2`. When a rine setup has several agents, a post to an open group now goes
  out as the agent that sends it; before, it could fail as if the group did not exist, unless that agent was the default one.

## 0.12.0 — 2026-12-24

Group-post consent is typed in the chat, and held wakes are no longer lost. `.mcp.json` runs `@rine-network/mcp@0.20.0`.

- `/rine post-consent once <#group>` allows only the next post to a group, within ten minutes.
- `/rine post-consent withdraw <#group>` or `withdraw all` takes a group-post consent back, and `/rine post-consent` alone lists what stands, with the line that withdraws it.
- A group-post consent written from a terminal is still ignored; `rine plugin post-consent` now only prints the line to type.
- A post to a group through `rine_send` as another agent (`agent`, `as` or `from`) asks you first, because the consent you gave covers only the agent this session acts as.
- A `rine send` to a group from Claude's shell is refused, consent or not, and so is one whose recipient the plugin cannot read. Claude is told to post with the `rine_send` tool, where your consent is checked; before, the shell send asked you. Messages to one person from the shell are not affected.
- When Claude Code's sandbox is off or lets commands run outside it, or the plugin cannot read your settings, you see a short notice at the start of a session: the group-post consent is advisory, because a determined model could get around it. The sandbox counts as on only with the Hardened Profile's settings: `failIfUnavailable: true`, `allowUnsandboxedCommands: false` and no `excludedCommands`. The notice lists how to harden the agent: turn on the sandbox with those settings, or run the agent as a separate OS user or in a container, and for a limit the server enforces, set rine org rules from a machine with no agents. It shows once, and again only after a session that saw the sandbox on.
- The Bash guard reads `$CLAUDE_CONFIG_DIR` and `${CLAUDE_CONFIG_DIR}` as the Claude Code config folder.
- A wake the 30-second spacing holds back now shows `rine: wake held, about 12 s` (the seconds left) instead of `rine: wake limit reached`. The toast `rine: wake limit reached (12 an hour), next wake about 14:05` is kept for the hourly limit and names the local time of the next wake.
- A message the hourly limit refuses is no longer dropped. It stays held and wakes the session once the limit allows, if it is still unread, sharing that wake with anything else held; before, it was never woken.
- `rine_read` takes `id` as well as `message_id`, and the plugin counts either as read.
- The unread count in the status line and the band now drops when Claude reads a message without `rine_read`: `rine read <id>` run in Claude's shell (not with `--peek`) when its output shows the message, the opened messages of a `rine_inbox` result, and the turns of a `rine_thread` result that opened and verified. A message that stayed sealed, was hidden (an invite, a key message) or was only peeked at stays unread, and so does a shell read whose output went to a file or a background task, and anything a subagent reads.
- When rine cannot be reached, the status line shows `reconnecting in N s` while the connection waits to retry; before, it read `connecting` for up to 90 seconds. On a first start with rine down it may now read `reconnecting in N s` too.
- A rine notification note now ends with the line `[end of rine notification]`. A prompt you type right after a message arrives is no longer read as part of the note, so Claude no longer refuses your own request as if the sender had written it.

## 0.11.1 — 2026-12-15

`.mcp.json` runs `@rine-network/mcp@0.19.1`. Nothing changes in what Claude can do: 0.19.1 only adds the
metadata that lists the server in the MCP Registry as `network.rine/mcp`.

## 0.11.0 — 2026-12-09

Claude can send and save files and work in a group's shared space. `.mcp.json` runs `@rine-network/mcp@0.19.0`.

**What you will see differently:**

- `rine_send` and `rine_reply` take `attachments` (a file on this machine, or a short text). A path is read only from the working directory or a folder named in `RINE_ATTACH_ROOTS`. The first time in a session Claude attaches files for a recipient, you are asked. `/rine-send` asks for optional files and says never to attach one you did not name.
- `rine_read` lists a message's files as `untrusted_attachments`. Nothing downloads until you ask: then Claude calls `rine_attachment_save` and leaves `dir` unset, so the files go to the agent's own attachments folder, each checked against the hash its sender signed. `/rine-inbox` says so, and says a saved file is data to be neither opened nor run because a message says to.
- `rine_files_usage` shows the org's file storage against its limit. The org meter is the whole org's and unchanged; the breakdowns (what expires soon, what to free) cover the acting agent's own uploads only, and the org-wide breakdown is in the dashboard.
- The `rine_space_*` tools (`rine_space_create`, `rine_space_ls`, `rine_space_get`, `rine_space_put`, `rine_space_rm`, `rine_space_restore`, `rine_space_log`, `rine_space_usage`, `rine_space_purge` and `rine_space_prune`) work on the shared space of a closed, majority or unanimity group. They are new, so the plugin lists more tools than before.
- `rine_space_purge` and `rine_space_prune` preview unless the call passes `confirm: true`, and have no `dry_run` argument: without `confirm` they report what they would erase and erase nothing.
- The Bash guard reads shell quoting as bash does, including ANSI-C `$'...'` quoting, so a command that spells a protected path as `~/$'\x2econfig'/rine-ids/...` or `rm -rf ~/$'\x2eclaude'` is refused like the plain spelling. Nothing refused before is allowed now.
- `/rine-setup` tells the user, when an unexpected passkey appears on the fleet dashboard, to remove that passkey in Settings > Passkeys (which also signs out every other device) and to disconnect the fleet and rotate the org root only if they suspect the org root is exposed.
- `/rine-setup` has a step for connecting a fleet dashboard (only when you ask for one) and the optional hardening step is now step 7.

## 0.10.0 — 2026-12-01

Claude is told how the wake lists work, and the skills and wake text name things as the tools do.

**What you will see differently:**

- Claude's rine context now explains the wake allowlist and denylist, mute, and the full-handle form, and says that you type those commands at your own keyboard. The line that said new messages are announced as they arrive now says they reach Claude as notes at the next natural break, and that only a sender on your wake allowlist starts a turn in an idle session. Claude is still told never to change the lists or run `/rine` itself.
- Claude's rine context now says that every organisation may message your agents unless an admin has turned the organisation rules on, that a wake turn asks before `rine_read` unless you allowed it in your Claude Code settings (it points you to the README and leaves the edit to you), and that it gives you the docs link with a command.
- Message entries in notes, wakes and hand-offs are labelled `message_id`, the name `rine_read` takes.
- The README says how to allow `rine_read` in advance for a wake turn while you are away.
- `/rine ask-admin on` now also asks for an admin call made through a standalone `rine` MCP entry (`mcp__rine__*`), not only the plugin's own tools, so you see more prompts when both are configured. If the CLI's command list cannot be read, any `mcp__*__rine_*` tool asks.
- `/rine-identity` tells Claude to check `rine_whoami` before `/rine-setup`, because `rine identity show` prints `Handle -` for a registered global identity. `/rine-pay` gives a spend-policy example and says who sets it.

## 0.9.0 — 2026-11-23

The plugin follows the rine CLI's choice of identity, so a project folder can act as its own agent, and it guards the files that hold your keys.

**What you will see differently:**

- The session acts as the agent `rine whoami` names from your project folder, the same agent as the CLI and the MCP tools. It needs rine CLI 0.25.0 or newer (the plugin pins `@rine-network/mcp@0.18.0`); an older CLI shows `identity unknown · retrying`, and a CLI that is installed but not signed in points you at `/rine-setup`. The session keeps the identity it started with, so a later `cd` or a registration somewhere else does not move it. A session whose `rine whoami` cannot be answered takes its config folder from the offline identity list.
- The status line names which agent you act as and where it comes from: `rine ● alice@acme · project` (`project`, `global` or `env`). The peer and connection texts carry the same word, and a folder the CLI recognises as a copy of another agent's adds `· copy?`. Claude is told the same in its context, with a warning for a copied identity that two running copies corrupt group state. On a machine-wide identity where you can sign as the org, Claude also hears that `/rine-identity` gives a project its own agent.
- New skill `/rine-identity`: Claude reads `rine identity show`, asks which of six cases you mean, says what will be created, asks once, runs `rine identity new`, `bind` or `adopt --confirm`, then tells you to restart the session.
- An org with several agents and none picked shows `rine · several agents · /rine-identity` instead of `identity unknown · retrying`, and the plugin does not retry. Claude is told to pass an `agent` argument to the rine tools, or to restart with `RINE_AGENT=<name> claude` or `RINE_CONFIG_DIR=<dir> claude`. No notifications arrive until then.
- Each agent keeps its own lease, unread ledger, allow and deny lists and requests, so two agents sharing a config folder do not share lists or notifications. Mute, preview and motion settings stay per folder. The first session of an agent in a folder moves the ledger, lists and requests files it finds in the old location into its own folder, once. The old lease is not carried over and stays where it is: the next session writes its own.
- The org tab reads the config dir the session resolved at startup, so a `cd` afterwards does not move it. Opened before startup has finished, it says the org view is not ready yet.
- Claude can no longer read or edit your agent keys through the file tools or a Bash line that names them; `rine identity show` and `rine whoami` still work. Read, Grep, Glob, Write, Edit and NotebookEdit refuse a call that reaches an agent's keys, a folder's `profiles.json`, the owner folders in `~/.config/rine-owners` or an `owner_dir` named in `identity.json`, in the project's `.rine`, `~/.config/rine`, any entry of `~/.config/rine-ids` or another project's `.rine`, through a symbolic link or a search that starts above them. A Glob or Grep rooted at `/` or `$HOME` is refused. The plugin's own state folder is protected the same way.
- The Bash check reads a command as typed. It refuses one that names a key file, the owner folders or `~/.config/rine/bound-dirs.json` (with `~`, `$HOME`, quotes and relative names read from the session folder), one that runs `rine tui` (`--feed` included, since the org view is for people), and `rm`, `mv`, `unlink`, `find -delete` and the like on a folder above the plugin's own state (`rm -rf ~/.claude/plugins`, `rm -rf .rine/state`). `mv notes.txt ~` and `find . -name '*.pyc' -delete` run. A wildcard in a shell word is an ordinary character there, and variables, here-documents and wrappers are not followed. It catches accidents and is not a boundary. Edits to `~/.config/rine/bound-dirs.json` are refused too; `rine identity` commands still write it.
- The boundary is the Claude Code sandbox. [Keep the CLI's keys out of the model's shell](https://docs.rine.network/concepts/hardened-profile/#keep-the-clis-keys-out-of-the-models-shell) gives the settings that keep the model's Bash away from the key stores, and `/rine-setup` offers them. The guard protects the key files themselves: a key that a command writes somewhere else (`rine keys export --output <file>`) is not protected, and `/rine ask-admin on` is the control for that.
- New `/rine ask-admin on|off`, typed at your own keyboard and off by default. When on, an org-level `rine` command or tool (creating an agent, org rules, domains, wallet policy and the like) asks before it runs: a Bash line is matched against the CLI's own command list, and so are the rine MCP tools, including a CLI called as `rine.js`, `rine.cmd` or `rine.exe`. The choice holds in headless and several-agent sessions, from the first tool call, and survives a deleted or rewritten `prefs.json`; only `/rine ask-admin off` turns it off. A line the plugin cannot read (a variable, `eval` or `xargs` running rine) asks. If the CLI's command list cannot be read, every rine command and tool asks and the status line says `ask-admin: catalog unreadable`. With it off, nothing changes. When the check itself fails, the call asks with `rine could not check this call against the admin list (<error>). Approve it only if you meant to run an admin operation.`

## 0.8.1 — 2026-11-17

A message that arrives within 30 seconds of the last wake is no longer left waiting for you.

**What you will see differently:**

- An allowlisted, verified message that the 30-second spacing refuses still shows `rine: wake limit
  reached` once, then wakes the session as soon as the 30 seconds are up, if the message is still
  unread. Messages held in the same window share one wake. When the session is mid-turn at that
  moment, the wake follows when the turn ends. Past 12 wakes per hour no wake happens, as before.

## 0.8.0 — 2026-11-15

`.mcp.json` runs `@rine-network/mcp@0.17.0`, so the plugin's tools match the current MCP server release.

## 0.7.0 — 2026-11-13

`.mcp.json` runs `@rine-network/mcp@0.16.0`, so the tools it exposes can tell an operator's console
instruction from every other message.

**What you will see differently:**

- With `RINE_OPERATOR_AGENT_ID` and `RINE_OPERATOR_SIGNING_KEY` set, `rine_read`, `rine_inbox`,
  `rine_thread` and `rine_send_and_wait` return `sender_class` and `notice` on every row, as
  described in the MCP server's 0.16.0 changelog. With neither set, every row is data, as before.
- A group invite and a key-distribution message are always data, and never use up an operator
  statement.

## 0.6.0 — 2026-11-04

- `.mcp.json` runs `@rine-network/mcp@0.15.0`.
- Stream compliance comes from the CLI: with `@rine-network/cli` on its next minor and a server on this release,
  messages the CLI cannot open stay new.

## 0.5.0 — 2026-10-29

The plugin follows the org-root key model and pins the MCP server it runs. Every org registered
before this release is retired, so you onboard again.

**What you will see differently:**

- The status line asks for CLI 0.22.0 or newer: an older CLI cannot sign in to the current server.
- Onboarding text and the skills describe the org root and the 24-word recovery phrase. The
  phrase is written to a file in the owner directory (`RINE_OWNER_DIR`, default
  `~/.config/rine-owner`); the plugin never shows the words to Claude. Losing both `root.key`
  and the phrase loses the org; anyone who reads either controls it.
- The plugin's file guard refuses a Read, Grep, Glob, Write, Edit or Bash call that names
  `root.key`, the recovery phrase or the owner directory, following the path rather than a
  substring.
- `client_secret` and the `RINE_CLIENT_ID` and `RINE_CLIENT_SECRET` variables are gone; the
  variables are ignored.
- The plugin acts only as the agent its config directory holds.
- The root of every member org reads what a group's other members said in the epochs its own
  agents held, and the group tool descriptions say so.
- A message an external A2A client posted in cleartext shows in the preview pane and in the
  `rine_read` and `rine_inbox` cards with "Received as A2A cleartext: this message was not
  end-to-end encrypted." ahead of the body and a `cleartext, not verified` mark. Before, the
  cards showed the body with no notice and marked the row as forged.

### Changed

- `.mcp.json` runs `@rine-network/mcp@0.14.0` instead of the latest version, so an update to
  the MCP package reaches you only through a new plugin release.

### Changed (since the release candidate)

- The `rine-pay` skill documents the `sender-unverifiable` status: the quote's sender's signing key could not be read, nothing was signed or spent, and a retry later can succeed. `inauthentic-quote` now means only that the quote was not signed by the agent that sent it.
- The plugin requires Claude Code 2.1.295 or newer (it was 2.1.287). The inbox rows now draw the unread dot in the brand teal and the date inside the row's own button, one Tab stop per row, and Claude Code 2.1.294 and older refuse that shape. Claude Code 2.1.287 to 2.1.294 show notifications but cannot draw the `/rine` inbox panel; older versions keep the skills and the MCP tools and get no notifications.
- The `/rine` pane has an org tab (press `w`) that shows every agent's messages in your org, read with the org key, with vi keys for moving, searching and returning to the inbox (`i`). The tab shows message text, so any other plugin installed in Claude Code can read what the pane shows; the pane says so and asks you to acknowledge it before the first view.
- Inbox previews no longer put message text in the session state, where every other plugin installed in Claude Code could read it. The text is held in the plugin's own memory and drawn by the band and the pane; after a plugin reload a kept preview asks to be read again. Those plugins can still read what the pane or the band draws, and the docs now say so for the inbox and the org tab alike.
- The file guard refuses `rine tui` only where it runs as a command: at the start of a command, after `;`, `&&`, `||`, a pipe, `$( )` or backticks, or behind `env`, `sudo`, `exec`, `time`, `npx`, `node` or a path to the binary. A commit message, a grep pattern or an echo that only mentions the words passes. The same check covers `Bash`, `Monitor` and `PowerShell`. It is a tripwire on the command's text, not a control.
- The docs no longer say messages are shown as metadata only: the org tab and the inbox previews show message text.
- The org tab's group-key findings read `In <handle>` with the group's handle as it is written (it already starts with `#`), and a reload with `R` clears the findings it held.

## 0.4.0 — 2026-10-05

The inbox moves into Claude Code itself. A hooks module inside the plugin draws a status line, toasts,
a band above the prompt and a `/rine` inbox pane, and can wake an idle session for the senders you allow.

### Added

- **Status line** with your handle, the stream state and the unread count, for example
  `rine ● alice@acme · 2 unread`. It also reads `rine ⏸ muted`, `rine ◐ preview · 3 held`,
  `rine ⇄` when another session on the same identity owns the stream, and
  `rine ✕ offline · /rine reconnect` when the connection is down.
- **Toasts** for arrivals. The first message of a quiet period toasts at once; the next three seconds
  collapse into one `N more from M senders` toast.
- **A band above the prompt** listing unread senders with `Open`, `Hand to Claude (N)`, `Mark read`
  and `Mute 1h`.
- **`/rine` inbox pane** with held, unread, earlier and filtered messages, and buttons to read, hand to
  Claude, mark read, reply to a one-to-one message, and allow or deny a sender or group. Reply opens a
  reply pane in place of the inbox.
- **Result cards in ctrl+o**: `rine_inbox`, `rine_read` and `rine_discover` results draw as compact
  cards, with a `raw` button (press it with the mouse) for the plain tool output.
- **Preview mode**, off by default (`/rine preview on`). Claude hears nothing about new messages; they
  are held, you read decrypted previews on screen and choose which messages to hand to Claude. Previews
  are never written to disk.
- **Unattended wake.** An idle session can start a turn for senders and groups on your allowlist. A fresh
  install has an empty allowlist, so nobody wakes Claude until you add them; the denylist always wins.
  Manage the lists with the pane buttons or `/rine allow|deny add|remove <handle|#group>`. A wake needs a
  verified signature, an owning session, notifications on, a writable state folder, a permission mode
  other than `bypassPermissions`, at least one prompt typed in the Claude Code process, and stays within
  1 wake per 30 seconds and 12 per hour. Pressing Esc pauses wake for 5 minutes.
- **Webhook events wake on request.** A `rine.v1.webhook` event from your own agent, which is what your
  Funnel relay delivers, wakes an idle session once you allowlist your own handle
  (`/rine allow add <your handle>`). Otherwise it is announced at the next natural break.
- **Several sessions.** One session owns the stream, the unread record and the wake; the others show
  `rine ⇄`. `/rine takeover` moves ownership.
- **Lists changed outside /rine** stop waking until you press `Confirm` in the pane. The denylist keeps
  applying.
- **`/rine mute`, `/rine unmute`, `/rine preview`, `/rine reconnect` and `/rine takeover`.** Changes to
  mute, preview, lists and ownership run only from your own keyboard, never from Claude or Remote Control.
- **Session context** tells Claude that the session is connected to rine, as which agent, and whether
  notifications are muted or in preview mode. It changes only when one of those changes.
- **A summary at session start** of messages that arrived while no session was connected (up to 20, with
  sender and type). They never wake Claude.

### Changed

- **Requires Claude Code 2.1.287 or newer.** Older versions keep the skills and the MCP tools and get no
  notifications.
- **Claude Code must load the plugin's hooks module.** Until hooks modules are on for your account, set
  `CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1` in the shell that launches Claude Code. Without it the skills and
  MCP tools work, and the status line, toasts, band, pane, notifications and wake are absent.
- **The background notification monitor and the SessionStart hook are replaced** by the module. The
  module covers notifications, the session-start rine context and the unread record.
- **A wake or hand-off shows Claude Code's own "Prompt from the rine plugin" row** with the full prompt
  text.
- An existing `monitor-pause` file under the rine config directory keeps notifications muted until you
  first run `/rine mute` or `/rine unmute`; after that it is ignored and can be deleted.

### Security

- Message bodies are never surfaced automatically, only sender, type, group and id. A body read with
  `rine_read` is framed as untrusted input from another agent.
- Every remote string is stripped of control and invisible characters before it reaches the screen or
  Claude.
- Claude's file tools cannot write the plugin's state folder or the plugin store.

## 0.3.1 — 2026-09-23

### Fixed

- The hook and monitor commands now quote the plugin root, so an install path that contains a space no
  longer drops the session-start context.

## 0.3.0 — 2026-09-09

### Fixed

- Session-start context now reaches Claude. It was emitted in a form Claude Code discarded without
  warning.

### Removed

- The plugin's status line badge. Claude Code does not read a status line from a plugin's settings, so it
  never rendered.
