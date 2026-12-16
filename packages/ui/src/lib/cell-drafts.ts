import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { CellKey, CellReply, CellTarget } from '../components/cell-edit'
import { ownerOfSearch } from './app-url'
import { registerUnsaved } from './page-version'
import { pluginId } from './plugin-page'

export interface CellDraft<K extends CellKey> {
  key: K
  text: string
  version: number
}

export interface DraftCells<K extends CellKey> {
  projectId: string | null
  fields: readonly K['field'][]
  target: (key: K) => CellTarget | null
  save: (key: K, text: string, version: number) => Promise<CellReply | null>
  editing: K | null
}

function sameCell(a: CellKey, b: CellKey) {
  return a.id === b.id && a.field === b.field
}

export function keptDrafts<K extends CellKey>(
  saved: string | null,
  { fields, target }: Pick<DraftCells<K>, 'fields' | 'target'>,
): CellDraft<K>[] {
  try {
    const drafts: CellDraft<K>[] = JSON.parse(saved ?? '[]')
    return drafts.filter(
      ({ key, text, version }) =>
        typeof key.id === 'string' &&
        fields.includes(key.field) &&
        typeof text === 'string' &&
        Number.isInteger(version) &&
        target(key)?.value !== text,
    )
  } catch {
    return []
  }
}

export function useCellDrafts<K extends CellKey>(cells: DraftCells<K>) {
  const { projectId, editing } = cells
  const storage = `${pluginId()}:edits:${projectId ?? location.pathname}:${ownerOfSearch(location.search) ?? ''}`
  const [failed, setFailed] = useState(() => keptDrafts(sessionStorage.getItem(storage), cells))
  const drafts = useRef(failed)

  function replace(key: K, draft?: CellDraft<K>) {
    const next = drafts.current.filter((item) => !sameCell(item.key, key))
    if (draft) next.push(draft)
    drafts.current = next
    try {
      if (next.length) sessionStorage.setItem(storage, JSON.stringify(next))
      else sessionStorage.removeItem(storage)
    } catch {
      return
    }
  }

  const stash = useEffectEvent(() => {
    if (!editing) return
    const input = document.querySelector<HTMLTextAreaElement>('[data-testid="cell-editor"]')
    const target = cells.target(editing)
    if (
      !input ||
      !target ||
      input.value === target.value ||
      drafts.current.some((d) => sameCell(d.key, editing) && d.text === input.value)
    )
      return
    replace(editing, { key: editing, text: input.value, version: target.version })
  })
  const keep = useEffectEvent(() => {
    stash()
    return drafts.current.length > 0
  })
  useEffect(() => {
    const onHide = () => stash()
    window.addEventListener('pagehide', onHide)
    const unregister = registerUnsaved(() => keep())
    return () => {
      window.removeEventListener('pagehide', onHide)
      unregister()
    }
  }, [])

  function discard(key: K) {
    replace(key)
    setFailed((now) => now.filter((item) => !sameCell(item.key, key)))
  }

  async function save(key: K, text: string, version: number) {
    const draft = { key, text, version }
    replace(key, draft)
    const response = await cells.save(key, text, version)
    if (drafts.current.includes(draft)) {
      if (response?.ok) discard(key)
      else setFailed((now) => [...now.filter((item) => !sameCell(item.key, key)), draft])
    }
    return response
  }
  return { failed, save, discard }
}
