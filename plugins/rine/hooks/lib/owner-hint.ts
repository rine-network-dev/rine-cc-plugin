import { isRecord, nonEmpty } from './narrow'
import type { Ports } from './ports'

/** The `owner_dir` each config dir's `identity.json` records: a path, never a secret, to where a project org's root sits. */
export async function ownerHints(fs: Pick<Ports['fs'], 'read'>, configDirs: readonly string[]): Promise<string[]> {
  const hints: string[] = []
  for (const dir of configDirs) {
    try {
      const value: unknown = JSON.parse((await fs.read(`${dir}/identity.json`)) ?? 'null')
      const hint = isRecord(value) ? nonEmpty(value.owner_dir) : null
      if (hint !== null) hints.push(hint)
    } catch {
      continue
    }
  }
  return hints
}
