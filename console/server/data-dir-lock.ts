import { join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import {
  DATA_DIR_LOCK_FILE,
  DATABASE_EXIT_CODE,
  type DataDirLock,
  describeDataDirLock,
  LOCKED_EXIT_CODE,
} from '@dfs/contracts/desktop'
import { acquireDataDirLock, activeLock, guardIssue, lockState } from '@dfs/updater/data-lock'
import { mainCopy } from './copy/main.ts'

export {
  acquireDataDirLock,
  activeLock,
  type HeldLock,
  type LockResult,
  lockState,
  OWNER_GUARD,
  processAlive,
  readDataDirLock,
} from '@dfs/updater/data-lock'
export function uncertainLockMessage(dataDir: string) {
  const file = join(dataDir, DATA_DIR_LOCK_FILE)
  const issue = guardIssue(dataDir)
  return issue ? copyOf(mainCopy).guardProblem(issue) : copyOf(mainCopy).uncertainLock(file)
}

export function blockedStart(dataDir: string) {
  const state = lockState(dataDir)
  if (state === 'free' || state === 'interrupted') return null
  const holder = activeLock(dataDir)
  if (state === 'active' && holder) return describeDataDirLock(holder, dataDir)
  return uncertainLockMessage(dataDir)
}

export class DataLockError extends Error {
  readonly exitCode: number
  constructor(message: string, exitCode = DATABASE_EXIT_CODE) {
    super(message)
    this.exitCode = exitCode
  }
}

export function takeDataLock(dir: string, port: number, kind: DataDirLock['kind']) {
  const result = acquireDataDirLock(dir, {
    port,
    kind,
    command: launchCommand(process.env, process.argv),
    cwd: process.cwd(),
  })
  if (result.ok) return result
  const path = join(dir, DATA_DIR_LOCK_FILE)
  if (result.error) throw new DataLockError(copyOf(mainCopy).lockFailure(path, result.error))
  if (result.unsafe || !result.holder) throw new DataLockError(uncertainLockMessage(dir))
  throw new DataLockError(describeDataDirLock(result.holder, dir), LOCKED_EXIT_CODE)
}

export function launchCommand(env: Record<string, string | undefined>, argv: string[]) {
  return env.npm_lifecycle_script || argv.join(' ')
}
