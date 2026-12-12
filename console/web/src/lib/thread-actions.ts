import type {
  ArchiveThreadBody,
  DeleteThreadBody,
  DeleteThreadResponse,
  PinThreadBody,
  ThreadChangeResponse,
  ThreadSummary,
} from '../../../shared/api'
import { api } from './api'
import { currentThreads, forgetThread, patchThread, putThread } from './threads'

export type ActionResult = { ok: true } | { ok: false; error: string }

function failed(error: unknown): ActionResult {
  return { ok: false, error: (error as Error).message }
}

async function change(
  threadId: string,
  path: 'pin' | 'archive',
  body: PinThreadBody | ArchiveThreadBody,
  optimistic: Partial<ThreadSummary>,
): Promise<ActionResult> {
  const before = currentThreads()?.find((thread) => thread.id === threadId)
  patchThread(threadId, optimistic)
  try {
    const result = await api<ThreadChangeResponse>(`/api/threads/${encodeURIComponent(threadId)}/${path}`, {
      method: 'POST',
      body,
    })
    if (result.ok) {
      putThread(result.thread)
      return { ok: true }
    }
    if (before) patchThread(threadId, { pinned: before.pinned, archived: before.archived })
    return result
  } catch (error) {
    if (before) patchThread(threadId, { pinned: before.pinned, archived: before.archived })
    return failed(error)
  }
}

export function pinThread(threadId: string, pinned: boolean) {
  return change(threadId, 'pin', { pinned }, { pinned })
}

export function archiveThread(threadId: string, archived: boolean) {
  return change(threadId, 'archive', { archived }, { archived })
}

export async function renameThread(threadId: string, title: string): Promise<ActionResult> {
  const before = currentThreads()?.find((thread) => thread.id === threadId)
  patchThread(threadId, { title })
  try {
    putThread(
      await api<ThreadSummary>(`/api/threads/${encodeURIComponent(threadId)}/title`, {
        method: 'POST',
        body: { title },
      }),
    )
    return { ok: true }
  } catch (error) {
    if (before) patchThread(threadId, { title: before.title })
    return failed(error)
  }
}

export async function deleteThread(
  threadId: string,
  leave: () => void = () => {},
  confirmed = false,
): Promise<DeleteThreadResponse> {
  try {
    const result = await api<DeleteThreadResponse>(`/api/threads/${encodeURIComponent(threadId)}/delete`, {
      method: 'POST',
      body: { confirmed } satisfies DeleteThreadBody,
    })
    if (!result.ok) return result
    leave()
    forgetThread(threadId)
    return result
  } catch (error) {
    return failed(error)
  }
}

export async function dismissAttention(threadId: string): Promise<ActionResult> {
  try {
    const result = await api<ThreadChangeResponse>(`/api/threads/${encodeURIComponent(threadId)}/dismiss`, {
      method: 'POST',
    })
    if (!result.ok) return result
    putThread(result.thread)
    return { ok: true }
  } catch (error) {
    return failed(error)
  }
}

export async function retitleThread(threadId: string): Promise<ActionResult> {
  try {
    const result = await api<ThreadChangeResponse>(`/api/threads/${encodeURIComponent(threadId)}/retitle`, {
      method: 'POST',
    })
    if (!result.ok) return result
    putThread(result.thread)
    return { ok: true }
  } catch (error) {
    return failed(error)
  }
}
