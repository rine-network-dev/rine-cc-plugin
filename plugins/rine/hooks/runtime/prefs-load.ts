import type { RinePrefs } from '../../types/index'
import { readPrefs } from '../lib/prefs'
import type { Core } from './core'

type PrefsCore = Pick<Core, 'host' | 'ports' | 'mem'>

/** `prefs.json` of the dir as the session works from it: an absent or rewritten file never turns ask-admin off, and a file that turns it on is recorded. */
export async function loadPrefs(core: PrefsCore, dir: string): Promise<RinePrefs> {
  const read = await readPrefs(core.ports, dir, core.mem.get().prefs)
  const latch = core.host.flag('ask-admin', dir)
  const isRecorded = await latch.isOn()
  if (read.askOnAdmin && !isRecorded) await latch.set(true)
  return isRecorded || read.askOnAdmin ? { ...read, askOnAdmin: true } : read
}

/** Takes in a prefs change another session (or the person's editor) made; an unchanged value writes nothing. */
export async function refreshPrefs(core: PrefsCore, dir: string): Promise<void> {
  const prefs = await loadPrefs(core, dir)
  if (JSON.stringify(prefs) !== JSON.stringify(core.mem.get().prefs)) core.mem.set({ prefs })
}
