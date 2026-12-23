import type { HeaderAction } from './header-actions'
import type { StatusLevel } from './status'

export const HEADER_GAP = 6
export const COMPOSITION_MIN = 64
export const HINT_MIN = 72

const SUBPIXEL = 0.5

export type CompositionFace = 'full' | 'named'
export type HintFace = 'text' | 'icon' | 'menu'

export interface HeaderStep {
  name: string
  title: boolean
  composition: CompositionFace
  squeeze: boolean
  status: StatusLevel
  hints: HintFace
  labels: number
  inline: number
}

export interface ActionWidths {
  label: number
  icon: number
}

export interface HintWidths {
  text: number
  icon: number
}

export interface HeaderWidths {
  title: number | null
  composition: Record<CompositionFace, number> | null
  status: Record<StatusLevel, number> | null
  hints: readonly HintWidths[]
  actions: readonly ActionWidths[]
  more: number
  menu: boolean
  trailing: readonly number[]
}

export interface HeaderFit {
  step: HeaderStep
}

export interface HeaderPieces {
  title: boolean
  composition: boolean
  status: boolean
  hints: boolean
  actions: number
}

export function headerGroups(actions: readonly HeaderAction[]) {
  const tucked = (action: HeaderAction) => action.place === 'menu' && !(action.kind === 'toggle' && action.pressed)
  const row = actions.filter((action) => !tucked(action))
  return {
    row: [...row.filter((action) => action.place !== 'main'), ...row.filter((action) => action.place === 'main')],
    menu: actions.filter(tucked),
  }
}

export function headerSteps({ title, composition, status, hints, actions }: HeaderPieces): HeaderStep[] {
  const roomy = {
    title,
    composition: 'full' as const,
    squeeze: false,
    status: 'full' as const,
    hints: 'text' as const,
    labels: actions,
  }
  const steps: HeaderStep[] = [{ ...roomy, name: 'full', inline: actions }]
  const add = (step: Omit<HeaderStep, 'inline'> & { inline?: number }) => steps.push({ inline: actions, ...step })
  const last = () => steps.at(-1) as HeaderStep
  if (title) add({ ...last(), name: 'untitled', title: false })
  if (composition) add({ ...last(), name: 'named', composition: 'named' })
  if (status) {
    add({ ...last(), name: 'brief', status: 'brief' })
    add({ ...last(), name: 'quiet', status: 'icon' })
  }
  for (let labels = actions - 1; labels >= 0; labels -= 1)
    add({ ...last(), name: `labels-${labels}`, labels, squeeze: labels === 0 && composition })
  if (hints) add({ ...last(), name: 'hints-icon', hints: 'icon' })
  for (let inline = actions - 1; inline >= 1; inline -= 1) add({ ...last(), name: `menu-${inline}`, inline })
  if (hints) add({ ...last(), name: 'hints-menu', hints: 'menu' })
  if (actions > 0) add({ ...last(), name: 'menu-all', inline: 0 })
  return steps
}

function row(widths: readonly number[]) {
  return widths.length ? widths.reduce((sum, width) => sum + width, 0) + HEADER_GAP * (widths.length - 1) : 0
}

function compositionWidth(step: HeaderStep, widths: HeaderWidths) {
  if (!widths.composition) return []
  const width = widths.composition[step.composition]
  return [step.squeeze ? Math.min(width, COMPOSITION_MIN) : width]
}

function hintWidths({ hints }: HeaderStep, widths: HeaderWidths) {
  if (hints === 'menu') return []
  return widths.hints.map(({ text, icon }) => (hints === 'icon' ? icon : Math.min(text, HINT_MIN)))
}

export function actionLayout(step: HeaderStep, ranks: readonly number[]) {
  const order = ranks
    .map((rank, index) => ({ rank, index }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ index }) => index)
  const labeled = new Set(order.slice(0, step.labels))
  const inline = new Set(order.slice(0, step.inline))
  return ranks.map((_, index) => ({ labeled: labeled.has(index), inline: inline.has(index) }))
}

export function rowWidth(step: HeaderStep, widths: HeaderWidths, ranks: readonly number[]) {
  const layout = actionLayout(step, ranks)
  const left = [
    ...compositionWidth(step, widths),
    ...(widths.status ? [widths.status[step.status]] : []),
    ...hintWidths(step, widths),
  ]
  const shown = widths.actions.flatMap((action, index) => {
    const place = layout[index]
    if (!place?.inline) return []
    return [place.labeled ? action.label : action.icon]
  })
  const folded =
    widths.menu || (step.hints === 'menu' && widths.hints.length > 0) || layout.some((place) => !place.inline)
  const right = [...shown, ...(folded ? [widths.more] : []), ...widths.trailing]
  const title = step.title && widths.title !== null ? [widths.title] : []
  return row([...title, row(left), row(right)])
}

export function sameFit(a: HeaderFit, b: HeaderFit) {
  const x = a.step
  const y = b.step
  return (
    x.title === y.title &&
    x.composition === y.composition &&
    x.squeeze === y.squeeze &&
    x.status === y.status &&
    x.hints === y.hints &&
    x.labels === y.labels &&
    x.inline === y.inline
  )
}

export function fitHeader(space: number, widths: HeaderWidths, ranks: readonly number[]): HeaderFit {
  const steps = headerSteps({
    title: widths.title !== null,
    composition: widths.composition !== null,
    status: widths.status !== null,
    hints: widths.hints.length > 0,
    actions: widths.actions.length,
  })
  const step = steps.find((candidate) => rowWidth(candidate, widths, ranks) <= space + SUBPIXEL)
  return { step: step ?? (steps.at(-1) as HeaderStep) }
}

export const ROOMY: HeaderFit = {
  step: {
    name: 'full',
    title: true,
    composition: 'full',
    squeeze: false,
    status: 'full',
    hints: 'text',
    labels: Number.POSITIVE_INFINITY,
    inline: Number.POSITIVE_INFINITY,
  },
}
