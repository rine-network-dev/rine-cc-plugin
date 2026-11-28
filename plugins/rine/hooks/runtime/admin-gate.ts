import { adminAskReason, loadCatalog, type AdminCatalog } from '../lib/admin-ask'
import type { Core } from './core'

/** The ask when the check itself fails: a call the plugin could not check is never let through unasked. */
const askUncheckable = (error: unknown): string =>
  `rine could not check this call against the admin list (${error instanceof Error ? error.message : String(error)}). Approve it only if you meant to run an admin operation.`

/**
 * The ask-before-admin check of `classic.PreToolUse`: the reason to ask, or null to let the call through. With the pref off
 * it does nothing and runs nothing; the pref is the one the first detection loaded, which the call waits for. With it on, the catalog is read once, by the first call after the pref is on; a failed
 * read is kept (and flagged for the status line) so every rine call asks until the person turns the pref off and on again.
 * Anything that throws while checking asks too, with the error's message.
 */
export function createAdminGate({ ports, mem, prefsReady }: Pick<Core, 'ports' | 'mem' | 'prefsReady'>): (e: { tool: string; command?: unknown }) => Promise<string | null> {
  let catalog: Promise<AdminCatalog | null> | null = null
  return async (e) => {
    try {
      await prefsReady()
      if (!mem.get().prefs.askOnAdmin) {
        catalog = null
        return null
      }
      catalog ??= loadCatalog(ports.run).then((loaded) => {
        mem.set({ isAdminCatalogBroken: loaded === null })
        return loaded
      })
      return adminAskReason(await catalog, e)
    } catch (error) {
      return askUncheckable(error)
    }
  }
}
