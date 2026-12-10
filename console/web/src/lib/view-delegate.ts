import type { ViewDelegateResult } from '@dfs/contracts'
import type { HandOffResponse, ThreadSummary } from '../../../shared/api'
import { api } from './api'
import { putThread } from './threads'
import type { ViewDelegate } from './view-bridge'

export interface DelegateTarget {
  parentId: string | null
  projectId: string | null
}

export async function delegateFromView(
  target: DelegateTarget,
  params: ViewDelegate,
): Promise<{ result: ViewDelegateResult; thread: ThreadSummary }> {
  const response = await api<HandOffResponse>('/api/hand-offs', {
    method: 'POST',
    body: {
      ...target,
      title: params.title,
      text: params.text,
      ...(params.stoppedNote ? { stoppedNote: params.stoppedNote } : {}),
      ...(params.audience ? { audience: params.audience } : {}),
    },
  })
  if (!response.ok) throw new Error(response.error)
  putThread(response.thread)
  const { thread, link } = response
  return { result: { threadId: thread.id, parentId: thread.parentId, title: thread.title, link }, thread }
}
