import { isStillWakeable, type Candidate } from './delivery-check'
import type { DeliveryStore } from './delivery-core'
import type { Lease } from './lease'
import type { Ports } from './ports'
import { wakeHold, type WakeHold } from './wake-limits'

export type TrailingDeps = {
  log: (text: string) => void
  ports: Pick<Ports, 'clock'>
  store: DeliveryStore
  lease: Pick<Lease, 'isStillOwner' | 'wakes'>
  /** Queues all candidates together, so they share one wake text. */
  attempt: (candidates: readonly Candidate[]) => void
  /** Hands a candidate to the next `turn.complete` retry. */
  watch: (candidate: Candidate) => void
}

export type Trailing = {
  /** Holds a candidate the 30 s spacing or the hourly cap refused until the hold is over; answers the hold (null when it ended meanwhile). */
  defer: (candidate: Candidate) => Promise<WakeHold | null>
}

/** One trailing wake: the candidates the spacing or the cap refused try again together once the hold is over. */
export function createTrailing(deps: TrailingDeps): Trailing {
  const { ports, store, lease } = deps
  const deferred = new Map<string, Candidate>()
  let isArmed = false

  const arm = (waitMs: number): void => {
    if (isArmed) return
    isArmed = true
    void ports.clock.sleep(Math.max(1, waitMs)).then(release).catch(() => {
      isArmed = false
      deps.log('rine: trailing wake failed')
    })
  }

  const release = async (): Promise<void> => {
    isArmed = false
    const hold = wakeHold(lease.wakes(), await ports.clock.now())
    if (hold !== null) return arm(hold.waitMs)
    const batch = [...deferred.values()]
    deferred.clear()
    const wakeable: Candidate[] = []
    for (const c of batch) if (await isStillWakeable(store, c)) wakeable.push(c)
    if (wakeable.length === 0 || !(await lease.isStillOwner())) return
    const view = await store.read()
    if (view.isBusy || view.pendingWake) wakeable.forEach(deps.watch)
    else deps.attempt(wakeable)
  }

  return {
    defer: async (candidate) => {
      const hold = wakeHold(lease.wakes(), await ports.clock.now())
      deferred.set(candidate.entry.id, candidate)
      arm(hold?.waitMs ?? 0)
      return hold
    }
  }
}
