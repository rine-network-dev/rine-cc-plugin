import type { Ports } from './ports'
import { safeLine } from './sanitize'

type FileIo = Pick<Ports, 'fs' | 'clock'>

/** How often a post tries to claim the consent file while another post spends from it, and how long it waits between tries. */
const CLAIM_TRIES = 5
const CLAIM_WAIT_MS = 100
/** A claim older than this was left by a post that stopped part-way: a spend takes well under a second, and a hook is stopped after ten. */
const ABANDONED_MS = 30_000
const CLAIM_MARK = '.claim-'

/** The name a post claims the consent file under: the file's own, the time of the claim, and a part only this post knows. */
export const claimPathOf = (path: string, now: number): string => `${path}${CLAIM_MARK}${now}-${crypto.randomUUID()}`

/** Moves the consent file to the claim's name; of posts claiming at once exactly one moves it. False when it stays away. */
export async function claim(ports: FileIo, path: string, claimed: string): Promise<boolean> {
  for (let attempt = 0; attempt < CLAIM_TRIES; attempt++) {
    try {
      await ports.fs.rename(path, claimed)
      return true
    } catch {
      await ports.clock.sleep(CLAIM_WAIT_MS)
    }
  }
  return false
}

/** The time a claim's name holds. */
const claimedAt = (name: string, prefix: string): number => Number(name.slice(prefix.length).split('-')[0])

/** Only a name `claimPathOf` makes is ever named to the person, so nothing planted in the folder reaches the command they copy. */
const CLAIM_TAIL = /^\d+-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * What the person may run to bring back a consent file a post claimed and never moved back (the process stopped between the two), so every post
 * reads no consent; empty when the file is in its place or no claim is old enough to be abandoned. The newest such claim is the latest consent. It is
 * offered, not prescribed: the file may be gone because the person removed it, and the move brings back the consent as it stood when that post began.
 */
export async function strandedNote(ports: FileIo, path: string, now: number): Promise<string> {
  if (await ports.fs.exists(path)) return ''
  const cut = path.lastIndexOf('/')
  const prefix = `${path.slice(cut + 1)}${CLAIM_MARK}`
  const names = (await ports.fs.list(path.slice(0, cut))).filter(
    (name) => name.startsWith(prefix) && CLAIM_TAIL.test(name.slice(prefix.length)) && claimedAt(name, prefix) <= now - ABANDONED_MS
  )
  const newest = names.sort((a, b) => claimedAt(b, prefix) - claimedAt(a, prefix))[0]
  if (newest === undefined) return ''
  const from = safeLine(`${path.slice(0, cut + 1)}${newest}`, 400)
  return (
    ` This agent's consent file is missing and a post that stopped part-way left an earlier copy set aside. If the person did not withdraw it on purpose,` +
    ` they can restore that copy, the consent as it stood when that post began, by running in a terminal: mv '${from}' '${safeLine(path, 400)}'`
  )
}
