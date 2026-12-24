const EVENTS = [
  'pointerdown',
  'mousedown',
  'pointerup',
  'mouseup',
  'click',
  'dblclick',
  'keydown',
  'keyup',
  'beforeinput',
  'input',
  'change',
  'submit',
  'drop',
] as const
const FOLLOW_UP_MS = 1000

export function onlyRealInput(target: EventTarget, onBlocked: () => void, now = () => performance.now()) {
  let last = Number.NEGATIVE_INFINITY
  const check = (event: Event) => {
    if (event.isTrusted) {
      last = now()
      return
    }
    if (now() - last <= FOLLOW_UP_MS) return
    event.stopImmediatePropagation()
    event.preventDefault()
    onBlocked()
  }
  for (const name of EVENTS) target.addEventListener(name, check, true)
  return () => {
    for (const name of EVENTS) target.removeEventListener(name, check, true)
  }
}
