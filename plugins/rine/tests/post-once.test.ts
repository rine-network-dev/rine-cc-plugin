import { expect, test } from 'claude-code/testing'
import { digestHex, seal } from '../hooks/lib/envelope'
import { CLAUDE_WORDS } from '../hooks/lib/host-words'
import { consentPathOf, NO_CONSENT, withGroup, withOnce } from '../hooks/lib/post-consent'
import { postConsentReason, type PostEnv } from '../hooks/lib/post-gate'
import { createKit, type Kit } from './kit'
import { GROUP_HANDLE, GROUP_ID } from './groups-kit'
import { tick } from './tick'

const OWN_ID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const RINE_DIR = '/home/u/proj/.rine'
const PATH = consentPathOf(RINE_DIR, OWN_ID)
const POST = { tool: 'mcp__plugin_rine_rine__rine_send', to: GROUP_HANDLE }
/** A sealer-only anchor, as Codex's (its keyed MAC is tested with Codex; the spend does not depend on which sealer). */
const SEALER = digestHex

const claimsOf = (kit: Kit): string[] => [...kit.fs.files.keys()].filter((path) => path.startsWith(`${PATH}.claim-`))

/** Lets a started post run until it has claimed the consent file; it then waits on the clock for its read-back. */
async function untilClaimed(kit: Kit): Promise<void> {
  for (let i = 0; i < 200 && claimsOf(kit).length === 0; i++) await tick()
  expect(claimsOf(kit)).toHaveLength(1)
}

/** A kit whose consent file holds one live one-post entry for the group, and the gate's env over it (a sealer-only anchor, as in Codex). */
async function onceWorld(): Promise<{ kit: Kit; env: PostEnv }> {
  const kit = createKit()
  await kit.fs.write(PATH, await seal(JSON.stringify(withOnce(NO_CONSENT, { id: GROUP_ID, handle: GROUP_HANDLE }, await kit.clock.now())), SEALER))
  const facts = async () => ({ id: GROUP_ID, handle: GROUP_HANDLE, isOpen: true, digest: null })
  return { kit, env: { ports: kit.ports, agent: { agentId: OWN_ID, handle: null }, anchor: { sealer: SEALER }, consentPath: PATH, words: CLAUDE_WORDS, facts } }
}

test('test_onceEntry_twoPostsAtOnce_exactlyOnePasses', async () => {
  const { kit, env } = await onceWorld()
  const answers = await kit.clock.settle(Promise.all([postConsentReason(env, POST), postConsentReason(env, POST)]))
  expect(answers.filter((answer) => answer === null)).toHaveLength(1)
  expect((await kit.clock.settle(postConsentReason(env, POST)))?.reason).toContain(GROUP_HANDLE)
  expect([...kit.fs.files.keys()].filter((path) => path.startsWith(PATH))).toEqual([PATH])
})

test('test_onceEntry_personWritesWhileThePostSpends_theirWriteStands', async () => {
  const { kit, env } = await onceWorld()
  const theirs = await seal(JSON.stringify(withGroup(NO_CONSENT, { id: GROUP_ID, handle: GROUP_HANDLE, isOpen: false, digest: null }, true)), SEALER)
  const post = postConsentReason(env, POST)
  await untilClaimed(kit)
  await kit.fs.write(PATH, theirs)
  expect(await kit.clock.settle(post)).toBeNull()
  expect(kit.fs.files.get(PATH)).toBe(theirs)
  expect(claimsOf(kit)).toEqual([])
})

/** Their write was made from a read before the claim, so it still holds the one-post entry: the post that found the name taken does not go. */
test('test_onceEntry_personRewritesTheEntryWhileThePostSpends_postRefused', async () => {
  const { kit, env } = await onceWorld()
  const theirs = await seal(JSON.stringify(withOnce(NO_CONSENT, { id: GROUP_ID, handle: GROUP_HANDLE }, await kit.clock.now())), SEALER)
  const post = postConsentReason(env, POST)
  await untilClaimed(kit)
  await kit.fs.write(PATH, theirs)
  expect((await kit.clock.settle(post))?.reason).toContain(GROUP_HANDLE)
  expect(kit.fs.files.get(PATH)).toBe(theirs)
  expect(claimsOf(kit)).toEqual([])
})

/** The stopped post had spent its entry on the claimed copy, so the file the person moves back holds none: the post stayed refused (Codex) or asked (Claude Code). */
test('test_onceEntry_postStopsBeforeTheMoveBack_laterRefusalsNameTheFix', async () => {
  const { kit, env } = await onceWorld()
  const post = postConsentReason(env, POST)
  await untilClaimed(kit)
  kit.fs.isWriteFailing = true
  await expect(kit.clock.settle(post)).rejects.toThrow('EACCES')
  kit.fs.isWriteFailing = false
  const [claimed = ''] = claimsOf(kit)
  expect((await kit.clock.settle(postConsentReason(env, POST)))?.reason).not.toContain('mv ')
  await kit.clock.advance(31_000)
  const reason = (await kit.clock.settle(postConsentReason(env, POST)))?.reason
  expect(reason).toContain(GROUP_HANDLE)
  expect(reason).toContain(`mv '${claimed}' '${PATH}'`)
  await kit.fs.rename(claimed, PATH)
  expect((await kit.clock.settle(postConsentReason(env, POST)))?.reason).not.toContain('mv ')
  expect(claimsOf(kit)).toEqual([])
})
