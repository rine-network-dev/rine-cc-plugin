import type { UiEnv } from '../ui/pane-actions'
import type { CompleteEvent, StepEvent, TurnEvent } from '../lib/delivery-wake'
import { checkToolCall, type GuardInput, type GuardVerdict } from '../lib/guard'
import { hasChoice } from '../lib/identity-text'
import { readToolTarget } from '../lib/ledger'
import { composeSection } from '../lib/model-text'
import { nonEmpty } from '../lib/narrow'
import { ownerHints } from '../lib/owner-hint'
import { permissionModeFrom, type PromptEvent } from '../lib/mode'
import { isMuted } from '../lib/prefs'
import type { Host, StartInfo } from './host'
import { createAdminGate } from './admin-gate'
import { createMemory, initialMem, OFF_STREAM } from './memory'
import { createSession, type Session } from './session'
import { createUiEnv } from './ui-env'

export type Runtime = {
  ui: UiEnv
  /** Records the session's facts and boots; later calls only retry what is missing. */
  start: (info: StartInfo) => void
  ensure: () => void
  /** The config dir the session resolved at boot: empty until detection has finished, and never moved by a later `cd`. */
  configDir: () => string
  /** `session.end`: `clear` and `resume` change nothing. */
  end: (reason: string) => Promise<void>
  /** The `rine:` section of the system prompt, or null until the mode is known. */
  compose: () => Promise<string | null>
  turnStart: (event: TurnEvent) => Promise<void>
  turnStep: (event: StepEvent) => void
  turnComplete: (event: CompleteEvent) => Promise<void>
  /** Records the mode of a main-loop prompt. */
  prompt: (event: PromptEvent) => void
  /** The verdict on one write-class tool call. */
  guard: (input: GuardInput) => Promise<GuardVerdict>
  /** Why a rine command or tool asks the person first (the opt-in ask-admin pref), or null. */
  askAdmin: (input: GuardInput) => Promise<string | null>
  /** Marks the entry a successful `rine_read` call named. */
  readMarked: (tool: string, input: Record<string, unknown>) => Promise<void>
}

/** A fresh module resets the volatile state before anything runs. */
export function createRuntime(host: Host): Runtime {
  const mem = createMemory(initialMem(), host.publish, host.backend.log)
  mem.set({ stream: OFF_STREAM, isOwner: false, pendingWake: false })
  const session: Session = createSession(host, mem)
  const { ports } = session.core
  const delivery = () => session.core.live()?.delivery
  const askAdmin = createAdminGate(session.core)
  let cwd: string | undefined

  return {
    ui: createUiEnv(session),
    start: (info) => {
      cwd = info.cwd
      session.start(info)
    },
    ensure: session.ensure,
    configDir: () => mem.get().identity.configDir,
    end: async (reason) => {
      if (reason !== 'clear' && reason !== 'resume') await session.stop()
    },
    compose: async () => {
      const m = mem.get()
      if (m.isDetecting || !m.isDetected) return null
      return composeSection({
        mode: m.mode,
        handle: m.identity.handle,
        source: m.identity.source,
        copiedFrom: m.identity.copiedFrom,
        hasChoice: hasChoice(m.identity),
        isPreview: m.prefs.isPreview,
        isMuted: isMuted(m.prefs, await ports.clock.now(), m.isLegacyPaused),
        cliVersion: m.identity.cliVersion,
        isBelowFloor: m.identity.isBelowFloor,
        issue: m.identity.issue
      })
    },
    turnStart: async (event) => delivery()?.turnStart(event),
    turnStep: (event) => delivery()?.turnStep(event),
    turnComplete: async (event) => delivery()?.turnComplete(event),
    prompt: (event) => {
      const next = permissionModeFrom(event, mem.get().permissionMode)
      if (next !== mem.get().permissionMode) mem.set({ permissionMode: next })
    },
    guard: async (input) => {
      const home = await host.env('home')
      const explicit = nonEmpty(await host.env('rineConfigDir'))
      const rineDirs = [...new Set([explicit, nonEmpty(mem.get().identity.configDir)].filter((dir): dir is string => dir !== null))]
      const [claudeConfigDir, ownerDir] = [await host.env('claudeConfigDir'), await host.env('ownerDir')]
      const hints = await ownerHints(ports.fs, rineDirs)
      return checkToolCall(host.realPath, { rineDirs, claudeConfigDir, home, ownerDir, ownerHints: hints, cwd: cwd ?? nonEmpty(await host.env('projectDir')) ?? undefined }, input)
    },
    askAdmin,
    readMarked: async (tool, input) => {
      const id = readToolTarget(tool, input)
      if (id !== null) await session.markRead([id])
    }
  }
}
