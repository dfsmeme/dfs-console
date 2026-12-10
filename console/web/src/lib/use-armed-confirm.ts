import { useCallback, useEffect, useRef, useState } from 'react'

export const CONFIRM_TIMEOUT_MS = 5000
const TICK_MS = 250

export function secondsLeft(deadline: number, now: number) {
  return Math.max(0, Math.ceil((deadline - now) / 1000))
}

export function armedLabel(text: string, left: number) {
  return left > 0 ? `${text} ${left}` : text
}

export function useArmedConfirm<T extends HTMLElement>(busy: boolean) {
  const [deadline, setDeadline] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const ref = useRef<T>(null)
  const armed = deadline !== null

  useEffect(() => {
    if (deadline === null || busy) return
    const disarm = () => setDeadline(null)
    const timer = setTimeout(disarm, Math.max(0, deadline - Date.now()))
    const tick = setInterval(() => setNow(Date.now()), TICK_MS)
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) disarm()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') disarm()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      clearTimeout(timer)
      clearInterval(tick)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [deadline, busy])

  useEffect(() => {
    if (armed) ref.current?.focus({ preventScroll: true })
  }, [armed])

  const left = deadline === null ? 0 : secondsLeft(deadline, now)
  return {
    armed,
    left,
    label: (text: string) => armedLabel(text, left),
    ref,
    arm: useCallback(() => {
      const at = Date.now()
      setNow(at)
      setDeadline(at + CONFIRM_TIMEOUT_MS)
    }, []),
    disarm: useCallback(() => setDeadline(null), []),
  }
}
