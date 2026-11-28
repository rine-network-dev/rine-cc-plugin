import type { RealPath } from '../lib/guard-paths'
import type { Flag, FlagName } from './host'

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
