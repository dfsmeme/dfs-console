import { useCallback, useEffect, useRef, useState } from 'react'

export const ARMED_MS = 5000
const TICK_MS = 250

export function secondsLeft(armedAt: number, now: number, ms = ARMED_MS) {
  return Math.max(0, Math.ceil((armedAt + ms - now) / 1000))
}

export function armedText(text: string, left: number) {
  return left > 0 ? `${text} ${left}` : text
}

export function useArmed(ms = ARMED_MS) {
  const [armedAt, setArmedAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const disarm = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setArmedAt(null)
  }, [])
  const arm = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    const at = Date.now()
    setArmedAt(at)
    setNow(at)
    timer.current = setTimeout(() => {
      timer.current = null
      setArmedAt(null)
    }, ms)
  }, [ms])
  useEffect(() => {
    if (armedAt === null) return
    const tick = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(tick)
  }, [armedAt])
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  const armed = armedAt !== null
  const left = armed ? secondsLeft(armedAt, now, ms) : 0
  return { armed, arm, disarm, left, label: (text: string) => armedText(text, left) }
}
