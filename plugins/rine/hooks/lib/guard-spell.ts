import { pathOf } from './guard-words'
import { operandsOf } from './shell-options'
import { homed } from './shell-words'

/** The variable a harness reads its own config dir from: Claude Code's `CLAUDE_CONFIG_DIR`, Codex's `CODEX_HOME`. */
export type HostConfigVariable = 'CLAUDE_CONFIG_DIR' | 'CODEX_HOME'

/**
 * What a shell word is read against: the home folder, the session folder, every rine dir `$RINE_CONFIG_DIR` may hold (a line may set it) and the
 * harness's config dir with the variable that names it.
 */
export type Spelling = {
  home: string | undefined
  cwd: string | undefined
  rineDirs: readonly string[]
  hostConfig: { variable: HostConfigVariable; dir: string } | undefined
}

/** The harness's config dir with the variable that names it, when both are known. */
export const hostConfigOf = (dir: string | undefined, variable: HostConfigVariable | undefined): Spelling['hostConfig'] =>
  dir === undefined || variable === undefined ? undefined : { variable, dir }

/** `$NAME` and `${NAME}` as typed: the plain forms only, since the shell text is a tripwire and the host sandbox is the boundary. */
const plainUse = (name: string): RegExp => new RegExp(String.raw`\$(?:${name}\b|\{${name}\})`, 'g')
const RINE_DIR_VARIABLE = plainUse('RINE_CONFIG_DIR')
const XDG_VARIABLE = plainUse('XDG_CONFIG_HOME')
const CHANGE_DIR = /^(?:cd|pushd)$/

/**
 * The spellings a word may have once the variables that name a config folder are filled in: `$RINE_CONFIG_DIR` as each rine dir,
 * `$XDG_CONFIG_HOME` as `<home>/.config`, the harness's own variable (`$CODEX_HOME`) as its dir.
 */
function spellings(raw: string, env: Spelling): string[] {
  const { hostConfig } = env
  const host = hostConfig === undefined ? raw : raw.replace(plainUse(hostConfig.variable), () => hostConfig.dir)
  const xdg = env.home === undefined ? host : host.replace(XDG_VARIABLE, () => `${env.home}/.config`)
  const rine = xdg.search(RINE_DIR_VARIABLE) < 0 || env.rineDirs.length === 0 ? [xdg] : env.rineDirs.map((dir) => xdg.replace(RINE_DIR_VARIABLE, () => dir))
  return rine.map((word) => homed(word, env.home))
}

/** The folders a relative word on the line may be read from: the session folder, and every folder a `cd` or `pushd` on the line moves to (its options, `-P` or `--`, passed over). */
function foldersOf(lines: readonly string[][], env: Spelling): (string | undefined)[] {
  const folders: (string | undefined)[] = [env.cwd]
  for (const words of lines) {
    const at = words.findIndex((word) => CHANGE_DIR.test(word))
    if (at < 0) continue
    const target = operandsOf(words.slice(at + 1), (word) => word)[0] ?? env.home
    if (target === undefined || target === '-') continue
    const known = folders.slice()
    folders.push(...spellings(target, env).flatMap((spelled) => known.flatMap((from) => pathOf(spelled, from) ?? [])))
  }
  return [...new Set(folders)]
}

/**
 * Reads each word of a command line as every path it may name: the config-folder variables filled in (see `spellings`), `~` and `$HOME` spelled out,
 * and a relative word read from the session folder and from each folder a `cd` on the line moves to. A wider reading than the shell's, never a narrower one.
 */
export function wordPlacer(lines: readonly string[][], env: Spelling): (raw: string) => string[] {
  const folders = foldersOf(lines, env)
  return (raw) => [...new Set(spellings(raw, env).flatMap((spelled) => folders.flatMap((from) => pathOf(spelled, from) ?? [])))]
}
