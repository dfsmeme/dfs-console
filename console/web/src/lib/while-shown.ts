export interface Closable {
  close: () => void
}

export function openWhileShown(open: (reopened: boolean) => Closable, page: EventTarget = window) {
  let current: Closable | null = open(false)
  const hide = () => {
    current?.close()
    current = null
  }
  const show = (event: Event) => {
    if ((event as PageTransitionEvent).persisted && !current) current = open(true)
  }
  page.addEventListener('pagehide', hide)
  page.addEventListener('pageshow', show)
  return () => {
    page.removeEventListener('pagehide', hide)
    page.removeEventListener('pageshow', show)
    hide()
  }
}
