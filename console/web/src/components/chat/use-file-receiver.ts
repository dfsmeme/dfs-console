import { copyOf } from '@dfs/contracts'
import { UPLOAD_LEASE_MS } from '@dfs/contracts/uploads'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { canPickHandles } from '@dfs/ui/lib/upload-handles'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { desktopPathOf, planFiles, type Received } from '@/lib/file-drop'
import { pathsText } from '@/lib/file-paths'
import { useGlobalPlugins } from '@/lib/global-plugins'
import { HANDOFF_LIMIT_MESSAGE, type HandoffDraft } from '@/lib/handoff'
import { type UploadDraft, uploadDrafts } from '@/lib/uploads/card-state'
import {
  markDelivered,
  newThreadKey,
  threadBatchIds,
  threadItems,
  uploadCenter,
  wasDelivered,
} from '@/lib/uploads/center'
import { ensureLibrary, fallbackCard, libraryCard, libraryStatus } from '@/lib/uploads/library'
import { HANDOFF_CARD_LIMIT } from '../../../../shared/api'
import { fileReceiverCopy } from '../../copy/components/chat/file-receiver'

export type { UploadDraft }

export type FileTarget = (received: Received) => void

let pendingCount = 0

function warn(title: string, description?: string) {
  toastManager.add({ title, ...(description ? { description } : {}), type: 'warning' })
}

export function useFileReceiver({
  projectId,
  thread,
  generation,
  cardsRef,
  addCard,
  insertText,
}: {
  generation: string | null
  projectId: string | null
  thread: { id: string; title: string } | null
  cardsRef: { readonly current: HandoffDraft[] }
  addCard: (card: HandoffDraft, id: string) => Promise<boolean>
  insertText: (text: string) => void
}) {
  const plugins = useGlobalPlugins()
  const snapshot = useSyncExternalStore(uploadCenter.subscribe, uploadCenter.snapshot)
  const draftKey = newThreadKey(projectId, generation)
  const threadKey = thread?.id ?? draftKey
  const threadKeys = useMemo(
    () => (generation !== null && threadKey !== draftKey ? [threadKey, draftKey] : [threadKey]),
    [threadKey, draftKey, generation],
  )
  const [pending, setPending] = useState<UploadDraft[]>([])
  const cancelled = useRef(new Set<string>())
  const delivering = useRef(new Set<string>())
  const warned = useRef(new Set<string>())
  const latest = useRef({ projectId, thread, plugins, insertText })
  latest.current = { projectId, thread, plugins, insertText }

  const uploads = useMemo(() => [...uploadDrafts(snapshot, threadKeys), ...pending], [snapshot, threadKeys, pending])
  const uploadsRef = useRef(uploads)
  uploadsRef.current = uploads

  const batchIds = threadBatchIds(snapshot, threadKeys).join(' ')
  useEffect(() => {
    for (const id of batchIds.split(' ')) {
      if (id && !uploadCenter.snapshot().items[id]) void uploadCenter.loadItems(id)
    }
  }, [batchIds])

  const elsewhere = uploads
    .filter((upload) => upload.status === 'sending' && upload.batchId && !snapshot.local[upload.key])
    .map((upload) => `${upload.batchId}:${upload.sent}`)
    .join(' ')
  useEffect(() => {
    if (!elsewhere) return
    const timer = setTimeout(() => {
      for (const entry of new Set(elsewhere.split(' ').map((part) => part.split(':')[0] as string)))
        void uploadCenter.loadItems(entry)
    }, UPLOAD_LEASE_MS + 1000)
    return () => clearTimeout(timer)
  }, [elsewhere])

  useEffect(() => {
    for (const item of threadItems(snapshot, threadKeys)) {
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
        try {
          if (await addCard({ key: `upload-${item.id}`, ...card, images: [], pick: null, draft: '' }, item.id))
            markDelivered(item.id)
          else warn(HANDOFF_LIMIT_MESSAGE())
        } catch (error) {
          warn((error as Error).message)
        } finally {
          delivering.current.delete(item.id)
        }
      })()
    }
  }, [snapshot, threadKeys, addCard])

  const receive = useCallback<FileTarget>(
    (received) => {
      const plan = planFiles(received, desktopPathOf())
      if (plan.paths.length) latest.current.insertText(pathsText(plan.paths))
      if (plan.folders) warn(copyOf(fileReceiverCopy).folders)
      if (!plan.uploads.length) return
      const replaced = uploadsRef.current.filter(
        (upload) =>
          (upload.status === 'stopped' || upload.status === 'expired') &&
          !upload.resumable &&
          upload.batchId !== null &&
          plan.uploads.some((file) => file.name === upload.name && file.size === upload.size),
      )
      const room = HANDOFF_CARD_LIMIT - cardsRef.current.length - uploadsRef.current.length + replaced.length
      const taken = plan.uploads.slice(0, Math.max(0, room))
      if (taken.length < plan.uploads.length)
        warn(taken.length ? copyOf(fileReceiverCopy).tooMany : HANDOFF_LIMIT_MESSAGE())
      if (!taken.length) return
      const drafts = taken.map(
        (file): UploadDraft => ({
          key: `pending-${++pendingCount}`,
          name: file.name,
          size: file.size,
          sent: 0,
          status: 'waiting',
          error: null,
          batchId: null,
          resumable: false,
        }),
      )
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
          for (const upload of replaced)
            if (!result.itemIds.includes(upload.key)) void uploadCenter.cancel({ item: upload.key })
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

  const resume = useCallback((key: string) => void uploadCenter.resume({ item: key }), [])

  return { uploads, receive, cancel, resume, willUpload: desktopPathOf() === null }
}
