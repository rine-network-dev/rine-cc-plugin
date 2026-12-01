export const MCP_SERVER = 'plugin:rine:rine'
export const TOOL_PATTERN = /^mcp__plugin_rine_rine__(rine_[a-z_]+)$/
/** A rine tool of any MCP entry, the plugin's own or a standalone one (`mcp__rine__rine_*`): only for checks that end in a prompt or a stricter rule. */
export const ANY_ENTRY_TOOL_PATTERN = /^mcp__[A-Za-z0-9_-]+?__(rine_[a-z_]+)$/

/** What one agent keeps: its stream lease, its message ledger, its allow and deny lists, and the requests non-owners file. */
export const AGENT_STATE_FILES = {
  lease: 'lease.json',
  ledger: 'ledger.json',
  lists: 'lists.json',
  requests: 'requests.json',
} as const

/** What every session in a folder shares: the person's prefs and the writability probe. */
export const DIR_STATE_FILES = {
  prefs: 'prefs.json',
  probe: '.probe',
} as const

export type AgentStateFile = keyof typeof AGENT_STATE_FILES
export type DirStateFile = keyof typeof DIR_STATE_FILES

const AGENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** An agent id as the server issues it: the only shape that may become a path segment. */
export function isAgentId(value: unknown): value is string {
  return typeof value === 'string' && AGENT_ID.test(value)
}

/** The guard root: it covers the shared files and every agent's folder. */
export function stateDir(rineDir: string): string {
  return `${rineDir}/state/cc`
}

export function dirStatePath(rineDir: string, file: DirStateFile): string {
  return `${stateDir(rineDir)}/${DIR_STATE_FILES[file]}`
}

export function agentStatePath(rineDir: string, agentId: string, file: AgentStateFile): string {
  if (!isAgentId(agentId)) throw new Error('rine: not an agent id')
  return `${stateDir(rineDir)}/agents/${agentId}/${AGENT_STATE_FILES[file]}`
}
