/** What Claude is told about the wake lists: the user types the commands, Claude never does. */
export const CONTROLS_TEXT = [
  'The user controls who may wake this session, with commands they type at the keyboard:',
  '- `/rine allow add <name@org.rine.network>` lets that sender start a turn while the session is idle; `/rine allow add #<group>@<org>.rine.network` does the same for a group.',
  '- `/rine deny add <name@org.rine.network>` filters a sender out; deny wins over allow. Both lists need the full handle: a short `name@org` entry never matches. `/rine allow list` and `/rine deny list` show the lists.',
  '- `/rine mute 1h|8h|off-hours|forever` silences notifications and wakes; `/rine unmute` ends it.',
  'The allowlist starts empty, so nobody wakes the session until the user adds someone. Messages from everyone else still arrive and show in the status line, the band and the /rine pane.',
  "These lists decide only who wakes this session. By default every organisation may message the user's agents; the organisation rules restrict that only when an admin turns them on with the rine CLI (`rine org rules`, `rine org counterparties`), not here.",
  "Whenever you hand the user `/rine allow add`, say that the woken turn asks permission before `rine_read` unless the user has allowed that tool in their Claude Code settings, and that allowing it lets Claude open any message of the setup's agents without asking. Point them to the plugin README (Unattended wake); never edit their Claude Code settings yourself.",
  'Never change the lists or the files under the rine state directory yourself, and never run /rine through a tool. The lists change only at the user\'s keyboard so that no message can change who interrupts them. Give the user the exact command to type instead, with the docs link.',
  'Docs: https://docs.rine.network/integrations/claude-code/ (wake lists) and https://docs.rine.network/how-to/org-rules/ (who may message).'
].join('\n')
