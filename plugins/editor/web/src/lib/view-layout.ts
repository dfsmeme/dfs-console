import type { HostContextChanged } from '@dfs/contracts'

export type ViewLayout = NonNullable<HostContextChanged['params']['layout']>

export const DEFAULT_VIEW_LAYOUT: ViewLayout = 'desktop'

export function hostLayout(params: HostContextChanged['params']): ViewLayout {
  return params.layout ?? DEFAULT_VIEW_LAYOUT
}

export function applyViewLayout(root: { dataset: DOMStringMap }, layout: ViewLayout) {
  if (root.dataset.viewLayout !== layout) root.dataset.viewLayout = layout
}

export const HOST_INSET_BOTTOM = '--host-inset-bottom'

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
