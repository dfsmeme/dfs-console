import { EDIT_FILE, EditDoc, EMPTY_EDIT } from '@dfs/contracts'
import type { EditResponse, EditSaveResponse, RoughCutResponse } from '../../../shared/api'

const SAVE_MS = 400
const SAME_MS = 1000
const HISTORY = 200

export interface EditState {
  phase: 'loading' | 'ready' | 'broken'
  doc: EditDoc
  error: string | null
  unsaved: string | null
  canUndo: boolean
  canRedo: boolean
  epoch: number
}

export interface EditApi {
  load(): Promise<EditResponse>
  save(request: { revision: string; doc: EditDoc; duration?: number | null }): Promise<EditSaveResponse>
  rough(captions: boolean): Promise<RoughCutResponse>
}

export interface EditEvents {
  live(doc: EditDoc): void
  conflict(): void
}

export const DRAG = 'drag'

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function onlyLayers(files: readonly string[]) {
  return files.length > 0 && files.every((file) => file === EDIT_FILE)
}

export class EditStore {
  readonly #api: EditApi
  readonly #events: EditEvents
  readonly #listeners = new Set<() => void>()
  #state: EditState = {
    phase: 'loading',
    doc: EMPTY_EDIT,
    error: null,
    unsaved: null,
    canUndo: false,
    canRedo: false,
    epoch: 0,
  }
  #revision = ''
  #undo: EditDoc[] = []
  #redo: EditDoc[] = []
  #last: { key: string; at: number } | null = null
  #dirty = false
  #duration: number | null = null
  #chosen = 0
  #length = 0
  #saving: Promise<void> | null = null
  #timer: ReturnType<typeof setTimeout> | null = null
  #reads = 0

  constructor(api: EditApi, events: EditEvents) {
    this.#api = api
    this.#events = events
  }

  get = () => this.#state

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  #set(patch: Partial<EditState>) {
    this.#state = { ...this.#state, ...patch, canUndo: this.#undo.length > 0, canRedo: this.#redo.length > 0 }
    for (const listener of this.#listeners) listener()
  }

  #measured(length: number) {
    if (length !== this.#length) this.#chosen = length
    this.#length = length
  }

  #adopt(doc: EditDoc, revision: string, length: number) {
    this.#revision = revision
    this.#chosen = length
    this.#length = length
    this.#undo = []
    this.#redo = []
    this.#last = null
    this.#dirty = false
    this.#set({ phase: 'ready', doc, error: null, unsaved: null, epoch: this.#state.epoch + 1 })
  }

  #broke(error: string) {
    this.#set({ phase: 'broken', error })
    this.#events.live(EMPTY_EDIT)
  }

  async refresh() {
    if (this.#dirty || this.#saving) return
    const read = ++this.#reads
    const answer = await this.#api.load().catch((error): EditResponse => ({ ok: false, error: reasonOf(error) }))
    if (read !== this.#reads || this.#dirty || this.#saving) return
    if (!answer.ok) return this.#broke(answer.error)
    if (answer.revision === this.#revision && this.#state.phase === 'ready') {
      this.#measured(answer.video.duration)
      return
    }
    const first = this.#state.phase === 'loading'
    this.#adopt(answer.doc, answer.revision, answer.video.duration)
    if (!first) this.#events.live(answer.doc)
  }

  change(doc: EditDoc, key: string | null = null) {
    if (this.#state.phase !== 'ready') return false
    const parsed = EditDoc.safeParse(doc)
    if (!parsed.success) return false
    const now = Date.now()
    const same = key !== null && this.#last?.key === key && (key.startsWith(DRAG) || now - this.#last.at < SAME_MS)
    if (!same) this.#undo = [...this.#undo, this.#state.doc].slice(-HISTORY)
    this.#redo = []
    this.#last = key === null ? null : { key, at: now }
    this.#put(parsed.data)
    return true
  }

  undo() {
    const doc = this.#undo.pop()
    if (!doc) return
    this.#redo.push(this.#state.doc)
    this.#last = null
    this.#duration = this.#chosen
    this.#set({ epoch: this.#state.epoch + 1 })
    this.#put(doc)
  }

  redo() {
    const doc = this.#redo.pop()
    if (!doc) return
    this.#undo.push(this.#state.doc)
    this.#last = null
    this.#duration = this.#chosen
    this.#set({ epoch: this.#state.epoch + 1 })
    this.#put(doc)
  }

  setDuration(seconds: number) {
    if (this.#state.phase !== 'ready' || !(seconds > 0)) return
    this.#duration = seconds
    this.#chosen = seconds
    this.#later()
  }

  #put(doc: EditDoc) {
    this.#set({ doc })
    this.#events.live(doc)
    this.#later()
  }

  #later() {
    this.#dirty = true
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.flush(), SAVE_MS)
  }

  async flush(): Promise<void> {
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = null
    if (this.#saving) await this.#saving
    if (!this.#dirty) return
    this.#saving = this.#save()
    await this.#saving
    this.#saving = null
    if (this.#dirty && this.#state.unsaved === null) this.#later()
  }

  async #save() {
    const { doc } = this.#state
    const duration = this.#duration
    this.#dirty = false
    this.#duration = null
    try {
      const answer = await this.#api.save({ revision: this.#revision, doc, duration })
      if (answer.ok) {
        this.#revision = answer.revision
        this.#length = answer.video.duration
        if (this.#state.unsaved) this.#set({ unsaved: null })
        return
      }
      if (!answer.conflict) return this.#failed(answer.error, duration)
      const latest = await this.#api.load()
      if (!latest.ok) return this.#broke(latest.error)
      this.#adopt(latest.doc, latest.revision, latest.video.duration)
      this.#events.live(latest.doc)
      this.#events.conflict()
    } catch (error) {
      this.#failed(reasonOf(error), duration)
    }
  }

  #failed(reason: string, duration: number | null) {
    this.#dirty = true
    this.#duration ??= duration
    this.#set({ unsaved: reason })
  }

  async rough(captions: boolean) {
    await this.flush()
    const answer = await this.#api.rough(captions)
    if (!answer.ok) throw new Error(answer.error)
    this.#adopt(answer.doc, answer.revision, answer.video.duration)
    this.#events.live(answer.doc)
    return answer.notes
  }
}
