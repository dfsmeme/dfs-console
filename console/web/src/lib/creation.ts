import type { Engine } from '@dfs/contracts'
import type { CreationStep } from '../../../shared/api'
import { creationStepLabel, creationSteps } from '../../../shared/new-project'

export type StepState = 'done' | 'running' | 'failed' | 'waiting'

export interface StepRow {
  step: CreationStep
  label: string
  state: StepState
}

export function creationRows(engine: Engine, current: CreationStep | null, failed: boolean): StepRow[] {
  const steps = creationSteps(engine)
  const at = current ? steps.indexOf(current) : -1
  return steps.map((step, index) => ({
    step,
    label: creationStepLabel(step, engine),
    state: index < at ? 'done' : index === at ? (failed ? 'failed' : 'running') : 'waiting',
  }))
}
