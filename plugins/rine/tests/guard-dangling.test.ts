import { test, expect } from 'claude-code/testing'
import { checkToolCall, DENY_MANAGED, type GuardEnv } from '../hooks/lib/guard'
import { followDangling, placed, type ReadLink, type RealPath } from '../hooks/lib/guard-paths'

const ENV: GuardEnv = { rineDirs: ['/home/u/proj/.rine'], hostConfigDir: '/home/u/.codex', hostGuarded: ['config.toml', 'rules'], home: '/home/u', ownerDir: undefined, ownerHints: [], cwd: '/home/u/proj' }
const EXISTING = ['/', '/home', '/home/u', '/home/u/proj', '/home/u/.codex', '/home/u/.codex/rules', '/home/u/work']

/** A tiny file system: `existing` paths are real, `links` are symbolic links (to anything, dangling or not). */
function fs(links: Record<string, string>, existing: string[] = EXISTING): { real: RealPath; link: ReadLink } {
  return {
    real: async (path) => (existing.includes(path) ? path : undefined),
    link: async (path) => links[path]
  }
}

const write = (file_path: string) => ({ tool: 'Write', file_path })
const checked = (links: Record<string, string>, file_path: string) => {
  const { real, link } = fs(links)
  return checkToolCall(followDangling(real, link), ENV, write(file_path))
}

test('test_followDangling_relativeLinkIntoGuardedRules_isDenied', async () => {
  expect(await checked({ '/home/u/proj/notes.txt': '../.codex/rules/evil.rules' }, '/home/u/proj/notes.txt')).toEqual({ deny: DENY_MANAGED })
})

test('test_followDangling_absoluteLinkIntoGuardedConfig_isDenied', async () => {
  expect(await checked({ '/home/u/proj/c': '/home/u/.codex/config.toml' }, '/home/u/proj/c')).toEqual({ deny: DENY_MANAGED })
})

test('test_followDangling_chainOfLinks_isFollowedToTheEnd', async () => {
  const links = { '/home/u/proj/a': 'b', '/home/u/proj/b': '/home/u/work/c', '/home/u/work/c': '../.codex/rules/x.rules' }
  expect(await checked(links, '/home/u/proj/a')).toEqual({ deny: DENY_MANAGED })
})

test('test_followDangling_linkedFolderThatDangles_isFollowedForNewFilesBelow', async () => {
  expect(await checked({ '/home/u/proj/out': '/home/u/.codex/rules/new' }, '/home/u/proj/out/a.rules')).toEqual({ deny: DENY_MANAGED })
})

test('test_followDangling_danglingLinkToHarmlessPlace_isAllowed', async () => {
  expect(await checked({ '/home/u/proj/notes.txt': '../work/notes.txt' }, '/home/u/proj/notes.txt')).toBeNull()
})

test('test_followDangling_loopOfLinks_rejects', async () => {
  const { real, link } = fs({ '/home/u/proj/a': 'b', '/home/u/proj/b': 'a' })
  await expect(placed(followDangling(real, link), '/home/u/proj/a')).rejects.toThrow()
})

test('test_followDangling_linkClimbingFromAName_rejects', async () => {
  const { real, link } = fs({ '/home/u/proj/l': 'sub/../../.codex/rules/x' })
  await expect(placed(followDangling(real, link), '/home/u/proj/l')).rejects.toThrow()
})

test('test_followDangling_noLinks_placesAsRealPathDoes', async () => {
  const { real, link } = fs({})
  for (const path of ['/home/u/proj', '/home/u/proj/new/deep.ts', '/home/u/.codex/rules/x.rules']) {
    expect(await placed(followDangling(real, link), path)).toBe(await placed(real, path))
  }
})
