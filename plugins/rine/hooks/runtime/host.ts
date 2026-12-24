import type { PluginState } from 'claude-code'
import type { LauncherDeny } from '../lib/guard-launch'
import type { RealPath } from '../lib/guard-paths'
import type { HostConfigVariable } from '../lib/guard-spell'
import type { HostWords } from '../lib/host-words'
import type { Backend } from '../lib/ports'
import type { SandboxState, SeenStore } from '../lib/sandbox-notice'
import type { PreviewSetter } from '../lib/preview'
import type { SpawnStream } from '../lib/supervisor-run'

export type Published = Partial<PluginState['rine']>
export type Recalled = Pick<Published, 'entries' | 'mirrorSince' | 'leaseNonce' | 'permissionMode'>
export type EnvName = 'rineConfigDir' | 'home' | 'hostConfigDir' | 'ownerDir' | 'projectDir'
export type Cancel = () => void
/** The switches the host store keeps for one config dir. */
export type FlagName = 'ask-admin'
export type Flag = { isOn: () => Promise<boolean>; set: (isOn: boolean) => Promise<void> }

/** Everything the runtime takes from the engine, as plain functions: `register.tsx` is the only file that holds `$`. */
export type Host = {
  backend: Backend
  /** Matches a rine tool call of the host's own MCP entry; group 1 is the tool's name (`rine_read`). */
  toolPattern: RegExp
  /** What the guard keeps from every tool, named below `env('hostConfigDir')`: the host's plugin store, hook trust and settings. */
  guardedBelowConfigDir: readonly string[]
  /** The variable `env('hostConfigDir')` is read from, which the guard fills in where a shell word spells it. */
  configDirVariable: HostConfigVariable
  /** Where the person changes the managed files, as the guard's refusal names it (`/rine` in Claude Code). */
  managedFrom: string
  /** The launchers the guard refuses in the model's shell (Codex denies `codex` itself); unset denies none. */
  deniedLaunchers?: LauncherDeny
  /** The host's sandbox as the session-start notice reads it, and where the state the last session saw is kept; unset shows no notice from here (Codex shows its own). */
  sandbox?: { state: () => Promise<SandboxState>; seen: SeenStore }
  /** The entry points the model text names (`/rine-setup`, ...); unset reads as Claude Code's. */
  words?: HostWords
  env: (name: EnvName) => Promise<string | undefined>
  publish: (patch: Published) => Promise<void>
  /** What `$.state` kept across a reload of this module. */
  recall: () => Promise<Recalled>
  setPreview: PreviewSetter
  realPath: RealPath
  /** The `$.store` digests of a lists-trust key. */
  loadDigests: (key: string) => Promise<readonly string[]>
  saveDigests: (key: string, digests: readonly string[]) => Promise<void>
  /** A switch kept in the host store, outside every project tree, keyed by the config dir's real path. */
  flag: (name: FlagName, dir: string) => Flag
  spawn: (argv: readonly string[], env: Record<string, string>) => SpawnStream
  every: (ms: number, fn: () => void) => Cancel
  after: (ms: number, fn: () => void) => Cancel
  status: (text: string | undefined) => void
  sessionId: () => Promise<string>
}

export type StartInfo = { cwd: string; isInteractive: boolean }
