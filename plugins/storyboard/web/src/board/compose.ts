import { copyOf } from '@dfs/contracts'
import { toastManager } from '@/components/ui/toast'
import { postSnapshot } from '@/lib/api'
import { showComposedToast } from '@/lib/composed-toast'
import { errorFailure, HOST_SILENT } from '@/lib/failure'
import { type ComposeParams, composeInHost, embedded, NOT_EMBEDDED_MESSAGE } from '@/lib/host'
import type { PanelView } from '../../../shared/api'
import { composeCopy } from '../copy/board/compose'
import { type Comment, type ComposedText, commentsText, snapshotPlans } from './comments'

function failed(description: string) {
  toastManager.add({ title: copyOf(composeCopy).fillFailed, description, type: 'error' })
  return false
}

export async function compose(composed: ComposedText, extra: Partial<ComposeParams> = {}): Promise<boolean> {
  if (!embedded) return failed(NOT_EMBEDDED_MESSAGE())
  if (!composed.ok) return failed(composed.error)
  try {
    const handoff = extra.handoff ?? `storyboard-${Date.now()}`
    await composeInHost({ ...extra, title: composed.title, text: composed.text, handoff })
    showComposedToast(handoff)
    return true
  } catch (error) {
    return failed(errorFailure(error, HOST_SILENT()).reason)
  }
}

export async function composeComments(comments: readonly Comment[], panels: readonly PanelView[]): Promise<boolean> {
  if (!embedded) return failed(NOT_EMBEDDED_MESSAGE())
  const taken = await Promise.all(
    snapshotPlans(comments, panels).map(async (plan) => {
      const snapshot = await postSnapshot(plan.shot, plan.boxes).catch(() => null)
      return snapshot?.ok ? { shot: plan.shot, image: { data: snapshot.data, mimeType: snapshot.mimeType } } : null
    }),
  )
  const snapshots = taken.filter((item) => item !== null)
  const text = commentsText(
    comments,
    panels,
    snapshots.map((item) => item.shot),
  )
  return compose(text, snapshots.length ? { images: snapshots.map((item) => item.image) } : {})
}
