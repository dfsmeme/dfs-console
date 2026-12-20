import { useEffect, useRef, useState } from 'react'
import { ownerOfSearch } from './app-url'
import type { Failure } from './failure'
import { registerUnsaved } from './page-version'
import { pluginId } from './plugin-page'
import type { BoardOp, BoardWrite } from './use-board'

export interface CellKey {
  id: string
  field: string
}

interface CellTarget {
  value: string
  version: number
}

interface Stored<K> {
  key: K
  text: string
  version: number
}

interface DraftCells<K extends CellKey, S> {
  projectId?: string | null
  fields: readonly K['field'][]
  disabled: boolean
  state: S
  target: (state: S, key: K) => CellTarget | null
  write: BoardWrite<S>
  op: (key: K, text: string, version: number) => BoardOp
  label: (key: K) => string
}

export class CellDraft<K extends CellKey> {
  key: K
  text: string
  version: number
  saved?: string
  failure?: Failure & { text: string }
  composing = false
  conflict = false
  pending?: { key: K; text: string }
  next?: { key: K; text: string }

  constructor({ key, text, version }: Stored<K>, saved?: string) {
    this.key = key
    this.text = text
    this.version = version
    this.saved = saved
  }

  get dirty() {
    return Boolean(this.pending) || this.text !== this.saved
  }

  request() {
    const request = { key: this.key, text: this.text }
    if (this.pending) {
      this.next = request
      return false
    }
    this.pending = request
    this.failure = undefined
    this.conflict = false
    return true
  }

  finish(version: number | undefined) {
    const sent = this.pending
    this.pending = undefined
    const next = this.next
    this.next = undefined
    if (!sent || version === undefined) return false
    this.saved = sent.text
    this.version = version
    if (next && next.text !== sent.text) this.pending = next
    return !this.pending && !this.composing && this.key === (next ?? sent).key && this.text === sent.text
  }
}

export interface Cells<K extends CellKey> {
  editing: CellDraft<K> | null
  disabled: boolean
  start: (key: K, target: CellTarget) => void
  discard: (draft: CellDraft<K>) => void
  save: (draft: CellDraft<K>, keepLocal?: boolean) => void
}

function restored<K extends CellKey, S>(storage: string | null, cells: DraftCells<K, S>) {
  try {
    const drafts: Stored<K>[] = JSON.parse((storage && sessionStorage.getItem(storage)) ?? '[]')
    return drafts
      .filter(
        ({ key, text, version }) =>
          typeof key.id === 'string' &&
          cells.fields.includes(key.field) &&
          typeof text === 'string' &&
          Number.isInteger(version) &&
          cells.target(cells.state, key)?.value !== text,
      )
      .map((item) => new CellDraft(item))
  } catch {
    return []
  }
}

export function useCellDrafts<K extends CellKey, S>(cells: DraftCells<K, S>) {
  const { projectId, disabled } = cells
  const storage =
    projectId === undefined
      ? null
      : `${pluginId()}:edits:${projectId ?? location.pathname}:${ownerOfSearch(location.search) ?? ''}`
  const [drafts, setDrafts] = useState(() => restored(storage, cells))
  const [editing, setEditing] = useState<CellDraft<K> | null>(null)
  const latest = useRef(cells)
  latest.current = cells

  useEffect(() => {
    const keep = () => {
      const kept = drafts.filter((draft) => draft.dirty).map(({ key, text, version }) => ({ key, text, version }))
      if (storage) {
        try {
          if (kept.length) sessionStorage.setItem(storage, JSON.stringify(kept))
          else sessionStorage.removeItem(storage)
        } catch {}
      }
      return kept.length > 0
    }
    keep()
    window.addEventListener('pagehide', keep)
    const unregister = registerUnsaved(keep)
    return () => {
      window.removeEventListener('pagehide', keep)
      unregister()
    }
  }, [drafts, storage])

  function start(key: K, target: CellTarget) {
    if (disabled) return
    const draft =
      drafts.find((item) => item.key.id === key.id && item.key.field === key.field) ??
      new CellDraft({ key, text: target.value, version: target.version }, target.value)
    draft.key = key
    setDrafts((now) => [...now.filter((item) => item !== draft && item.dirty), draft])
    setEditing(draft)
  }

  function discard(draft: CellDraft<K>) {
    draft.next = undefined
    setDrafts((now) => now.filter((item) => item !== draft))
    setEditing((now) => (now === draft ? null : now))
  }

  async function save(draft: CellDraft<K>, keepLocal = false) {
    if (disabled || draft.composing || (draft.conflict && !keepLocal)) return
    const version = keepLocal ? cells.target(cells.state, draft.key)?.version : undefined
    if (!draft.dirty && !keepLocal) return discard(draft)
    if (!draft.request()) return
    if (version !== undefined) draft.version = version
    setDrafts((now) => [...now])
    while (draft.pending) {
      const { write, op, label, target, disabled } = latest.current
      const { key, text } = draft.pending
      if (disabled) {
        draft.finish(undefined)
        break
      }
      const response = await write([op(key, text, draft.version)], label(key), {
        onFailure: (failure) => {
          draft.failure = { ...failure, text }
        },
      })
      draft.conflict = Boolean(response && !response.ok && response.conflict)
      if (draft.finish(response?.ok ? target(response.state, key)?.version : undefined)) return discard(draft)
    }
    setDrafts((now) => [...now])
  }

  const failed = drafts.filter((draft) => draft !== editing && !draft.pending && draft.dirty)
  return { editing, disabled, start, discard, save, failed }
}
