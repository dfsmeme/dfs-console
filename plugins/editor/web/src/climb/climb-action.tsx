import { copyOf } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { Mountain } from 'lucide-react'
import type { HeaderAction } from '@/editor/header-actions'
import { composeInHost } from '@/lib/host'
import { climbActionCopy } from '../copy/climb/climb-action'
import { CLIMB_ACTION, climbHandoff } from './climb'

export interface ClimbScope {
  id: string
  label: string
  layer: 'panel' | 'shot'
}

export function startClimb(scope: ClimbScope | null) {
  composeInHost(climbHandoff(scope)).catch((error: Error) =>
    toastManager.add({ title: copyOf(climbActionCopy).fillFailed, description: error.message, type: 'error' }),
  )
}

export function climbAction(): HeaderAction {
  return {
    kind: 'button',
    id: 'climb',
    place: 'menu',
    rank: 5,
    icon: <Mountain />,
    label: CLIMB_ACTION(),
    hint: CLIMB_ACTION(),
    ariaLabel: CLIMB_ACTION(),
    testId: 'climb-start',
    onClick: () => startClimb(null),
  }
}
