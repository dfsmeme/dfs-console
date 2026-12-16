import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs'
import { dirname } from 'node:path'
import { processAlive } from '../data-dir-lock.ts'

export interface LockHolder {
  pid: number
  at: number
}

export function lockHolder(file: string): LockHolder | null {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as LockHolder
    return Number.isInteger(value.pid) && value.pid > 0 && processAlive(value.pid) ? value : null
  } catch {
    return null
  }
}

export function takeLock(
  file: string,
  pid = process.pid,
): { ok: true; release: () => void } | { ok: false; holder: LockHolder } {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(file, 'wx', 0o600)
      writeSync(fd, JSON.stringify({ pid, at: Date.now() }))
      closeSync(fd)
      return {
        ok: true,
        release: () => {
          if (lockHolder(file)?.pid === pid) rmSync(file, { force: true })
        },
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const holder = lockHolder(file)
      if (holder) return { ok: false, holder }
      rmSync(file, { force: true })
    }
  }
  const holder = lockHolder(file)
  return { ok: false, holder: holder ?? { pid: 0, at: 0 } }
}
