import { useEffect, useRef } from 'react'

export function useTicker(element: HTMLMediaElement | null, playing: boolean, onTick: (time: number) => void) {
  const tick = useRef(onTick)
  tick.current = onTick
  useEffect(() => {
    if (!playing || !element) return
    let frame = 0
    const run = () => {
      tick.current(element.currentTime)
      frame = requestAnimationFrame(run)
    }
    frame = requestAnimationFrame(run)
    return () => cancelAnimationFrame(frame)
  }, [element, playing])
}
