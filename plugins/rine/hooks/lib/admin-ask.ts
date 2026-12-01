import { GUARDED_SHELL_TOOLS, isShellTool } from './guard'
import { isRecord, nonEmpty } from './narrow'
import type { Ports } from './ports'
import { ANY_ENTRY_TOOL_PATTERN } from './refs'
import { safeLine } from './sanitize'
import { isRineWord, segments, unquoted } from './shell-words'

/** The tools the ask hook looks at: every shell tool and every rine tool of the plugin's MCP server or a standalone rine entry. */
export const ASKED_TOOLS = new RegExp(`^(?:${GUARDED_SHELL_TOOLS.join('|')})$|${ANY_ENTRY_TOOL_PATTERN.source}`)

/** The tier whose operations run without asking; every other tier (admin, reader, and any a newer CLI adds) asks. */
const AGENT_TIER = 'agent'

/** A `rine` command path from the catalog, and whether it asks. */
type CatalogCommand = { words: readonly string[]; isGated: boolean }

/** What `rine --json catalog` says about the CLI paths and the MCP tool names. */
export type AdminCatalog = { commands: readonly CatalogCommand[]; gatedTools: ReadonlySet<string> }

const GLOBAL_FLAGS_WITH_VALUE = new Set(['--profile', '--as'])
const GLOBAL_FLAGS = new Set(['--json'])
/** Any naming of the CLI anywhere in a line (a path segment, a list item), so a line that hides how it runs it can be told from one that never names it. */
const MENTIONS_RINE = /(?<![\w.-])rine(?![\w.-])|@rine-network\/cli|rine-cli/
export const ASK_CATALOG_FAILED = 'rine: the command catalog could not be read, so every rine command and tool asks first (/rine ask-admin off stops this).'
export const ASK_UNREADABLE = 'rine: this line runs rine in a form that cannot be read, so it asks first (/rine ask-admin off stops this).'
const askReason = (what: string): string => `rine: ${what} is an admin operation, so it asks first (/rine ask-admin off stops this).`

function operationOf(value: unknown): { commands: CatalogCommand[]; tool: string | null } | null {
  if (!isRecord(value) || typeof value.tier !== 'string' || !Array.isArray(value.cli_aliases)) return null
  const isGated = value.tier !== AGENT_TIER
  const paths = [value.cli, ...value.cli_aliases].filter((path): path is string => typeof path === 'string' && path !== '')
  return { commands: paths.map((path) => ({ words: path.split(' '), isGated })), tool: isGated ? nonEmpty(value.mcp) : null }
}

/** Null when the text is not a catalog: any operation that cannot be read spoils it, since a gap would let a command through. */
export function parseCatalog(text: string): AdminCatalog | null {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(value) || !Array.isArray(value.operations)) return null
  const commands: CatalogCommand[] = []
  const gatedTools = new Set<string>()
  for (const raw of value.operations) {
    const operation = operationOf(raw)
    if (operation === null) return null
    commands.push(...operation.commands)
    if (operation.tool !== null) gatedTools.add(operation.tool)
  }
  return commands.length === 0 ? null : { commands, gatedTools }
}

/** `rine --json catalog`: offline, so the same answer wherever the session runs. Null when it fails or answers something else. */
export async function loadCatalog(run: Ports['run']): Promise<AdminCatalog | null> {
  try {
    const result = await run(['rine', '--json', 'catalog'], { timeoutMs: 5000 })
    return result.exitCode === 0 ? parseCatalog(result.stdout) : null
  } catch {
    return null
  }
}

/** The words after a `rine` word, less the global flags (`--json`, `--profile <x>`, `--as <x>`) and any other flag. */
function subcommandWords(after: readonly string[]): string[] {
  const words: string[] = []
  for (let i = 0; i < after.length; i++) {
    const word = after[i] ?? ''
    if (GLOBAL_FLAGS_WITH_VALUE.has(word)) i++
    else if (!word.startsWith('-') && !GLOBAL_FLAGS.has(word)) words.push(word)
  }
  return words
}

/** The longest catalog path the words begin with. */
function longestPath(catalog: AdminCatalog, words: readonly string[]): CatalogCommand | undefined {
  const matches = catalog.commands.filter((command) => command.words.every((word, i) => words[i] === word))
  return matches.reduce<CatalogCommand | undefined>((best, one) => (best === undefined || one.words.length > best.words.length ? one : best), undefined)
}

const isVariable = (word: string | undefined): boolean => word?.startsWith('$') === true
const feeds = (words: readonly string[]): boolean => words.includes('xargs') || words.includes('eval')

/** A command that names no `rine` word, yet runs one the line mentions: a variable leads it, or `xargs` or `eval` runs one. */
const isIndirect = (words: readonly string[]): boolean => isVariable(words[0]) || (feeds(words) && words.some(isVariable))

/**
 * Why the call asks first, or null when it runs as before. A null catalog is a failed read: every rine command and
 * tool asks. A shell line asks when any of its `rine` invocations is an admin path, not only the first, or when it runs rine in a form that cannot be read.
 */
export function adminAskReason(catalog: AdminCatalog | null, e: { tool: string; command?: unknown }): string | null {
  const tool = ANY_ENTRY_TOOL_PATTERN.exec(e.tool)?.[1]
  if (tool !== undefined) {
    if (catalog === null) return ASK_CATALOG_FAILED
    return catalog.gatedTools.has(tool) ? askReason(tool) : null
  }
  if (!isShellTool(e.tool) || typeof e.command !== 'string') return null
  const lines = segments(e.command)
  const isMentioned = MENTIONS_RINE.test(unquoted(e.command))
  for (const words of lines) {
    const at = words.findIndex(isRineWord)
    if (at < 0 && !(isMentioned && isIndirect(words))) continue
    if (catalog === null) return ASK_CATALOG_FAILED
    const after = words.slice(at + 1)
    if (at < 0 || isVariable(after[0]) || words.includes('xargs')) return ASK_UNREADABLE
    const hit = longestPath(catalog, subcommandWords(after))
    if (hit?.isGated === true) return askReason(`rine ${safeLine(hit.words.join(' '), 40)}`)
  }
  return null
}
