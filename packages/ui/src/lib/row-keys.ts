import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ROW_MENU_ATTR, rowOrder } from './marquee'

type Handlers = Record<string, (...args: never[]) => unknown>

export function useSteady<T extends Handlers>(handlers: T): T {
  const latest = useRef(handlers)
  latest.current = handlers
  const [steady] = useState(
    () =>
      Object.fromEntries(
        Object.keys(handlers).map((key) => [key, (...args: never[]) => latest.current[key]?.(...args)]),
      ) as T,
  )
  return steady
}

function stepOf(key: string, columns: number) {
  if (key === 'ArrowDown') return columns
  if (key === 'ArrowUp') return -columns
  if (columns > 1 && key === 'ArrowRight') return 1
  if (columns > 1 && key === 'ArrowLeft') return -1
  return 0
}

export type RowKey = Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'preventDefault'>

export function rowStep(event: RowKey, order: readonly string[], id: string, columns = 1) {
  const step = stepOf(event.key, columns)
  if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null
  event.preventDefault()
  return order[order.indexOf(id) + step] ?? null
}

export function tabRow(order: readonly string[], current: string | null) {
  return current !== null && order.includes(current) ? current : (order[0] ?? null)
}

const STOPS = 'button, input, a[href], [tabindex]'

function useRowStops(ref: RefObject<HTMLElement | null>, current: string | null) {
  const [muted] = useState(() => new WeakMap<HTMLElement, string | null>())
  useLayoutEffect(() => {
    const list = ref.current
    if (!list) return
    let at = current
    const sync = () => {
      const open = tabRow(rowOrder(list), at)
      for (const row of list.querySelectorAll(`[${ROW_MENU_ATTR}]`)) {
        const inside = row.getAttribute(ROW_MENU_ATTR) === open
        for (const stop of row.querySelectorAll<HTMLElement>(STOPS)) {
          if (!inside && stop.tabIndex >= 0) {
            muted.set(stop, stop.getAttribute('tabindex'))
            stop.tabIndex = -1
          } else if (inside && muted.has(stop)) {
            const kept = muted.get(stop)
            muted.delete(stop)
            if (kept) stop.setAttribute('tabindex', kept)
            else stop.removeAttribute('tabindex')
          }
        }
      }
    }
    const onFocus = (event: FocusEvent) => {
      const row = event.target instanceof Element ? event.target.closest(`[${ROW_MENU_ATTR}]`) : null
      const id = row?.getAttribute(ROW_MENU_ATTR)
      if (!id || id === at) return
      at = id
      sync()
    }
    sync()
    const added = new MutationObserver(sync)
    added.observe(list, { childList: true, subtree: true })
    list.addEventListener('focusin', onFocus)
    return () => {
      added.disconnect()
      list.removeEventListener('focusin', onFocus)
    }
  }, [ref, current, muted])
}

export type StepRow = (id: string, cell?: string) => void

export function useRowKeys(
  ref: RefObject<HTMLElement | null>,
  current: string | null,
  onStep: StepRow,
  columns: () => number = () => 1,
) {
  useRowStops(ref, current)
  const act = useSteady({ onStep, columns })
  useEffect(() => {
    const list = ref.current
    if (!list) return
    const onKey = (event: KeyboardEvent) => {
      const at = event.target
      if (event.defaultPrevented || !(at instanceof Element) || !at.matches('button, [role="checkbox"]')) return
      const id = at.closest(`[${ROW_MENU_ATTR}]`)?.getAttribute(ROW_MENU_ATTR)
      const next = id ? rowStep(event, rowOrder(list), id, act.columns()) : null
      if (next) act.onStep(next, at.closest<HTMLElement>('[data-cell]')?.dataset.cell)
    }
    list.addEventListener('keydown', onKey)
    return () => list.removeEventListener('keydown', onKey)
  }, [ref, act])
}

const LAYER = '[role="dialog"], [role="menu"]'
const LAYER_WAIT_MS = 1000

function stopIn(row: HTMLElement, cell?: string) {
  const at = cell ? row.querySelector<HTMLElement>(`[data-cell="${cell}"]`) : null
  const button = at?.matches('button') ? at : at?.querySelector('button')
  return button?.getClientRects().length ? button : row.querySelector<HTMLElement>(':scope > button')
}

export function focusRow(rowId: string, cell?: string) {
  const until = performance.now() + LAYER_WAIT_MS
  const focus = () => {
    const row = document.getElementById(rowId)
    if (row) stopIn(row, cell)?.focus({ preventScroll: true })
  }
  const attempt = () => {
    if (!document.querySelector(LAYER)) requestAnimationFrame(focus)
    else if (performance.now() < until) requestAnimationFrame(attempt)
  }
  requestAnimationFrame(attempt)
}
