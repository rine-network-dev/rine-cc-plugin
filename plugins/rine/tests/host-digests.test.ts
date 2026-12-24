import { test, expect } from 'claude-code/testing'
import { digestsIn } from '../hooks/runtime/host-flag'

const memory = (start: Record<string, unknown> = {}) => {
  const kept = new Map(Object.entries(start))
  return { kept, store: { get: async (key: string) => kept.get(key), set: async (key: string, value: unknown) => void kept.set(key, value) } }
}

test('test_loadDigests_mixedStoredValue_keepsOnlyStrings', async () => {
  const { store } = memory({ k: ['a', 3, null, 'b'] })
  expect(await digestsIn(store).loadDigests('k')).toEqual(['a', 'b'])
})

test('test_loadDigests_nothingOrNotAnArray_readsEmpty', async () => {
  const { store } = memory({ bad: 'text' })
  expect(await digestsIn(store).loadDigests('missing')).toEqual([])
  expect(await digestsIn(store).loadDigests('bad')).toEqual([])
})

test('test_saveDigests_thenLoad_roundTripsACopy', async () => {
  const { store, kept } = memory()
  const given = ['x', 'y']
  await digestsIn(store).saveDigests('k', given)
  given.push('z')
  expect(kept.get('k')).toEqual(['x', 'y'])
  expect(await digestsIn(store).loadDigests('k')).toEqual(['x', 'y'])
})
