import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DATA_DIR_LOCK_FILE, type DataDirLock, parseDataDirLock } from '@dfs/contracts/desktop'

export type LockResult = { ok: true; release: () => void } | { ok: false; holder: DataDirLock }

export function processAlive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function readDataDirLock(dataDir: string): DataDirLock | null {
  try {
    return parseDataDirLock(readFileSync(join(dataDir, DATA_DIR_LOCK_FILE), 'utf8'))
  } catch {
    return null
  }
}

export function acquireDataDirLock(
  dataDir: string,
  mine: Omit<DataDirLock, 'pid' | 'startedAt'>,
  alive: (pid: number) => boolean = processAlive,
): LockResult {
  mkdirSync(dataDir, { recursive: true })
  const file = join(dataDir, DATA_DIR_LOCK_FILE)
  const record: DataDirLock = { ...mine, pid: process.pid, startedAt: Date.now() }
  const text = `${JSON.stringify(record, null, 2)}\n`
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(file, text, { flag: 'wx', mode: 0o600 })
      return { ok: true, release: () => releaseDataDirLock(dataDir) }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    const holder = readDataDirLock(dataDir)
    if (holder && holder.pid !== process.pid && alive(holder.pid)) return { ok: false, holder }
    try {
      unlinkSync(file)
    } catch {}
  }
  writeFileSync(file, text, { mode: 0o600 })
  return { ok: true, release: () => releaseDataDirLock(dataDir) }
}

function releaseDataDirLock(dataDir: string) {
  if (readDataDirLock(dataDir)?.pid !== process.pid) return
  try {
    unlinkSync(join(dataDir, DATA_DIR_LOCK_FILE))
  } catch {}
}

export function launchCommand(env: Record<string, string | undefined>, argv: string[]) {
  return env.npm_lifecycle_script || argv.join(' ')
}
