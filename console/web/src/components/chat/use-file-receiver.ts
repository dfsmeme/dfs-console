import { copyOf } from '@dfs/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toastManager } from '@/components/ui/toast'
import { desktopPathOf, planFiles, type Received } from '@/lib/file-drop'
import { pathsText } from '@/lib/file-paths'
import { useGlobalPlugins } from '@/lib/global-plugins'
import { HANDOFF_LIMIT_MESSAGE, type HandoffDraft } from '@/lib/handoff'
import {
  ensureLibrary,
  fallbackCard,
  hasCardFor,
  libraryCard,
  libraryStatus,
  UploadCancelled,
  uploadToLibrary,
} from '@/lib/library-upload'
import { HANDOFF_CARD_LIMIT } from '../../../../shared/api'
import { fileReceiverCopy } from '../../copy/components/chat/file-receiver'

export interface UploadDraft {
  key: string
  name: string
  size: number
  sent: number
}

export type FileTarget = (received: Received) => void

let uploadCount = 0

function warn(title: string, description?: string) {
  toastManager.add({ title, ...(description ? { description } : {}), type: 'warning' })
}

export function useFileReceiver({
  projectId,
  cardsRef,
  addCard,
  insertText,
}: {
  projectId: string | null
  cardsRef: { readonly current: HandoffDraft[] }
  addCard: (card: HandoffDraft) => boolean
  insertText: (text: string) => void
}) {
  const plugins = useGlobalPlugins()
  const [uploads, setUploads] = useState<UploadDraft[]>([])
  const uploadsRef = useRef(uploads)
  uploadsRef.current = uploads
  const controllers = useRef(new Map<string, AbortController>())
  const latest = useRef({ projectId, plugins, addCard, insertText })
  latest.current = { projectId, plugins, addCard, insertText }

  useEffect(() => {
    const running = controllers.current
    return () => {
      for (const controller of running.values()) controller.abort()
    }
  }, [])

  const update = useCallback((next: (current: UploadDraft[]) => UploadDraft[]) => {
    setUploads((current) => {
      const value = next(current)
      uploadsRef.current = value
      return value
    })
  }, [])

  const upload = useCallback(
    async (file: File, ready: Promise<boolean>) => {
      const key = `upload-${++uploadCount}`
      const controller = new AbortController()
      controllers.current.set(key, controller)
      update((current) => [...current, { key, name: file.name, size: file.size, sent: 0 }])
      try {
        if (!(await ready)) return
        const assetId = await uploadToLibrary(file, {
          projectId: latest.current.projectId,
          signal: controller.signal,
          onProgress: (sent) =>
            update((current) => current.map((entry) => (entry.key === key ? { ...entry, sent } : entry))),
        })
        const card =
          (await libraryCard(assetId, latest.current.projectId).catch(() => null)) ?? fallbackCard(assetId, file.name)
        if (!controller.signal.aborted && !hasCardFor(cardsRef.current, card.handoff)) {
          latest.current.addCard({ key, ...card, images: [], pick: null, draft: '' })
        }
      } catch (error) {
        if (!(error instanceof UploadCancelled))
          warn(copyOf(fileReceiverCopy).uploadFailed(file.name), (error as Error).message)
      } finally {
        controllers.current.delete(key)
        update((current) => current.filter((entry) => entry.key !== key))
      }
    },
    [cardsRef, update],
  )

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
      const ready = ensureLibrary(libraryStatus(latest.current.plugins)).then(
        () => true,
        (error: Error) => {
          warn(error.message)
          return false
        },
      )
      for (const file of taken) void upload(file, ready)
    },
    [cardsRef, upload],
  )

  const cancel = useCallback((key: string) => controllers.current.get(key)?.abort(), [])

  return { uploads, receive, cancel, willUpload: desktopPathOf() === null }
}
