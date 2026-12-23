import type { NoticeTone } from '@dfs/ui/components/notice'
import { type VisualView, visualActive } from '../../../shared/visuals'
import type { visualsCopy } from '../copy/board/visuals'

type Copy = typeof visualsCopy.zh | typeof visualsCopy.en

export function visualTitle(job: VisualView, copy: Copy) {
  if (job.state === 'pending') return job.kind === 'aroll' ? copy.askAroll : copy.askBroll
  if (visualActive(job.state) && job.cancel) return job.cancel === 'asked' ? copy.cancelAsked : copy.cancelAccepted
  switch (job.state) {
    case 'running':
      if (job.progress === 'making') return copy.making
      return job.ahead ? copy.ahead(job.ahead) : copy.queued
    case 'done':
      return job.linked ? copy.done : copy.doneKept
    case 'submitting':
    case 'saving':
    case 'failed':
    case 'cancelled':
    case 'dropped':
      return copy[job.state]
    default:
      return copy.replaced
  }
}

export function visualTone(job: VisualView): NoticeTone {
  if (job.state === 'failed') return 'error'
  if (job.state === 'done' || (visualActive(job.state) && !job.problem && !job.cancel)) return 'success'
  return 'warning'
}
