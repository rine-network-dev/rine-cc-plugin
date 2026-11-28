import type { Ports } from './ports'
import { AGENT_STATE_FILES, agentStatePath, stateDir, type AgentStateFile } from './refs'

/** What moves: the lease is ephemeral (the next session writes its own), so the old one stays where it is. */
const MOVED_FILES = ['ledger', 'lists', 'requests'] as const satisfies readonly AgentStateFile[]

/**
 * Before agents had folders of their own, ledger, lists and requests lived once per config dir. The first agent to
 * boot in the dir takes each into its folder, so the person's allow and deny lists and the unread ledger survive and a
 * second agent finds nothing to take. A file already in the folder is never overwritten.
 */
export async function migrateLegacyState(
  ports: Pick<Ports, 'fs'>,
  rineDir: string,
  agentId: string,
  log: (text: string) => void
): Promise<void> {
  for (const file of MOVED_FILES) {
    const target = agentStatePath(rineDir, agentId, file)
    const legacy = `${stateDir(rineDir)}/${AGENT_STATE_FILES[file]}`
    try {
      if (await ports.fs.exists(target)) continue
      if (!(await ports.fs.exists(legacy))) continue
      await ports.fs.rename(legacy, target)
      log(`rine: state ${AGENT_STATE_FILES[file]} moved into the agent's folder`)
    } catch {
      // A folder that cannot be written keeps the session read-only: there is nothing to move into.
    }
  }
}
