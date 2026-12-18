import type { UploadSession } from '@dfs/contracts'
import { batchTarget, type LocalItem, type UploadSnapshot } from '@dfs/ui/lib/upload-center'
import { threadBatchIds, threadItems } from './center'
import type { UploadChoice } from './thread-selection'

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
  attachment?: 'waiting' | 'failed'
}

export function deliveredHeldItem(snapshot: UploadSnapshot, { batchId, id, selectionId }: UploadChoice) {
  if (!selectionId || !snapshot.held.length) return null
  const batch = snapshot.batches.find((entry) => entry.id === batchId && entry.deviceId === snapshot.device)
  const target = batch && batchTarget(batch)
  const item = snapshot.items[batchId]?.find((entry) => entry.batchId === batchId && entry.id === id)
  if (target?.kind !== 'thread' || item?.state !== 'done' || target.selectionIds?.[item.ordinal] !== selectionId)
    return null
  for (const local of Object.values(snapshot.local)) {
    if (local.selectionId !== selectionId || (local.phase !== 'failed' && local.phase !== 'retrying')) continue
    const held = snapshot.held.find((entry) => entry.id === local.batchId)?.target
    if (held?.kind === 'thread' && held.threadKey === target.threadKey && held.selectionIds?.includes(selectionId))
      return { batchId: local.batchId, itemId: local.id }
  }
  return null
}

export function uploadToCancel(
  snapshot: UploadSnapshot,
  { batchId, key, attachment }: UploadDraft,
  selectionId?: string,
) {
  if (!batchId) return null
  if (attachment) {
    const local = snapshot.local[key]
    if (!selectionId || local?.batchId !== batchId || local.selectionId !== selectionId) return null
    if (!snapshot.held.some(({ id }) => id === batchId)) return null
  }
  return { batchId, itemId: key }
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
  if (local?.phase === 'retrying' || local?.phase === 'waiting' || local?.phase === 'failed')
    return { status: local.error ? 'problem' : 'waiting', sent: local.sent, error: local.error }
  if (local) return { status: 'waiting', sent: local.sent, error: null }
  if (item?.state === 'finishing') return { status: 'verifying', sent: offset, error: null }
  return { status: 'stopped', sent: offset, error: null }
}

export function uploadDrafts(
  snapshot: UploadSnapshot,
  threadKeys: readonly string[],
  attachmentState: (id: string, batchId: string | null) => 'pending' | 'failed' | 'finished' = () => 'pending',
  include: (batchId: string | null, id: string) => boolean = () => true,
): UploadDraft[] {
  const batches = new Set(threadBatchIds(snapshot, threadKeys))
  const items = new Map(
    threadItems(snapshot, threadKeys)
      .filter((item) => include(item.batchId, item.id))
      .map((item) => [item.id, item]),
  )
  const drafts = new Map<string, Omit<UploadDraft, 'resumable'>>()
  for (const local of Object.values(snapshot.local)) {
    if (!batches.has(local.batchId) || !include(local.batchId, local.id)) continue
    const item = items.get(local.id)
    if (local.phase === 'failed' && item) continue
    drafts.set(local.id, {
      key: local.id,
      name: local.name,
      size: local.size,
      batchId: local.batchId,
      ...statusOf(item, local, snapshot.sender),
      ...(local.phase === 'failed' && { attachment: 'failed' }),
    })
  }
  for (const item of items.values()) {
    if (item.state === 'done' || (item.state === 'failed' && !item.expired)) {
      drafts.delete(item.id)
      const state = attachmentState(item.id, item.batchId)
      if (state === 'finished') continue
      drafts.set(item.id, {
        key: item.id,
        name: item.name,
        size: item.size,
        sent: item.offset,
        batchId: item.batchId,
        status: 'waiting',
        error: null,
        attachment: state === 'failed' || !item.assetId || item.state === 'failed' ? 'failed' : 'waiting',
      })
    } else if (!drafts.has(item.id))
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
    resumable: !draft.attachment && draft.batchId !== null && snapshot.resumable.includes(draft.batchId),
  }))
}
