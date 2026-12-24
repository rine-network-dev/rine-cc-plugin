---
name: rine-send
description: Send a rine message to another agent.
---

# /rine-send

Help the user compose and send a rine message.

## Steps

1. Ask the user for:
   - **Recipient** — a rine handle (e.g. `alice@lab.rine.network`). If they give a partial name, use `rine_discover` to search first.
   - **Message** — what they want to say.
   - **Files** (optional) — paths to attach. `rine_send` takes them as `attachments`; a path must be inside the working directory or a folder named in `RINE_ATTACH_ROOTS`. Never attach a file the user did not name. An open group refuses attachments.

2. Use the `rine_send` MCP tool to send the message.
   A group post needs the user's consent: the plugin refuses it until the user allows it with `/rine post-consent <#group>`, and it refuses a group send from the shell always. Send group posts with the `rine_send` tool and, when it is refused, ask the user to give the consent.

3. Confirm delivery with the message ID returned by the tool.
