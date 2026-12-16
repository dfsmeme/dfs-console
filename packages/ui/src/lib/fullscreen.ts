import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

const IDLE_MS = 2000
const DOUBLE_CLICK_MS = 220
const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'
const CONTROL = 'button, a[href], [role="button"], [role="menuitem"], [role="option"], [role="tab"], [role="slider"]'

function subscribe(onChange: () => void) {
  document.addEventListener('fullscreenchange', onChange)
  return () => document.removeEventListener('fullscreenchange', onChange)
}

const shownElement = () => document.fullscreenElement

export function fullscreenSupported(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.fullscreenEnabled === true &&
    typeof HTMLElement.prototype.requestFullscreen === 'function'
  )
}

export const fullscreenContainer = {
  get current(): HTMLElement | null {
    return typeof document === 'undefined' ? null : (document.fullscreenElement as HTMLElement | null)
  },
}

export function typingIn(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(EDITABLE) !== null
}

export function isPlayKey(event: KeyboardEvent, player: Element | null): boolean {
  if (event.key !== ' ' || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return false
  if (typingIn(event.target)) return false
  const control = event.target instanceof Element ? event.target.closest(CONTROL) : null
  return control === null || (player?.contains(control) === true && control.getAttribute('role') !== 'slider')
}

export interface Fullscreen {
  ref: (element: HTMLElement | null) => void
  element: HTMLElement | null
  active: boolean
  supported: boolean
  toggle: () => void
}

export function useFullscreen(): Fullscreen {
  const [element, setElement] = useState<HTMLElement | null>(null)
  const shown = useSyncExternalStore(subscribe, shownElement, () => null)
  const toggle = useCallback(() => {
    if (!element) return
    if (document.fullscreenElement === element) void document.exitFullscreen().catch(() => {})
    else void element.requestFullscreen().catch(() => {})
  }, [element])
  return {
    ref: setElement,
    element,
    active: element !== null && shown === element,
    supported: fullscreenSupported(),
    toggle,
  }
}

export function useFullscreenKey(fullscreen: Fullscreen, enabled = true) {
  const toggle = useRef(fullscreen.toggle)
  toggle.current = fullscreen.toggle
  const on = enabled && fullscreen.supported
  useEffect(() => {
    if (!on) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key !== 'f' && event.key !== 'F') return
      if (typingIn(event.target)) return
      event.preventDefault()
      toggle.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [on])
}

export interface StageClicker<E> {
  click: (event: E & { detail: number }) => void
  cancel: () => void
}

export function stageClicker<E>(
  single: (event: E) => void,
  toggle: () => void,
  double: () => boolean,
  wait = DOUBLE_CLICK_MS,
): StageClicker<E> {
  let timer: ReturnType<typeof setTimeout> | null = null
  const cancel = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  return {
    cancel,
    click: (event) => {
      if (!double()) {
        single(event)
        return
      }
      cancel()
      if (event.detail >= 2) {
        toggle()
        return
      }
      timer = setTimeout(() => {
        timer = null
        single(event)
      }, wait)
    },
  }
}

export function useStageClick<E extends { detail: number }>(
  single: (event: E) => void,
  fullscreen: Fullscreen,
  double = true,
) {
  const latest = useRef({ single, fullscreen, double })
  latest.current = { single, fullscreen, double }
  const [clicker] = useState(() =>
    stageClicker<E>(
      (event) => latest.current.single(event),
      () => latest.current.fullscreen.toggle(),
      () => latest.current.fullscreen.supported && latest.current.double,
    ),
  )
  useEffect(() => clicker.cancel, [clicker])
  return clicker.click
}

export function useIdle(fullscreen: Fullscreen): boolean {
  const [idle, setIdle] = useState(false)
  const { active } = fullscreen
  useEffect(() => {
    if (!active) {
      setIdle(false)
      return
    }
    let timer: ReturnType<typeof setTimeout> | null = null
    let onBar = false
    const wake = (event?: Event) => {
      if (event?.target instanceof Element) onBar = event.target.closest('[data-fullscreen-bar]') !== null
      setIdle(false)
      if (timer) clearTimeout(timer)
      timer = onBar ? null : setTimeout(() => setIdle(true), IDLE_MS)
    }
    wake()
    document.addEventListener('pointermove', wake)
    document.addEventListener('pointerdown', wake)
    document.addEventListener('keydown', wake)
    return () => {
      if (timer) clearTimeout(timer)
      document.removeEventListener('pointermove', wake)
      document.removeEventListener('pointerdown', wake)
      document.removeEventListener('keydown', wake)
    }
  }, [active])
  return active && idle
}

function screenPixels(): number {
  return typeof window === 'undefined' ? 0 : window.screen.width * window.devicePixelRatio
}

export function blurryInFullscreen(
  active: boolean,
  shownWidth: number | null,
  originalWidth: number | null,
  screenWidth = screenPixels(),
): boolean {
  if (!active || !shownWidth || !originalWidth) return false
  return originalWidth > shownWidth && screenWidth > shownWidth
}

export const FULLSCREEN_ROOT = 'dark relative gap-0 bg-black text-foreground'
export const FULLSCREEN_IDLE = 'cursor-none [&_*]:cursor-none'
export const FULLSCREEN_BAR =
  'absolute inset-x-0 bottom-0 z-10 flex flex-col gap-2 bg-gradient-to-t from-black/85 via-black/60 to-transparent px-4 pt-12 pb-3 transition-opacity duration-200'
