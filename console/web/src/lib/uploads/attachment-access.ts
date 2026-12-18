import { PendingFiles } from './pending-files'

export class AttachmentAccess {
  readonly files: PendingFiles
  readonly threadKey: string
  readonly #expiresAt: number
  #enabled = false
  #waiters: Set<() => void> | null = null

  constructor(threadKey: string, expiresAt: number, files = new PendingFiles()) {
    this.files = files
    this.threadKey = threadKey
    this.#expiresAt = expiresAt
  }

  update(state: 'checking' | 'verified' | 'closed') {
    this.#enabled = state === 'verified'
    if (state === 'closed' && this.threadKey) this.files.interrupt(this.threadKey)
    if (state === 'checking') {
      this.#waiters ??= new Set()
    } else {
      if (this.#waiters) for (const resume of this.#waiters) resume()
      this.#waiters = null
    }
  }

  allowed() {
    return this.#enabled && !!this.threadKey && this.#expiresAt > Date.now()
  }

  async waitForCheck() {
    while (this.#waiters) await new Promise<void>((resume) => this.#waiters?.add(resume))
  }
}
