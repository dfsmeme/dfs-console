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

export function isMobileLayout(
  root: Pick<Element, 'getAttribute'> = document.documentElement,
  matches: (query: string) => boolean = (query) => window.matchMedia(query).matches,
) {
  const layout = root.getAttribute(LAYOUT_ATTRIBUTE)
  return layout ? layout === 'mobile' : matches('(width < 48rem)')
}

export const HOST_INSET_BOTTOM = '--host-inset-bottom'
export const BOARD_INSET_BOTTOM = '--board-inset-bottom'

export function hostBottomInset(params: HostContextChanged['params']) {
  return params.safeAreaInsets?.bottom ?? 0
}

export function applyBottomInset(
  root: { style: Pick<CSSStyleDeclaration, 'setProperty' | 'removeProperty'> },
  bottom: number,
) {
  if (bottom > 0) root.style.setProperty(HOST_INSET_BOTTOM, `${bottom}px`)
  else root.style.removeProperty(HOST_INSET_BOTTOM)
}

export function boardInsetStyle(tray: boolean) {
  return { [BOARD_INSET_BOTTOM]: tray ? '0px' : `var(${HOST_INSET_BOTTOM}, 0px)` }
}

export function insetOf(element: Element, name = BOARD_INSET_BOTTOM) {
  return Number.parseFloat(getComputedStyle(element).getPropertyValue(name)) || 0
}
