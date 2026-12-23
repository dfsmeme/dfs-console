import type { CreationStep } from '../../../shared/api'
import { CREATION_STEPS, creationStepLabel } from '../../../shared/new-project'

export type StepState = 'done' | 'running' | 'failed' | 'waiting'

export interface StepRow {
  step: CreationStep
  label: string
  state: StepState
}

export function creationRows(current: CreationStep | null, failed: boolean): StepRow[] {
  const at = current ? CREATION_STEPS.indexOf(current) : -1
  return CREATION_STEPS.map((step, index) => ({
    step,
    label: creationStepLabel(step),
    state: index < at ? 'done' : index === at ? (failed ? 'failed' : 'running') : 'waiting',
  }))
}
