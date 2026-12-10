import { copyOf } from '@dfs/contracts'
import { stageLabel } from '../../shared/renders.ts'
import { renderFailuresCopy } from '../copy/renders/failures.ts'

export const LOST = (): string => copyOf(renderFailuresCopy).interrupted

export function exitReason(stage: string | null, exitCode: number | null) {
  const exit = exitCode === null ? '' : copyOf(renderFailuresCopy).exitCode(exitCode)
  if (!stage) return copyOf(renderFailuresCopy).crashed(exit)
  return copyOf(renderFailuresCopy).stageFailed(stageLabel(stage), exit)
}
