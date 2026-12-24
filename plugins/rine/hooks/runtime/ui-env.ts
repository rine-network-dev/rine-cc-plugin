import { confirmLists, readLists, updateLists } from '../lib/lists'
import { hasLegacyPause, updatePrefs } from '../lib/prefs'
import { CLAUDE_WORDS } from '../lib/host-words'
import { consentPathOf } from '../lib/post-consent'
import { grantConsent } from '../lib/post-grant'
import { createReader, loadPreview } from '../lib/preview'
import type { UiEnv } from '../ui/pane-actions'
import type { Session } from './session'

/** What the band, pane and /rine reach beyond `$.state`, over the live session. Before the mode is ready each edit reports `failed`. */
export function createUiEnv(session: Session): UiEnv {
  const { ports, mem, host } = session.core
  const reader = createReader(ports.run)
  const dir = (): string => mem.get().identity.configDir

  return {
    now: () => ports.clock.now(),
    handOff: async (ids) => {
      const live = session.core.live()
      if (live === null) return { status: 'empty' }
      const result = await live.delivery.handOff(ids)
      if (result.status === 'submitted' || result.status === 'queued') await session.ask('handed', ids)
      return result
    },
    markRead: session.markRead,
    loadPreview: async (id) => {
      await loadPreview(reader, host.setPreview, id, dir())
    },
    editPrefs: async (edit) => {
      if (dir() === '') return 'failed'
      const latch = host.flag('ask-admin', dir())
      const isLatched = await latch.isOn()
      const done = await updatePrefs(ports, dir(), (stored) => edit(isLatched ? { ...stored, askOnAdmin: true } : stored), mem.get().prefs)
      if (done.status === 'ok') {
        mem.set({ prefs: done.value })
        await latch.set(done.value.askOnAdmin)
      }
      return done.status
    },
    editLists: async (edit) => {
      const live = session.core.live()
      if (live === null) return 'failed'
      const done = await updateLists(ports, live.trust, dir(), live.agentId, edit, mem.get().lists)
      if (done.status !== 'ok') return done.status
      const view = await readLists(ports, live.trust, dir(), live.agentId, mem.get().lists)
      mem.set({ lists: view })
      return view.isTrusted ? 'ok' : 'untrusted'
    },
    confirmLists: async () => {
      const live = session.core.live()
      const view = live === null ? null : await confirmLists(ports, live.trust, dir(), live.agentId)
      if (view !== null) mem.set({ lists: view })
      return view !== null
    },
    hasLegacyPause: () => hasLegacyPause(ports, dir()),
    reconnect: async () => session.reconnect(),
    takeover: session.takeover,
    grantPostConsent: async (spec) => {
      const live = session.core.live()
      if (live === null) return 'rine is not connected yet: try again once the inbox shows.'
      const where = { anchor: { store: live.consentTrust }, consentPath: consentPathOf(dir(), live.agentId), consentLine: (host.words ?? CLAUDE_WORDS).consentLine }
      return (await grantConsent({ ports, ...where, rineDir: dir(), agentId: live.agentId }, spec)).text
    }
  }
}

/** The env the UI registers at load, before any event has built the runtime; each call reaches the runtime built since. */
export function delegateUi(current: () => UiEnv | null): UiEnv {
  const ui = (): UiEnv => {
    const env = current()
    if (env === null) throw new Error('rine: the inbox is not ready yet')
    return env
  }
  return {
    now: () => ui().now(),
    handOff: (ids) => ui().handOff(ids),
    markRead: (ids) => ui().markRead(ids),
    loadPreview: (id) => ui().loadPreview(id),
    editPrefs: (edit) => ui().editPrefs(edit),
    editLists: (edit) => ui().editLists(edit),
    confirmLists: () => ui().confirmLists(),
    hasLegacyPause: () => ui().hasLegacyPause(),
    reconnect: () => ui().reconnect(),
    takeover: () => ui().takeover(),
    grantPostConsent: (spec) => ui().grantPostConsent(spec)
  }
}
