import type { UploadSession } from '@dfs/contracts'
import type { LocalItem, UploadSnapshot } from '@dfs/ui/lib/upload-center'
import { threadBatchIds, threadItems } from './center'

export type UploadStatus =
  | 'sending'
  | 'reading'
  | 'verifying'
  | 'waiting'
  | 'problem'
  | 'paused'
  | 'stopped'
  | 'expired'

export interface UploadDraft {
  key: string
  name: string
  size: number
  sent: number
  status: UploadStatus
  error: string | null
  batchId: string | null
  resumable: boolean
}

export function statusOf(
  item: UploadSession | undefined,
  local: LocalItem | undefined,
  me: string | null,
): Pick<UploadDraft, 'status' | 'sent' | 'error'> {
  const offset = item?.offset ?? 0
  if (item?.expired) return { status: 'expired', sent: 0, error: null }
  if (local?.phase === 'sending')
    return { status: local.sent >= local.size ? 'verifying' : 'sending', sent: local.sent, error: null }
  if (local?.phase === 'reading') return { status: 'reading', sent: local.sent, error: null }
  if (item?.state === 'paused') return { status: 'paused', sent: local?.sent ?? offset, error: null }
  if (item?.sender && item.sender !== me) return { status: 'sending', sent: offset, error: null }
  if (local?.phase === 'retrying' || local?.phase === 'waiting')
    return { status: local.error ? 'problem' : 'waiting', sent: local.sent, error: local.error }
  if (local) return { status: 'waiting', sent: local.sent, error: null }
  if (item?.state === 'finishing') return { status: 'verifying', sent: offset, error: null }
  return { status: 'stopped', sent: offset, error: null }
}

export function uploadDrafts(snapshot: UploadSnapshot, threadKeys: readonly string[]): UploadDraft[] {
  const batches = new Set(threadBatchIds(snapshot, threadKeys))
  const items = new Map(threadItems(snapshot, threadKeys).map((item) => [item.id, item]))
  const drafts = new Map<string, Omit<UploadDraft, 'resumable'>>()
  for (const local of Object.values(snapshot.local)) {
    if (!batches.has(local.batchId) || local.phase === 'failed') continue
    drafts.set(local.id, {
      key: local.id,
      name: local.name,
      size: local.size,
      batchId: local.batchId,
      ...statusOf(items.get(local.id), local, snapshot.sender),
    })
  }
  for (const item of items.values()) {
    if (item.state === 'done' || (item.state === 'failed' && !item.expired)) drafts.delete(item.id)
    else if (!drafts.has(item.id))
      drafts.set(item.id, {
        key: item.id,
        name: item.name,
        size: item.size,
        batchId: item.batchId,
        ...statusOf(item, undefined, snapshot.sender),
      })
  }
  return [...drafts.values()].map((draft) => ({
    ...draft,
    resumable: draft.batchId !== null && snapshot.resumable.includes(draft.batchId),
  }))
}
