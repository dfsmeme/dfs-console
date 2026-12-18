import { lstatSync, readFileSync } from 'node:fs'

interface LockHolder {
  pid: number
  at: number
  id?: string
}

export function inspectUpdateLock(file: string) {
  try {
    const identity = lstatSync(file, { throwIfNoEntry: false })
    if (!identity) return null
    if (!identity.isFile() || identity.nlink !== 1 || identity.size > 512) return 'unknown'
    const text = readFileSync(file, 'utf8')
    const owner = JSON.parse(text) as LockHolder
    const { pid, at, id } = owner
    if (
      !Number.isSafeInteger(pid) ||
      pid <= 0 ||
      pid > 2147483647 ||
      !Number.isSafeInteger(at) ||
      at <= 0 ||
      (id !== undefined &&
        (typeof id !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))) ||
      text !== JSON.stringify({ pid, at, id })
    )
      return 'unknown'
    try {
      process.kill(pid, 0)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') return { dead: true, identity, text } as const
      if ((error as NodeJS.ErrnoException).code !== 'EPERM') return 'unknown'
    }
    return { dead: false, owner } as const
  } catch {
    return 'unknown'
  }
}

export function lockHolder(file: string): LockHolder | 'unknown' | null {
  const found = inspectUpdateLock(file)
  if (!found || found === 'unknown') return found
  return found.dead ? null : found.owner
}
