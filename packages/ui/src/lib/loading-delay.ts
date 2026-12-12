import { useEffect, useState } from 'react'

export const LOADING_DELAY_MS = 300

export function revealAfter(reveal: () => void, delay = LOADING_DELAY_MS) {
  const timer = setTimeout(reveal, delay)
  return () => clearTimeout(timer)
}

export function useRevealed(delay = LOADING_DELAY_MS) {
  const [revealed, setRevealed] = useState(false)
  useEffect(() => revealAfter(() => setRevealed(true), delay), [delay])
  return revealed
}
