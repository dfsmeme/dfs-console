import type { HostContextChanged } from '@dfs/contracts'

export type ViewLayout = NonNullable<HostContextChanged['params']['layout']>

export const LAYOUT_ATTRIBUTE = 'data-layout'
export const DEFAULT_VIEW_LAYOUT: ViewLayout = 'desktop'

export function hostLayout(params: { layout?: ViewLayout }): ViewLayout {
  return params.layout ?? DEFAULT_VIEW_LAYOUT
}

export function applyViewLayout(root: Pick<Element, 'setAttribute' | 'removeAttribute'>, layout: ViewLayout | null) {
  if (layout) root.setAttribute(LAYOUT_ATTRIBUTE, layout)
  else root.removeAttribute(LAYOUT_ATTRIBUTE)
}

const STANDALONE_MOBILE = '(width < 48rem)'

export function isMobileLayout(root: Element, matches: (query: string) => boolean) {
  const layout = root.getAttribute(LAYOUT_ATTRIBUTE)
  return layout ? layout === 'mobile' : matches(STANDALONE_MOBILE)
}

export function watchMobileLayout(root: Element, onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(root, { attributes: true, attributeFilter: [LAYOUT_ATTRIBUTE] })
  const query = window.matchMedia(STANDALONE_MOBILE)
  query.addEventListener('change', onChange)
  return () => {
    observer.disconnect()
    query.removeEventListener('change', onChange)
  }
}
