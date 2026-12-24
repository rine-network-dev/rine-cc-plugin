export type RunResult = { exitCode: number; stdout: string; stderr: string }
export type RunInit = { timeoutMs?: number; env?: Record<string, string> }
export type RunPort = (argv: readonly string[], init?: RunInit) => Promise<RunResult>

export type FsPort = {
  /** The file's text, or undefined when it is missing. */
  read: (path: string) => Promise<string | undefined>
  write: (path: string, text: string) => Promise<void>
  exists: (path: string) => Promise<boolean>
  /** Moves a file, creating the folders above its new path; rejects when the move fails. */
  rename: (from: string, to: string) => Promise<void>
}

/** What the group-post gate needs beyond `FsPort` to set its consent file aside and back (`post-claim.ts`); the CLI's copy of `FsPort` never needs it. */
export type FsClaimPort = {
  /** Moves a file to a name nothing holds, never over one: true when moved; when the name is taken the file at `from` is removed and false comes back. Rejects when either step fails. */
  moveOrDrop: (from: string, to: string) => Promise<boolean>
  /** The names in a folder; none when it is missing. */
  list: (dir: string) => Promise<string[]>
}

export type ClockPort = {
  now: () => Promise<number>
  sleep: (ms: number) => Promise<void>
}

/**
 * The digest of a sealed file as the human last wrote or confirmed it, kept alone so a rollback reads as untrusted.
 * Backed by `$.store`.
 */
export type TrustPort = {
  load: () => Promise<readonly string[]>
  save: (digests: readonly string[]) => Promise<void>
}

/** `entered` is the text that reached the model, after any other plugin's `prompt.submit` rewrite. */
export type SubmitResult = { isDropped: false; entered: string } | { isDropped: true; reason: string }

export type Sink = {
  /** Appends a user-role notify row. Resolves the row index (the `$.session.messages({ as: 'api' })` length right after it, the count a `turn.step` reports), or null when the engine refused or rejected it. */
  append: (text: string) => Promise<number | null>
  /** Submits a wake or hand-off prompt. A rejection reads as dropped. */
  submit: (text: string) => Promise<SubmitResult>
  toast: (text: string) => void
  /** Appends a system notice row, never read by the model. */
  notice: (text: string) => Promise<void>
}

export type Ports = {
  fs: FsPort & FsClaimPort
  clock: ClockPort
  random: () => number
  run: RunPort
  sink: Sink
}

export const RUNS_PER_MINUTE = 6

export function limitRuns(run: RunPort, clock: ClockPort, perMinute: number): RunPort {
  const starts: number[] = []
  return async (argv, init) => {
    for (;;) {
      const now = await clock.now()
      const cutoff = now - 60000
      let oldest = starts[0]
      while (oldest !== undefined && oldest <= cutoff) {
        starts.shift()
        oldest = starts[0]
      }
      if (starts.length < perMinute) {
        starts.push(now)
        return run(argv, init)
      }
      const wait = (oldest ?? now) + 60000 - now
      await clock.sleep(wait < 1 ? 1 : wait)
    }
  }
}

/**
 * What the engine offers, as plain functions. The validator follows `$` only inside the module file's own
 * functions, so `register.tsx` builds this from `$` and hands it to `portsFrom`.
 */
export type Backend = {
  now: () => Promise<number>
  sleep: (ms: number) => Promise<void>
  exists: (path: string) => Promise<boolean>
  readText: (path: string) => Promise<string>
  writeText: (path: string, text: string) => Promise<void>
  run: RunPort
  append: (type: 'user' | 'system', text: string) => Promise<{ isDenied: boolean }>
  messageCount: () => Promise<number>
  /** Resolves the engine's drop reason, or the text that entered when the prompt was accepted. */
  submit: (text: string) => Promise<{ drop: string } | { entered: string }>
  toast: (text: string) => void
  log: (text: string) => void
}

async function appendRow(b: Backend, type: 'user' | 'system', text: string): Promise<number | null> {
  try {
    if ((await b.append(type, text)).isDenied) return null
    return await b.messageCount()
  } catch (err) {
    b.log('rine: append failed: ' + (err instanceof Error ? err.name : 'error'))
    return null
  }
}

/** The engine's file functions cannot move a file, so the move runs as `node` (the rine CLI needs it too): it makes the folders and renames. */
const RENAME_SCRIPT = "const fs=require('node:fs');fs.mkdirSync(require('node:path').dirname(process.argv[2]),{recursive:true});fs.renameSync(process.argv[1],process.argv[2])"
/** A hard link fails on a name that exists, so it never replaces one; the source goes either way. Prints which happened. */
const MOVE_OR_DROP_SCRIPT =
  "const fs=require('node:fs');const[,from,to]=process.argv;let isTaken=false;try{fs.linkSync(from,to)}catch(e){if(e.code!=='EEXIST')throw e;isTaken=true}fs.unlinkSync(from);process.stdout.write(isTaken?'dropped':'moved')"
const LIST_SCRIPT = "const fs=require('node:fs');let names=[];try{names=fs.readdirSync(process.argv[1])}catch(e){if(e.code!=='ENOENT')throw e}process.stdout.write(JSON.stringify(names))"

/** `node -e script ...args`, its output when it exits cleanly; rejects, naming `step`, otherwise. */
async function runScript(b: Backend, step: string, script: string, ...args: string[]): Promise<string> {
  const out = await b.run(['node', '-e', script, ...args])
  if (out.exitCode !== 0) throw new Error(`rine: ${step} failed`)
  return out.stdout
}

export function portsFrom(b: Backend): Ports {
  const clock: ClockPort = { now: b.now, sleep: b.sleep }
  const fs: Ports['fs'] = {
    read: async (path) => ((await b.exists(path)) ? b.readText(path) : undefined),
    write: b.writeText,
    exists: b.exists,
    rename: async (from, to) => void (await runScript(b, 'rename', RENAME_SCRIPT, from, to)),
    moveOrDrop: async (from, to) => {
      const outcome = await runScript(b, 'move back', MOVE_OR_DROP_SCRIPT, from, to)
      if (outcome !== 'moved' && outcome !== 'dropped') throw new Error('rine: move back failed')
      return outcome === 'moved'
    },
    list: async (dir) => {
      const names: unknown = JSON.parse(await runScript(b, 'list', LIST_SCRIPT, dir))
      return Array.isArray(names) ? names.filter((name): name is string => typeof name === 'string') : []
    }
  }
  const sink: Sink = {
    append: (text) => appendRow(b, 'user', text),
    submit: async (text) => {
      try {
        const outcome = await b.submit(text)
        return 'drop' in outcome ? { isDropped: true, reason: outcome.drop } : { isDropped: false, entered: outcome.entered }
      } catch {
        return { isDropped: true, reason: 'error' }
      }
    },
    toast: b.toast,
    notice: async (text) => {
      await appendRow(b, 'system', text)
    }
  }
  return { fs, clock, random: Math.random, run: limitRuns(b.run, clock, RUNS_PER_MINUTE), sink }
}
