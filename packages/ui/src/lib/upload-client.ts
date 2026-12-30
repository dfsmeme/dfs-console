import {
  OWN_UPLOADS_KEY,
  parseUploadResult,
  type UploadReply,
  type UploadTarget,
  VIEW_OPEN_UPLOADS,
  VIEW_UPLOAD,
} from '@dfs/contracts/uploads'
import type { PickedFile } from './pick-files'
import { type SubmitResult, UploadCenter } from './upload-center'
import { rootsOf } from './upload-handles'

let requestCount = 0

export class UploadClient {
  readonly center: UploadCenter
  readonly embedded: boolean
  #open = false
  readonly #listeners = new Set<() => void>()

  constructor(base: string) {
    this.embedded = typeof window !== 'undefined' && window.top !== window && !(OWN_UPLOADS_KEY in window)
    this.center = new UploadCenter({ base })
  }

  get open() {
    return this.#open
  }

  subscribeOpen = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  setOpen(open: boolean) {
    if (open === this.#open) return
    this.#open = open
    for (const listener of this.#listeners) listener()
  }

  showPanel() {
    if (this.embedded) window.top?.postMessage({ method: VIEW_OPEN_UPLOADS }, location.origin)
    else this.setOpen(true)
  }

  async submit(files: readonly PickedFile[], target: UploadTarget): Promise<SubmitResult> {
    if (!this.embedded) return this.center.submit(files, target)
    const top = window.top
    if (!top) throw new Error('no top window')
    const id = `upload-${Date.now()}-${++requestCount}`
    const reply = await new Promise<UploadReply>((resolve) => {
      const onMessage = (event: MessageEvent) => {
        if (event.source !== top || event.origin !== location.origin) return
        const message = parseUploadResult(event.data)
        if (message?.id !== id) return
        window.removeEventListener('message', onMessage)
        resolve(message.result)
      }
      window.addEventListener('message', onMessage)
      top.postMessage(
        {
          method: VIEW_UPLOAD,
          id,
          params: {
            files: files.map((picked) => picked.file),
            folderPaths: files.map((picked) => picked.folderPath),
            target,
            roots: rootsOf(files),
          },
        },
        location.origin,
      )
    })
    if (!reply.ok) throw new Error(reply.error)
    await this.center.refresh()
    return { batchId: reply.batchId, itemIds: reply.itemIds }
  }
}
