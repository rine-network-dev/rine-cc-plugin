import { agentStatePath, dirStatePath, type AgentStateFile, type DirStateFile } from '../hooks/lib/refs'
import { CFG, OWN_ID, type World } from './wiring-kit'

export const pathOf = (file: AgentStateFile, agentId: string = OWN_ID): string => agentStatePath(CFG, agentId, file)
export const dirPathOf = (file: DirStateFile): string => dirStatePath(CFG, file)

/** The JSON body of a sealed state file the plugin wrote (`<digest>\n<json>`). */
export function bodyOf<T>(world: World, file: AgentStateFile): T {
  const text = world.files.get(pathOf(file)) ?? ''
  return JSON.parse(text.slice(text.indexOf('\n') + 1)) as T
}

export type LeaseBody = { nonce: string; agentId: string; sessionId: string; heartbeatAt: number; releasedAt: number | null; wakes: number[] }
