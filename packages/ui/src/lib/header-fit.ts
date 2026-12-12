export const HEADER_GAP = 6

const SUBPIXEL = 0.5

export interface HeaderFit {
  counts: boolean
  labels: number
  inline: number
}

export interface HeaderWidths {
  title: number
  counts: number
  fixed: readonly number[]
  actions: readonly number[]
  icon: number
  menu?: boolean
}

export function headerFits(actions: number): HeaderFit[] {
  const fits: HeaderFit[] = [{ counts: true, labels: actions, inline: actions }]
  for (let labels = actions; labels >= 0; labels -= 1) fits.push({ counts: false, labels, inline: actions })
  if (actions > 1) fits.push({ counts: false, labels: 0, inline: 1 })
  return fits
}

export function rowWidth(fit: HeaderFit, widths: HeaderWidths) {
  const { actions, icon } = widths
  const items = [
    widths.title,
    ...(fit.counts ? [widths.counts] : []),
    ...widths.fixed,
    ...actions.slice(0, fit.inline).map((label, index) => (index < fit.labels ? label : icon)),
    ...(fit.inline < actions.length || widths.menu ? [icon] : []),
    icon,
  ]
  return items.reduce((sum, width) => sum + width, 0) + HEADER_GAP * (items.length - 1)
}

export function fitHeader(space: number, widths: HeaderWidths): HeaderFit {
  const fits = headerFits(widths.actions.length)
  return fits.find((fit) => rowWidth(fit, widths) <= space + SUBPIXEL) ?? (fits.at(-1) as HeaderFit)
}
