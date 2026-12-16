import { useEffect } from 'react'

export const ACTIVITY_PING_MS = 60_000
const EVENTS = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel'] as const

export function activityThrottle(send: () => void, everyMs = ACTIVITY_PING_MS, now = () => Date.now()) {
  let last = Number.NEGATIVE_INFINITY
  return () => {
    const at = now()
    if (at - last < everyMs) return
    last = at
    send()
  }
}

function sendPing() {
  if (typeof navigator.sendBeacon === 'function' && navigator.sendBeacon('/api/activity')) return
  void fetch('/api/activity', { method: 'POST', credentials: 'same-origin', keepalive: true }).catch(() => {})
}

function listen(target: Window, onActivity: () => void) {
  for (const type of EVENTS) target.addEventListener(type, onActivity, { capture: true, passive: true })
  return () => {
    for (const type of EVENTS) target.removeEventListener(type, onActivity, { capture: true })
  }
}

export function useActivityPing() {
  useEffect(() => {
    const ping = activityThrottle(sendPing)
    const frames = new WeakSet<Window>()
    const stops = [listen(window, ping)]
    const intoFrame = () => {
      const frame = document.activeElement
      if (!(frame instanceof HTMLIFrameElement)) return
      ping()
      let inner: Window | null = null
      try {
        inner = frame.contentWindow
        if (inner && !frames.has(inner) && inner.document) {
          frames.add(inner)
          stops.push(listen(inner, ping))
        }
      } catch {
        inner = null
      }
    }
    window.addEventListener('blur', intoFrame)
    return () => {
      window.removeEventListener('blur', intoFrame)
      for (const stop of stops) stop()
    }
  }, [])
}
