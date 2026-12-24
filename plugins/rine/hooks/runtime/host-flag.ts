import type { RealPath } from '../lib/guard-paths'
import { sandboxInSettings } from '../lib/sandbox-notice'
import type { Flag, FlagName, Host } from './host'

type Store = { get: (key: string) => Promise<unknown>; set: (key: string, value: unknown) => Promise<void> }

/**
 * A switch kept in the host store under the config dir's real path, so a model that rewrites a file in the dir cannot
 * clear it. The store key is built here and nowhere else.
 */
export const flagIn =
  (store: Store, realPath: RealPath) =>
  (name: FlagName, dir: string): Flag => {
    const key = async (): Promise<string> => `${name}:${(await realPath(dir)) ?? dir}`
    return {
      isOn: async () => (await store.get(await key())) === true,
      set: async (isOn) => store.set(await key(), isOn)
    }
  }

/** The session-start sandbox notice's facts: the host's settings as read, and the state the last session saw, kept in the host store once per install. */
export const sandboxIn = (store: Store, settings: () => Promise<unknown>): NonNullable<Host['sandbox']> => ({
  state: () => sandboxInSettings(settings),
  seen: { load: () => store.get('sandbox-seen'), save: (seen) => store.set('sandbox-seen', seen) }
})

/** The host's digest lists (what a note already said), kept in the host store as arrays of strings; anything else stored under the key reads as empty. */
export const digestsIn = (store: Store): Pick<Host, 'loadDigests' | 'saveDigests'> => ({
  loadDigests: async (key) => {
    const kept = await store.get(key)
    return Array.isArray(kept) ? kept.filter((one): one is string => typeof one === 'string') : []
  },
  saveDigests: (key, digests) => store.set(key, [...digests])
})
