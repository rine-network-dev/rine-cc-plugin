import type { Register } from 'claude-code'
import { ASKED_TOOLS } from './lib/admin-ask'

/**
 * The ask-before-admin hook: a rine admin command or tool asks the person first when `/rine ask-admin` is on. `askAdmin`
 * answers the reason to ask, or null; before the runtime exists no preference is loaded, so null.
 */
export const registerAdmin = (on: Parameters<Register>[0], askAdmin: (e: { tool: string; command?: unknown }) => Promise<string | null>): void => {
  on('classic.PreToolUse', { tool: ASKED_TOOLS }, async (_$, e, next) => {
    const reason = await askAdmin(e)
    return reason === null ? next(e) : { ask: reason }
  })
}
