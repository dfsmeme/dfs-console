export const COMPOSER_FOOTER_COMPACT_BREAKPOINT_PX = 620

export function shouldUseCompactComposerFooter(width: number | null) {
  return width !== null && width < COMPOSER_FOOTER_COMPACT_BREAKPOINT_PX
}

export type ModelLabel = 'full' | 'effort' | 'icon'

export interface FooterFit {
  model: ModelLabel
  permission: 'full' | 'icon'
}

export const FOOTER_FITS: readonly FooterFit[] = [
  { model: 'full', permission: 'full' },
  { model: 'effort', permission: 'full' },
  { model: 'icon', permission: 'full' },
  { model: 'icon', permission: 'icon' },
]

const MIN_MODEL_LABEL_PX = 32

export function footerOverflows(
  available: number,
  widths: readonly number[],
  gap: number,
  label?: Pick<HTMLElement, 'clientWidth' | 'scrollWidth'> | null,
) {
  if (label && label.clientWidth < Math.min(MIN_MODEL_LABEL_PX, label.scrollWidth)) return true
  const used = widths.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, widths.length - 1)
  return used > available + 0.5
}

export function nextFooterFit(index: number, overflowing: boolean) {
  return overflowing ? Math.min(index + 1, FOOTER_FITS.length - 1) : index
}
