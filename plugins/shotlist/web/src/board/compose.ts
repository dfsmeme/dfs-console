import { compose } from '@dfs/ui/lib/compose'
import { postSnapshot } from '@/lib/api'
import type { ShotListState } from '../../../shared/api'
import { commentsText, type ShotComment, snapshotPlans } from './comments'

export { compose }

export async function composeComments(comments: readonly ShotComment[], state: ShotListState): Promise<boolean> {
  const taken = await Promise.all(
    snapshotPlans(comments, state).map(async (plan) => {
      const snapshot = await postSnapshot(plan.shot, plan.boxes).catch(() => null)
      return snapshot?.ok ? { shot: plan.shot, image: { data: snapshot.data, mimeType: snapshot.mimeType } } : null
    }),
  )
  const snapshots = taken.filter((item) => item !== null)
  const text = commentsText(
    comments,
    state,
    snapshots.map((item) => item.shot),
  )
  return compose(text, snapshots.length ? { images: snapshots.map((item) => item.image) } : {})
}
