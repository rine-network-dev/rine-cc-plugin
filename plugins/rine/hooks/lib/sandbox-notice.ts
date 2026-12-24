import { isRecord } from './narrow'

/** What a host tells the plugin of its shell sandbox at session start; `unknown` when it tells nothing. */
export type SandboxState = 'on' | 'off' | 'unknown'

/** The state the plugin remembers between sessions; an unknown state is remembered as off. */
type Seen = 'on' | 'off'

/** Where the remembered state is kept, outside every project tree: anything but `on` or `off` read back counts as nothing seen yet. */
export type SeenStore = { load: () => Promise<unknown>; save: (seen: Seen) => Promise<void> }

/** The host's name in the notice and how its own sandbox is turned on. */
export type SandboxWords = { host: string; turnOn: string }

const ORG_RULES = 'https://docs.rine.network/how-to/org-rules/'

function noticeText(state: Exclude<SandboxState, 'on'>, words: SandboxWords): string {
  const opening =
    state === 'off'
      ? `rine: ${words.host}'s sandbox is off or lets commands run outside it, so the group-post consent check is advisory: a determined model could get around it.`
      : `rine: the plugin cannot tell whether ${words.host}'s sandbox is on. While it is off, the group-post consent check is advisory: a determined model could get around it.`
  return `${opening} To harden this agent: ${words.turnOn}, or run the agent as a separate OS user or in a container. For a limit the server enforces, set rine org rules from a machine with no agents: ${ORG_RULES}`
}

/**
 * The notice to show the person at session start, or null. It shows once per install while the sandbox is not known to be on, and again only after a
 * session that saw it on: the state is remembered each time. A store that cannot be written shows the notice again next session, the safe side.
 */
export async function sandboxNoticeOf(state: SandboxState, store: SeenStore, words: SandboxWords): Promise<string | null> {
  const last = await store.load()
  const seen: Seen = state === 'on' ? 'on' : 'off'
  if (last !== seen) await store.save(seen).catch(() => undefined)
  return state === 'on' || last === 'off' ? null : noticeText(state, words)
}

/** No command is set to run outside the sandbox: `excludedCommands` absent or an empty list. */
const excludesNothing = (excluded: unknown): boolean => excluded === undefined || (Array.isArray(excluded) && excluded.length === 0)

/**
 * Claude Code's sandbox as its merged settings hold it. On only as the Hardened Profile sets it: enabled, a missing sandbox runtime refused
 * (`failIfUnavailable`), no command re-run outside it (`allowUnsandboxedCommands` false; Claude Code defaults it to true) and no
 * `excludedCommands`. Anything else read is off, and a read that fails is unknown.
 */
export async function sandboxInSettings(read: () => Promise<unknown>): Promise<SandboxState> {
  try {
    const settings = await read()
    const sandbox = isRecord(settings) ? settings.sandbox : undefined
    return isRecord(sandbox) &&
      sandbox.enabled === true &&
      sandbox.failIfUnavailable === true &&
      sandbox.allowUnsandboxedCommands === false &&
      excludesNothing(sandbox.excludedCommands)
      ? 'on'
      : 'off'
  } catch {
    return 'unknown'
  }
}
