import { copyOf } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import type { UploadSnapshot } from '@dfs/ui/lib/upload-center'
import { canPickHandles } from '@dfs/ui/lib/upload-handles'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { desktopPathOf, planFiles, type Received } from '@/lib/file-drop'
import { pathsText } from '@/lib/file-paths'
import { useGlobalPlugins } from '@/lib/global-plugins'
import { HANDOFF_LIMIT_MESSAGE, type HandoffDraft } from '@/lib/handoff'
import {
  markDelivered,
  newThreadKey,
  threadBatchIds,
  threadItems,
  uploadCenter,
  wasDelivered,
} from '@/lib/uploads/center'
import { ensureLibrary, fallbackCard, hasCardFor, libraryCard, libraryStatus } from '@/lib/uploads/library'
import { HANDOFF_CARD_LIMIT } from '../../../../shared/api'
import { fileReceiverCopy } from '../../copy/components/chat/file-receiver'

export interface UploadDraft {
  key: string
  name: string
  size: number
  sent: number
}

export type FileTarget = (received: Received) => void

let pendingCount = 0

function warn(title: string, description?: string) {
  toastManager.add({ title, ...(description ? { description } : {}), type: 'warning' })
}

function draftsOf(snapshot: UploadSnapshot, threadKey: string): UploadDraft[] {
  const batches = new Set(threadBatchIds(snapshot, threadKey))
  const drafts = new Map<string, UploadDraft>()
  for (const local of Object.values(snapshot.local)) {
    if (!batches.has(local.batchId) || local.phase === 'failed') continue
    drafts.set(local.id, { key: local.id, name: local.name, size: local.size, sent: local.sent })
  }
  for (const item of threadItems(snapshot, threadKey)) {
    if (item.state === 'done' || item.state === 'failed') drafts.delete(item.id)
    else if (!drafts.has(item.id))
      drafts.set(item.id, { key: item.id, name: item.name, size: item.size, sent: item.offset })
  }
  return [...drafts.values()]
}

export function useFileReceiver({
  projectId,
  thread,
  cardsRef,
  addCard,
  insertText,
}: {
  projectId: string | null
  thread: { id: string; title: string } | null
  cardsRef: { readonly current: HandoffDraft[] }
  addCard: (card: HandoffDraft) => boolean
  insertText: (text: string) => void
}) {
  const plugins = useGlobalPlugins()
  const snapshot = useSyncExternalStore(uploadCenter.subscribe, uploadCenter.snapshot)
  const threadKey = thread?.id ?? newThreadKey(projectId)
  const [pending, setPending] = useState<UploadDraft[]>([])
  const cancelled = useRef(new Set<string>())
  const delivering = useRef(new Set<string>())
  const warned = useRef(new Set<string>())
  const latest = useRef({ projectId, thread, plugins, addCard, insertText })
  latest.current = { projectId, thread, plugins, addCard, insertText }

  const uploads = useMemo(() => [...draftsOf(snapshot, threadKey), ...pending], [snapshot, threadKey, pending])
  const uploadsRef = useRef(uploads)
  uploadsRef.current = uploads

  const batchIds = threadBatchIds(snapshot, threadKey).join(' ')
  useEffect(() => {
    for (const id of batchIds.split(' ')) {
      if (id && !uploadCenter.snapshot().items[id]) void uploadCenter.loadItems(id)
    }
  }, [batchIds])

  useEffect(() => {
    for (const item of threadItems(snapshot, threadKey)) {
      if (item.state === 'failed' && item.error && !warned.current.has(item.id)) {
        warned.current.add(item.id)
        warn(copyOf(fileReceiverCopy).uploadFailed(item.name), item.error)
      }
      if (item.state !== 'done' || !item.assetId) continue
      if (delivering.current.has(item.id) || wasDelivered(item.id)) continue
      const assetId = item.assetId
      delivering.current.add(item.id)
      void (async () => {
        const card =
          (await libraryCard(assetId, latest.current.projectId).catch(() => null)) ?? fallbackCard(assetId, item.name)
        if (!hasCardFor(cardsRef.current, card.handoff)) {
          latest.current.addCard({ key: `upload-${item.id}`, ...card, images: [], pick: null, draft: '' })
        }
        markDelivered(item.id)
        delivering.current.delete(item.id)
      })()
    }
  }, [snapshot, threadKey, cardsRef])

  const receive = useCallback<FileTarget>(
    (received) => {
      const plan = planFiles(received, desktopPathOf())
      if (plan.paths.length) latest.current.insertText(pathsText(plan.paths))
      if (plan.folders) warn(copyOf(fileReceiverCopy).folders)
      if (!plan.uploads.length) return
      const room = HANDOFF_CARD_LIMIT - cardsRef.current.length - uploadsRef.current.length
      const taken = plan.uploads.slice(0, Math.max(0, room))
      if (taken.length < plan.uploads.length)
        warn(taken.length ? copyOf(fileReceiverCopy).tooMany : HANDOFF_LIMIT_MESSAGE())
      if (!taken.length) return
      const drafts = taken.map((file) => ({
        key: `pending-${++pendingCount}`,
        name: file.name,
        size: file.size,
        sent: 0,
      }))
      const keys = new Set(drafts.map((draft) => draft.key))
      setPending((current) => [...current, ...drafts])
      const { projectId: project, thread: current } = latest.current
      void (async () => {
        try {
          await ensureLibrary(libraryStatus(latest.current.plugins))
          const roots = await Promise.all(taken.map((file) => received.handles?.get(file) ?? null))
          const result = await uploadCenter.submit(
            taken.map((file, index) => ({
              file,
              folderPath: null,
              root: canPickHandles() ? (roots[index] ?? undefined) : undefined,
            })),
            { kind: 'thread', projectId: project, threadKey, title: current?.title ?? null },
          )
          result.itemIds.forEach((id, index) => {
            const key = drafts[index]?.key
            if (id && key && cancelled.current.has(key)) void uploadCenter.cancel({ item: id })
          })
        } catch (error) {
          warn(
            copyOf(fileReceiverCopy).uploadFailed(taken.map((file) => file.name).join(', ')),
            (error as Error).message,
          )
        } finally {
          for (const key of keys) cancelled.current.delete(key)
          setPending((list) => list.filter((draft) => !keys.has(draft.key)))
        }
      })()
    },
    [cardsRef, threadKey],
  )

  const cancel = useCallback((key: string) => {
    if (key.startsWith('pending-')) {
      cancelled.current.add(key)
      setPending((list) => list.filter((draft) => draft.key !== key))
      return
    }
    void uploadCenter.cancel({ item: key })
  }, [])

  return { uploads, receive, cancel, willUpload: desktopPathOf() === null }
}
