import { useCallback, useMemo, useRef, useState } from 'react'

export interface Selectable {
  id: string
}

export interface PickKeys {
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
}

export type PickGesture = 'open' | 'toggle' | 'range'

export function pickGesture(keys: PickKeys, active: boolean): PickGesture {
  if (active && keys.shiftKey) return 'range'
  return active || keys.ctrlKey || keys.metaKey ? 'toggle' : 'open'
}

export function rangeBetween(ids: readonly string[], from: string | null, to: string) {
  const end = ids.indexOf(to)
  const start = from === null ? -1 : ids.indexOf(from)
  if (end < 0) return []
  if (start < 0) return [to]
  return ids.slice(Math.min(start, end), Math.max(start, end) + 1)
}

export type Picked<T> = ReadonlyMap<string, T>

export function toggledPick<T extends Selectable>(picked: Picked<T>, item: T): Picked<T> {
  const next = new Map(picked)
  if (!next.delete(item.id)) next.set(item.id, item)
  return next
}

export function addedPicks<T extends Selectable>(picked: Picked<T>, items: readonly T[]): Picked<T> {
  const next = new Map(picked)
  for (const item of items) next.set(item.id, item)
  return next
}

export function withoutPicks<T>(picked: Picked<T>, gone: ReadonlySet<string>): Picked<T> {
  return new Map([...picked].filter(([id]) => !gone.has(id)))
}

export function refreshedPicks<T extends Selectable>(picked: Picked<T>, items: readonly T[]): Picked<T> {
  const changed = items.filter((item) => picked.has(item.id) && picked.get(item.id) !== item)
  return changed.length ? addedPicks(picked, changed) : picked
}

export function allPicked<T extends Selectable>(picked: Picked<T>, listed: readonly T[]) {
  return listed.length > 0 && listed.every((item) => picked.has(item.id))
}

const NOTHING = new Map<string, never>()

export interface MultiSelect<T extends Selectable> {
  active: boolean
  picked: Picked<T>
  enter: () => void
  exit: () => void
  clear: () => void
  gesture: (item: T, keys: PickKeys, listed: readonly T[]) => boolean
  toggle: (item: T) => void
  add: (items: readonly T[]) => void
  drop: (ids: readonly string[]) => void
  refresh: (items: readonly T[]) => void
}

export function useMultiSelect<T extends Selectable>(): MultiSelect<T> {
  const [active, setActive] = useState(false)
  const [picked, setPicked] = useState<Picked<T>>(NOTHING)
  const anchor = useRef<string | null>(null)
  const enter = useCallback(() => setActive(true), [])
  const clear = useCallback(() => {
    anchor.current = null
    setPicked(NOTHING)
  }, [])
  const exit = useCallback(() => {
    clear()
    setActive(false)
  }, [clear])
  const toggle = useCallback((item: T) => {
    anchor.current = item.id
    setActive(true)
    setPicked((current) => toggledPick(current, item))
  }, [])
  const gesture = useCallback(
    (item: T, keys: PickKeys, listed: readonly T[]) => {
      const kind = pickGesture(keys, active)
      if (kind === 'open') return false
      if (kind === 'toggle') toggle(item)
      else {
        const range = new Set(
          rangeBetween(
            listed.map((each) => each.id),
            anchor.current,
            item.id,
          ),
        )
        anchor.current ??= item.id
        setPicked((current) =>
          addedPicks(
            current,
            listed.filter((each) => range.has(each.id)),
          ),
        )
      }
      return true
    },
    [active, toggle],
  )
  const add = useCallback((items: readonly T[]) => setPicked((current) => addedPicks(current, items)), [])
  const drop = useCallback((ids: readonly string[]) => {
    const gone = new Set(ids)
    if (gone.size) setPicked((current) => withoutPicks(current, gone))
  }, [])
  const refresh = useCallback((items: readonly T[]) => setPicked((current) => refreshedPicks(current, items)), [])
  return useMemo(
    () => ({ active, picked, enter, exit, clear, gesture, toggle, add, drop, refresh }),
    [active, picked, enter, exit, clear, gesture, toggle, add, drop, refresh],
  )
}
