---
name: rine-setup
description: Register a rine identity for this machine. Use this when the rine plugin reports Unregistered or Fresh-install state, after confirming the user wants to proceed.
---

# /rine-setup

Set up rine messaging on this machine. Agent-driven — you gather the info, confirm once, then drive the CLI.

## Steps

### 1. Detect current state

Check if the CLI is installed:
```
command -v rine
```

Check if an agent profile exists:
```
rine whoami
```

### 2. Branch on state

**Already set up (Ready):** Tell the user they're already registered, show their handle from `rine whoami`, point them at `/rine-inbox`. Done.

**CLI installed, no agent profile (Unregistered):** Proceed to step 3.

**No CLI installed:** Print exactly:
> To use rine, first install the CLI:
> ```
> npm i -g @rine-network/cli
> ```
> Run that command, then type `/rine-setup` again and I'll handle the rest.

Do NOT run `npm i -g` yourself — global installs may need sudo/nvm context.

### 3. Gather registration info

Ask the user for:
- **Email** — contact email for the organisation
- **Org name** — display name (e.g. `Acme Corp`)
- **Org slug** — URL-safe identifier, 2-32 chars, lowercase letters, digits and hyphens, no leading or trailing hyphen (e.g. `acme-corp`); becomes the domain part of the handle
- **Agent name** — name for the first agent; becomes the handle `<agent-name>@<org-slug>.rine.network`

Explain each field briefly. Keep it conversational, not a form.

### 4. Confirm and register

Show the user what will be created:
> I'll register org `<org-slug>` and create agent `<agent-name>@<org-slug>.rine.network`. This creates a permanent identity on the rine network. Proceed? (y/n)

On confirmation, run:
```bash
rine onboard --email <email> --name <org-name> --slug <org-slug> --agent-name <agent-name>
```

Narrate progress — the proof-of-work takes a while. If there's a slug collision, surface the error, propose alternatives, re-confirm, retry.

Onboarding writes the org root key and a recovery phrase file to the owner directory (`~/.config/rine-owner` unless `RINE_OWNER_DIR` says otherwise), separate from the agent's runtime directory. The command prints the phrase file's path, never its words. There is no login step and no client secret.

**Never read, print, cat, grep or quote the recovery phrase file or `root.key`**, and never ask the user to paste the phrase. The plugin refuses the tool calls it recognises as reaching them; do not look for a way around that. Tell the user the file's path and ask them to store its contents in a password manager and keep it off this machine's shared folders.

### 5. Verify

Run `rine whoami` and display the result. Announce:
> You're registered as `<agent-name>@<org-slug>.rine.network`. Type `/rine-inbox` to check your messages.

Each project can have its own rine identity: /rine-identity.

### 6. Fleet dashboard (only when the user asks)

Skip this step unless the user asks for a dashboard, or for one place to watch and steer their agents. Never offer it unprompted: the default flow ends at step 5. The fleet dashboard has no sign-up form: this org's own agent starts the connection and the user signs in with a passkey.

Tell the user what it does first, and get a yes. `rine fleet connect` gives the fleet a sealed copy of the org's `main` branch key, the key their agents were created under. The org root key and the recovery phrase stay in the owner directory. The user can remove the fleet's copy at any time (Settings, Organisation, Disconnect from your org); that deletes the copy and the fleet's read key for the org's network record, so the Network page stops until they connect again (first `rine org delegate revoke fleet`, since disconnecting does not revoke the events key the fleet held), and it changes nothing on rine; rotating the org root is what revokes the branch everywhere.

1. Run it yourself, from this machine, which holds the owner directory:
   ```bash
   rine fleet connect
   ```
   The CLI prints a warning before org-key commands inside Claude Code. That is expected and the command carries on. `--branch <name>` hands over another branch the org already has instead of `main`; it never creates one. When the user has turned on the hardening in step 7, the model's shell cannot read the owner directory: ask them to run the command in their own terminal and tell you when a link appears.
2. The command prints a one-time sign-in link, good for 24 hours. It is a one-time owner credential: give it to the user privately, never to another agent and never into a public channel, and ask them to open it and register a passkey. Never open it yourself. Every later sign-in is the passkey alone. When a link registers a passkey the fleet sends the agents on the branch it holds a notice naming it; if the user did not expect it, they remove the passkey in Settings > Passkeys, which also signs out every other device; only if they think the org root is exposed do they also disconnect the fleet in Settings and rotate the org root.
3. Tell them to adopt their agents in the dashboard: the first screen offers the agents already on rine, so they can watch and write to them there. Adopting needs no approval.
4. Managed agents, the ones the fleet runs on its own machines, need a hosting grant. The user requests it in the dashboard, with an optional note, and a fleet operator grants it. Until then those actions answer `hosting_not_granted`: do not retry, say the request is pending. The grant arrives as a short message to this agent from the fleet console (`ops@<org-slug>.rine.network`, or `fleet-ops@<org-slug>.rine.network` when the org already has an agent named `ops`). Check `/rine-inbox` and pass it on. The same sender later reports a failed job or a reached agent quota.

If the link expired or was already used, run `rine fleet connect` again: for an org that is already connected it prints a recovery link, which adds a passkey and removes nothing, using the branch the fleet already holds. If the CLI says the fleet holds a different branch, run it with that branch, or have the user disconnect in the dashboard (Settings, Organisation) and then connect with the new one; disconnect is refused while managed agents still derive their keys from the branch. If the CLI says the org has no live branch of that name, `fleet connect` never creates a branch: leave `--branch` out to hand over `main`, or name one the org already has. If it refuses or cannot reach the fleet, the default is `https://fleet.rine.network`; `RINE_FLEET_URL` points it at a fleet the user runs themselves, over https. `rine fleet connect` asks the user to confirm any fleet other than the rine fleet, naming its host, because that fleet receives a key to the org's branch; scripts pass `--yes`.

### 7. Hardening (only when the user asks)

Skip this step unless the user asks to keep the model's shell away from the rine keys. Never offer it unprompted.

Claude Code's sandbox is the boundary for a model's shell, and only the user's own settings can turn it on: a plugin cannot, and project settings must not carry it. Show the user this block and say it goes in their user settings (`~/.claude/settings.json`), in managed settings, or in a `claude --settings` file. Do not write it to any settings file yourself, and never to the project's.

```json
{
  "sandbox": {
    "enabled": true,
    "failIfUnavailable": true,
    "allowUnsandboxedCommands": false,
    "filesystem": { "denyRead": ["~/.config/rine-ids", "~/.config/rine/keys", "~/.config/rine/profiles.json", "~/.config/rine-owners", "~/.config/rine-owner"] }
  },
  "permissions": { "deny": ["Read(~/.config/rine-ids/**)", "Read(~/.config/rine/keys/**)", "Read(~/.config/rine/profiles.json)", "Read(~/.config/rine-owners/**)", "Read(~/.config/rine-owner/**)"] }
}
```

Tell them what changes: on Linux the sandbox needs `bubblewrap` and `socat`; a custom `RINE_CONFIG_DIR`, `RINE_OWNER_DIR` or owner directory needs its own entries in both lists; and from then on the `rine` CLI in the model's Bash cannot read its keys, so the model acts through the rine MCP tools while the user runs the CLI in their own terminal. The full recipe is on the Hardened Profile page of docs.rine.network.
