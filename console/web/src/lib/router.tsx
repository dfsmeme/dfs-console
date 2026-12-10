import { type MouseEvent, type ReactNode, useSyncExternalStore } from 'react'
import { withSearch } from './routes'

const NAVIGATE_EVENT = 'dfs:navigate'

let navigations = 0

function countNavigation() {
  navigations += 1
}

if (typeof window !== 'undefined') window.addEventListener('popstate', countNavigation)

function subscribe(onChange: () => void) {
  window.addEventListener('popstate', onChange)
  window.addEventListener(NAVIGATE_EVENT, onChange)
  return () => {
    window.removeEventListener('popstate', onChange)
    window.removeEventListener(NAVIGATE_EVENT, onChange)
  }
}

export function usePathname() {
  return useSyncExternalStore(subscribe, () => location.pathname)
}

export function useSearchParam(name: string) {
  return useSyncExternalStore(subscribe, () => new URLSearchParams(location.search).get(name))
}

export function useSearch() {
  return useSyncExternalStore(subscribe, () => location.search)
}

export function useNavigations() {
  return useSyncExternalStore(subscribe, () => navigations)
}

export function navigationCount() {
  return navigations
}

export function navigate(path: string, options: { replace?: boolean; state?: unknown } = {}) {
  countNavigation()
  if (options.replace) history.replaceState(options.state ?? null, '', path)
  else history.pushState(options.state ?? null, '', path)
  window.dispatchEvent(new Event(NAVIGATE_EVENT))
}

export function rewriteUrl(path: string) {
  if (path === location.pathname + location.search + location.hash) return
  history.replaceState(history.state, '', path)
  window.dispatchEvent(new Event(NAVIGATE_EVENT))
}

export function updateSearch(updates: Record<string, string | null>, options: { replace?: boolean } = {}) {
  const next = withSearch(location.pathname, location.search, updates)
  if (next === location.pathname + location.search) return
  navigate(next, { replace: options.replace, state: options.replace ? history.state : undefined })
}

export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
  )
}

export function Link({
  to,
  replace,
  state,
  className,
  children,
  ...rest
}: { to: string; replace?: boolean; state?: unknown; className?: string; children?: ReactNode } & Omit<
  React.ComponentProps<'a'>,
  'href'
>) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    rest.onClick?.(event)
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    navigate(to, { replace, state })
  }
  return (
    <a {...rest} href={to} className={className} onClick={onClick}>
      {children}
    </a>
  )
}
