import type { ThreadChangeResponse, TitleSource } from '../../shared/api.ts'
import type { TurnOutcome } from '../agents/types.ts'
import type { Conversations } from '../threads/conversations.ts'
import type { ThreadRecord } from '../threads/store.ts'
import type { TitleMaterial } from './prompt.ts'
import type { Titler } from './titler.ts'

type TitleConversations = Pick<
  Conversations,
  'store' | 'rename' | 'summary' | 'get' | 'turnObservers' | 'createObservers'
>

export interface ThreadTitlesOptions {
  conversations: TitleConversations
  titler: Titler
  projectName: (projectId: string) => string
  failedText: () => string
}

const REPLACEABLE: ReadonlySet<TitleSource> = new Set(['rule', 'auto'])

export function wantsAutoTitle(thread: Pick<ThreadRecord, 'parentId' | 'titleSource' | 'audience'>) {
  return thread.parentId === null && thread.titleSource === 'rule' && !thread.audience
}

export class ThreadTitles {
  readonly #options: ThreadTitlesOptions
  readonly #refine = new Set<string>()
  readonly #pending = new Set<Promise<unknown>>()

  constructor(options: ThreadTitlesOptions) {
    this.#options = options
    options.conversations.createObservers.add((thread, opening) => {
      if (!this.#options.titler.enabled || !wantsAutoTitle(thread)) return
      this.#track(this.#first(thread, opening))
    })
    options.conversations.turnObservers.add((thread, _turnId, outcome) => this.#turnEnded(thread, outcome))
  }

  #track<T>(promise: Promise<T>) {
    this.#pending.add(promise)
    void promise.finally(() => this.#pending.delete(promise))
    return promise
  }

  async idle() {
    while (this.#pending.size) await Promise.allSettled([...this.#pending])
  }

  #material(thread: ThreadRecord, message: { text: string; cards: readonly string[] }, reply?: string | null) {
    const material: TitleMaterial = {
      language: thread.language,
      project: this.#options.projectName(thread.projectId),
      message: message.text,
      cards: message.cards,
      ...(reply ? { reply } : {}),
    }
    return material
  }

  #apply(threadId: string, title: string, sources: ReadonlySet<TitleSource>) {
    const current = this.#options.conversations.store.get(threadId)
    if (!current || !sources.has(current.titleSource)) return false
    this.#options.conversations.rename(threadId, title, 'auto')
    return true
  }

  async #first(thread: ThreadRecord, opening: { text: string; cards: string[] }) {
    const result = await this.#options.titler.generate(thread, this.#material(thread, opening))
    if (!result) return
    if (!this.#apply(thread.id, result.title, new Set(['rule']))) return
    if (!result.needsRefinement) return
    if (this.#options.conversations.store.lastTurn(thread.id)?.outcome === 'completed') await this.#refineNow(thread.id)
    else this.#refine.add(thread.id)
  }

  #turnEnded(thread: ThreadRecord, outcome: TurnOutcome) {
    if (!this.#refine.has(thread.id)) return
    if (outcome.status !== 'completed') return
    this.#refine.delete(thread.id)
    if (!this.#options.titler.enabled) return
    this.#track(this.#refineNow(thread.id))
  }

  async #refineNow(threadId: string) {
    this.#refine.delete(threadId)
    const thread = this.#options.conversations.store.get(threadId)
    const message = this.#options.conversations.store.firstMessage(threadId)
    if (!thread || !message || !REPLACEABLE.has(thread.titleSource)) return
    const reply = this.#options.conversations.store.firstReply(threadId)
    const result = await this.#options.titler.generate(thread, this.#material(thread, message, reply))
    if (result) this.#apply(threadId, result.title, REPLACEABLE)
  }

  async retitle(threadId: string): Promise<ThreadChangeResponse> {
    const conversations = this.#options.conversations
    const thread = conversations.store.get(threadId)
    if (!thread) return { ok: false, error: this.#options.failedText() }
    const message = conversations.store.firstMessage(threadId)
    if (!message) return { ok: false, error: this.#options.failedText() }
    this.#refine.delete(threadId)
    const reply = conversations.store.firstReply(threadId)
    const result = await this.#track(this.#options.titler.generate(thread, this.#material(thread, message, reply)))
    if (!result || !conversations.store.get(threadId)) return { ok: false, error: this.#options.failedText() }
    return { ok: true, thread: conversations.rename(threadId, result.title, 'auto') }
  }
}
