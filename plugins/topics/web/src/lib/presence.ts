const HANDS_ON = ['pointermove', 'pointerdown', 'keydown'] as const

function justActed(view: Window) {
  try {
    return view.navigator.userActivation?.isActive ?? false
  } catch {
    return false
  }
}

export function whilePresent(seen: () => void) {
  const tell = (event?: Event) => {
    if (document.visibilityState !== 'visible') return
    if (event?.type === 'pointermove' && !(event as PointerEvent).movementX && !(event as PointerEvent).movementY)
      return
    seen()
  }
  if (justActed(window) || justActed(window.parent)) tell()
  for (const type of HANDS_ON) window.addEventListener(type, tell, { passive: true })
  return () => {
    for (const type of HANDS_ON) window.removeEventListener(type, tell)
  }
}
