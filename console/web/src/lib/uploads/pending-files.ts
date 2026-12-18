import type { SubmitResult } from '@dfs/ui/lib/upload-center'
import type { UploadDraft } from './card-state'

type WaitingFile = UploadDraft & { target: string }

function awaitingRegistration(item: WaitingFile) {
  return item.batchId === null && !item.attachment
}

export class PendingFiles {
  #items: WaitingFile[] = []
  #listeners = new Set<() => void>()
  #handles = new Map<string, () => void>()

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  snapshot = () => this.#items

  #replace(items: WaitingFile[]) {
    this.#items = items
    for (const listener of this.#listeners) listener()
  }

  add(target: string, files: UploadDraft[]) {
    this.#replace([...this.#items, ...files.map((file) => ({ ...file, target }))])
  }

  submitted(keys: (string | null)[], { batchId, itemIds }: SubmitResult) {
    const removed = new Set(itemIds.filter((id, index): id is string => !!id && !!keys[index]))
    const mapped = this.#items.map((item): WaitingFile => {
      const index = keys.indexOf(item.key)
      if (index < 0) return item
      const id = itemIds[index]
      if (id) removed.delete(id)
      if (!item.target) return item
      if (!batchId || !id) return { ...item, attachment: 'failed' }
      return { ...item, key: id, batchId, attachment: undefined }
    })
    this.#replace(
      mapped.filter(
        (item, index) =>
          !item.batchId ||
          mapped.findLastIndex((other) => item.target === other.target && item.key === other.key) === index,
      ),
    )
    return [...removed]
  }

  owns(target: string, batchId: string | null, id: string) {
    return (
      !!batchId && this.#items.some((item) => item.target === target && item.batchId === batchId && item.key === id)
    )
  }

  drafts(target: string, uploads: UploadDraft[]): UploadDraft[] {
    const pending = this.#items.filter((item) => item.target === target)
    if (!target) return [...uploads, ...pending]
    return pending.map((item) => {
      if (!item.batchId) return item
      return uploads.find((upload) => upload.key === item.key && upload.batchId === item.batchId) ?? item
    })
  }

  remove(target: string, batchId: string | null, key: string) {
    const item = this.#items.find((item) => item.target === target && item.batchId === batchId && item.key === key)
    if (!item) return false
    this.#release(key)
    this.#replace(this.#items.filter((entry) => entry !== item))
    return true
  }

  #release(key: string) {
    this.#handles.get(key)?.()
    this.#handles.delete(key)
  }

  finish(keys: Set<string>, failed: boolean) {
    for (const key of keys) this.#release(key)
    this.#replace(
      failed
        ? this.#items.map((item) => (keys.has(item.key) ? { ...item, attachment: 'failed' } : item))
        : this.#items.filter((item) => !keys.has(item.key)),
    )
  }

  interrupt(target: string) {
    const keys = this.#items
      .filter((item) => item.target === target && awaitingRegistration(item))
      .map((item) => item.key)
    if (keys.length) this.finish(new Set(keys), true)
  }

  async handle(key: string, handle?: Promise<FileSystemHandle | null>) {
    if (!handle || !this.has(key)) return null
    try {
      return await Promise.race([handle, new Promise<null>((resolve) => this.#handles.set(key, () => resolve(null)))])
    } finally {
      this.#handles.delete(key)
    }
  }

  has(key: string) {
    return this.#items.some((item) => item.key === key && awaitingRegistration(item))
  }
}
