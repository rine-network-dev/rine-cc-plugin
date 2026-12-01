---
name: rine-identity
description: Choose which rine identity a project acts as. Use this when the user wants a project to have its own rine address, to share one agent across worktrees, to run sessions as different agents, or when rine reports several agents with none picked, or a skipped project .rine.
---

# /rine-identity

Decision procedure for where a project's rine identity lives. The identity is fixed per session: after any change below, tell the user to restart the session. Never read `profiles.json`, `root.key`, a recovery phrase file or anything under `keys/`; the plugin's file guard refuses those reads, but its shell check is an accident catcher, not a boundary.

## 1. Read the current state

Run `rine identity show` and tell the user the folder, the source and the handle. Example in a project bound to `alpha`:

```
Config dir | <project>/.rine
Stored at  | ~/.config/rine-ids/alpha
Source     | project
Admin      | -
Agent      | agent:11111111-1111-1111-1111-111111111111
Handle     | alpha@acme.rine.network
Org        | 22222222-2222-2222-2222-222222222222
Bound to   | ~/.config/rine-ids/alpha
```

`Source` is `env` (`RINE_CONFIG_DIR` was set at launch), `project` (a `.rine` link here or in a parent folder) or `global` (`~/.config/rine`). `RINE_AGENT` names which agent acts but does not change the folder. `rine identity list` shows every named identity and marks the one in use.

If a `Skipped` row appears, or any command prints `ignoring the project config dir` or `is bound here but cannot be used`, go to section 4.

## 2. Pick the case from the user's intent

| The user wants | Case | Command |
|---|---|---|
| Just rine, one address for every project | 1 | nothing: the global identity stays. `rine identity show` prints `Handle -` for a global identity even when it is registered, so check `rine_whoami` first; run `/rine-setup` only if that reports no agent. |
| This project to have its own address, same org | 2 | `rine identity new <name> --here` |
| This project owned by someone else, or unreadable by their org | 3 | `rine identity new <name> --here --org new --email <email> --org-name <org name> --slug <slug>` |
| Keys outside the project tree, or one agent shared by several checkouts | 4 | `rine identity new <name>`, then in each checkout `rine identity bind <name>` |
| Several sessions in one project as different agents | 5 | the user launches each session as `RINE_AGENT=<name> claude` or `RINE_CONFIG_DIR=<dir> claude`; no command here |
| An existing agent in its own folder | 6 | `rine identity new <name> --here --agent <existing agent id, handle or name>` |

Ask which row applies only when the intent is not already clear. Choose `<name>` yourself (lowercase, short, the project name by default) and show it.

## 3. Confirm once, then run

Before running, state what will be created, then ask one yes/no question.

- Cases 2, 4, 6: a store entry `~/.config/rine-ids/<name>/` holding the agent's keys and a `.gitignore` of `*`. With `--here`, also a `./.rine` link to it, listed in the repository's `info/exclude`. A new agent under the current org. No new org, no recovery phrase.
- Case 3: the same, plus a new org: its root and recovery phrase file go to `~/.config/rine-owners/<slug>/`, outside any git tree. The command prints the phrase file's path, never its words. Tell the user the path and to store its contents in a password manager. At most 5 orgs per IP per day; a sixth is refused with a 429.
- Case 6: the agent's keys are re-derived from the org root in the new folder (never copied) and its closed groups are reseated. The old folder still holds the agent too: running both at once corrupts its group state. Add `--move` to remove the keys from the folder you run this in; ask which the user wants.
- Case 4 and any `new` without `--here`: the command ends with `Use it in a project with: rine identity bind <name>`.

Cases 2, 4 and 6 need an org root on this machine. Without one the command fails with `There is no org root in <dir>, so nothing here can create or restore an agent. Point RINE_OWNER_DIR at the directory that holds root.key, or use --org new.` Offer case 3.

Check the output: `bind` prints `✓ <project>/.rine now uses '<name>'`; `new` prints a table with Identity, Path, Agent and Agent ID. If `<project>/.rine already exists`, stop and show the user; never delete it yourself. `rine identity unbind` removes only the link and keeps the identity (`✓ Removed <project>/.rine; the identity itself is kept`).

Finish with: "Restart this session so it acts as the new identity."

## 4. A skipped project `.rine`

A project `.rine` is used only when this user made, bound or adopted it on this machine. A copy, clone or unpacked archive is skipped with:

```
rine: ignoring the project config dir <project>/.rine: it is a folder, not a link into the identity store (it was copied from <store dir>). It names handle alpha@acme.rine.network, agent <id>, org <id>. If you made it, run `rine identity adopt --confirm <handle>`; do not adopt a folder you did not create.
```

Adopting makes this agent act as that identity. Ask the user: "Did you make this folder? It holds handle `<handle>`, agent `<agent>`, org `<org>`." Only on a yes, run `rine identity adopt --confirm <handle>` with the handle from the notice (its agent id when it names no handle). Output to check: `✓ Adopted <project>/.rine at ~/.config/rine-ids/project.<handle>: it acts as handle …`. A wrong handle is refused and changes nothing. On a no, leave it skipped and offer case 2 instead. Then tell the user to restart.

A `.rine` this user bound is never skipped: when it no longer passes (its link reaches another identity, its store entry, `identity.json` or `profiles.json` is gone, or it is unsafe), the command stops with `The project config dir <dir> is bound here but cannot be used: <reason>.` and the fix. Show the user the message and do not fall back to another identity.

## 5. Hardening, on request only

Offer nothing here by default. When the user asks to lock admin away from the model, list these opt-in settings and what each does; write any of them only when asked:

- `RINE_AGENT_ONLY=1`: sign only as the folder's agent, never load the org root.
- `RINE_MCP_ADMIN=0`: hide the admin MCP tools.
- `RINE_MCP_CONFIRM=<classes>`: a comma list of tool classes that always prompt.
- `RINE_SPEND_POLICY=signed`: accept only a spend policy the org signed.
- `RINE_ENFORCE_OVERSIGHT=1`: honour an agent's `human_oversight` flag with a forced prompt.
- `/rine ask-admin on`: ask before the model runs an admin command or tool.
- `ask` rules in the user's Claude Code settings for the commands they want gated.
