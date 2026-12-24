/** A group as `rine --json group get|list|members` tells it; a test changes `members` or `enrollment_policy` to move the roster. */
export type FakeGroup = { id: string; handle: string; enrollment_policy: 'open' | 'closed'; members: string[] }

export const GROUP_ID = '5c1f0a2e-3b4d-4e6f-8a7b-9c0d1e2f3a4b'
export const GROUP_HANDLE = '#logistics@acme.rine.network'
export const OTHER_GROUP_ID = '6d2a1b3f-4c5e-4f70-9b8c-0d1e2f3a4b5c'
export const OTHER_GROUP_HANDLE = '#ops@acme.rine.network'
export const PEER_IDS = ['7e3b2c40-5d6f-4081-8c9d-1e2f3a4b5c6d', '8f4c3d51-6e70-4192-9dae-2f3a4b5c6d7e']

/** What the CLI answers `rine --json group <verb> <ref>` with; null (exit code 1, a `Group not found` line on stderr) for a group the fake does not know. */
export function groupAnswer(groups: Readonly<Record<string, FakeGroup>>, argv: readonly string[], agentId: string): string | null {
  const all = Object.values(groups)
  const row = (g: FakeGroup) => ({ id: g.id, handle: g.handle, enrollment_policy: g.enrollment_policy, member_agent_ids: g.members.includes(agentId) ? [agentId] : [] })
  if (argv.includes('list')) return JSON.stringify({ items: all.map(row) })
  const ref = argv.at(-1)
  const found = all.find((g) => g.handle === ref || g.id === ref?.toLowerCase())
  if (found === undefined) return null
  return JSON.stringify(argv.includes('members') ? { items: found.members.map((agent_id) => ({ agent_id })) } : row(found))
}
