const STOP = '[data-focus-stop]'
const POPUP = '[role=dialog], [role=alertdialog]'

let parked: HTMLElement[] = []

export const focusStop = { tabIndex: -1, 'data-focus-stop': '' } as const

export function landingOrder<T>(stops: readonly T[], own: T | null, next: number): T[] {
  return [...new Set([...(own === null ? [] : [own]), ...stops.slice(next), ...stops.slice(0, next).reverse()])]
}

function landingsOf(scope: HTMLElement, element: Element) {
  const stops = [...scope.querySelectorAll<HTMLElement>(STOP)]
  const own = stops.findLast((stop) => stop.contains(element)) ?? null
  const next = stops.findIndex(
    (stop) => element.compareDocumentPosition(stop) & Node.DOCUMENT_POSITION_FOLLOWING && !element.contains(stop),
  )
  return landingOrder(stops, own, next < 0 ? stops.length : next)
}

const shown = (stop: HTMLElement) => stop.isConnected && stop.getClientRects().length > 0

export function parkedFocus() {
  const stop = parked.find(shown)
  parked = []
  return stop ?? true
}

export function keepFocus(scope: HTMLElement | null) {
  if (!scope) return
  let held: { element: Element; landings: HTMLElement[]; keyboard: boolean } | null = null
  const hold = (event: FocusEvent) => {
    const element = event.target as Element
    parked = []
    held =
      element === scope
        ? null
        : { element, landings: landingsOf(scope, element), keyboard: element.matches(':focus-visible') }
  }
  const release = () =>
    queueMicrotask(() => {
      const active = document.activeElement
      if (held?.element.isConnected && !scope.contains(active) && !active?.closest(POPUP)) held = null
    })
  const watcher = new MutationObserver(() => {
    if (!held) return
    if (scope.contains(held.element)) {
      held.landings = landingsOf(scope, held.element)
      return
    }
    const { keyboard } = held
    const landings = [...held.landings, scope]
    const active = document.activeElement
    held = null
    if (active?.closest(POPUP)) parked = landings
    if (active && active !== document.body) return
    for (const stop of landings) {
      if (!scope.contains(stop)) continue
      stop.focus({ preventScroll: !keyboard })
      if (document.activeElement === stop) return
    }
  })
  scope.addEventListener('focusin', hold)
  scope.addEventListener('focusout', release)
  watcher.observe(scope, { childList: true, subtree: true })
  return () => {
    scope.removeEventListener('focusin', hold)
    scope.removeEventListener('focusout', release)
    watcher.disconnect()
  }
}
