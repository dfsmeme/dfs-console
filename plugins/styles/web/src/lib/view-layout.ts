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
