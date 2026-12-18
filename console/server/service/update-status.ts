import type { SpawnSyncReturns } from 'node:child_process'
import { join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { serverUpdateCopy } from '../copy/server-update.ts'
import { serviceCopy } from '../copy/service.ts'
import type { ServerLayout } from '../server-update/layout.ts'
import { isOpen, needsHandoff, readSwitch, SWITCH_FILE, unverifiedReturn } from '../server-update/switch-record.ts'
import { outcomeText } from '../server-update/switcher.ts'
import { canStartForUpdate } from '../server-update/update-lock.ts'
import { HANDOFF_EXIT } from './exit-codes.ts'
import type { Systemctl } from './systemd.ts'

export function bootFailure(
  result: Pick<SpawnSyncReturns<string>, 'status' | 'signal' | 'error' | 'stderr'>,
  stateDir: string,
) {
  if (result.status === 0) return null
  const copy = copyOf(serverUpdateCopy)
  if (result.status === HANDOFF_EXIT) return copy.handoff(join(stateDir, SWITCH_FILE))
  const errno =
    (result.error as NodeJS.ErrnoException | undefined)?.code ??
    result.stderr?.match(/\b(?:ENOENT|EACCES|EPERM|ENOEXEC)\b/)?.[0]
  return copy.resumeFailed(errno ?? result.signal ?? `exit ${result.status}`)
}

export async function reportUpdateStatus<T extends { ours: boolean }>(
  stateDir: string,
  layout: ServerLayout | null,
  log: (line: string) => void,
  query: () => Promise<T>,
) {
  const copy = copyOf(serverUpdateCopy)
  const file = join(stateDir, SWITCH_FILE)
  const switched = readSwitch(file)
  const handoff =
    (isOpen(switched) || needsHandoff(file, switched)) &&
    (!layout || layout.switchFile !== file || !canStartForUpdate(layout, switched))
  if (switched && isOpen(switched)) log(copy.statusSwitch(switched.step, switched.from, switched.to))
  if (handoff) log(copy.handoff(file))
  else if (switched?.step === 'done' && switched.outcome) {
    if (unverifiedReturn(switched)) log(copy.unverifiedReturn(switched.outcome.from))
    else log(copy.statusOutcome(outcomeText(switched.outcome)))
  }
  let manager: T
  try {
    manager = await query()
  } catch (error) {
    throw new Error(copyOf(serviceCopy).statusManagerFailed((error as Error).message))
  }
  if (!handoff && layout && switched && ['recovery', 'rolling-back'].includes(switched.step) && !manager.ours)
    log(copy.restoreFailed(switched.reason ?? copy.notUp, layout.logFile, switched.backup ?? layout.stateDir))
  return manager
}

export function statusManager(run: Systemctl): Systemctl {
  return async (args) => {
    const result = await run(args)
    if (result.unconfirmed) throw new Error(result.out || args[0])
    if (result.ok) return result
    if (args[0] === 'is-enabled' && result.out === 'disabled') return result
    if (args[0] === 'is-active' && ['inactive', 'failed', 'activating', 'deactivating'].includes(result.out))
      return result
    throw new Error(result.out || args[0])
  }
}
