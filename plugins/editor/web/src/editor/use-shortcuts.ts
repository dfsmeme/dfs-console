import { useEffect, useRef } from 'react'

export interface ShortcutHandlers {
  toggle: (gesture: KeyboardEvent) => void
  step: (frames: number) => void
  stepSeconds: (seconds: number) => void
  toStart: () => void
  toEnd: () => void
  faster: () => void
  slower: () => void
  previousPanel: () => void
  nextPanel: () => void
}

function isEditable(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return (
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.closest('[role="listbox"],[role="combobox"],[role="switch"],[role="menu"]') !== null
  )
}

export function actionFor(key: string, shift: boolean, h: ShortcutHandlers): ((event: KeyboardEvent) => void) | null {
  switch (key) {
    case ' ':
      return h.toggle
    case 'ArrowLeft':
      return () => (shift ? h.stepSeconds(-1) : h.step(-1))
    case 'ArrowRight':
      return () => (shift ? h.stepSeconds(1) : h.step(1))
    case 'Home':
      return h.toStart
    case 'End':
      return h.toEnd
    case '<':
      return h.slower
    case '>':
      return h.faster
    case '[':
      return h.previousPanel
    case ']':
      return h.nextPanel
    default:
      return null
  }
}

export function useShortcuts(handlers: ShortcutHandlers) {
  const ref = useRef(handlers)
  ref.current = handlers
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || isEditable(event.target)) return
      const action = actionFor(event.key, event.shiftKey, ref.current)
      if (!action) return
      event.preventDefault()
      action(event)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
