import { describe, expect, it } from 'vitest'
import type { HeaderAction } from './header-actions'
import {
  actionLayout,
  COMPOSITION_MIN,
  fitHeader,
  HEADER_GAP,
  type HeaderStep,
  type HeaderWidths,
  headerGroups,
  headerSteps,
  ROOMY,
  rowWidth,
  sameFit,
} from './header-fit'

const RANKS = [4, 1, 2, 3, 0]

const desktop: HeaderWidths = {
  title: null,
  composition: { full: 192, named: 80 },
  status: { full: 65, brief: 28, icon: 28 },
  hints: [],
  actions: [
    { label: 80, icon: 28 },
    { label: 66, icon: 28 },
    { label: 66, icon: 28 },
    { label: 66, icon: 28 },
    { label: 64, icon: 28 },
  ],
  more: 28,
  menu: false,
  trailing: [],
}

const mobile: HeaderWidths = {
  ...desktop,
  composition: { full: 215, named: 80 },
  status: { full: 67, brief: 32, icon: 32 },
  actions: [
    { label: 88, icon: 32 },
    { label: 72, icon: 32 },
    { label: 72, icon: 32 },
    { label: 72, icon: 32 },
    { label: 70, icon: 32 },
  ],
  more: 32,
}

const names = (pieces: Parameters<typeof headerSteps>[0]) => headerSteps(pieces).map((step) => step.name)
const fitted = (space: number, widths = desktop, ranks = RANKS) => fitHeader(space, widths, ranks).step.name

function rightEdges(step: HeaderStep, widths: HeaderWidths, ranks: readonly number[]) {
  const layout = actionLayout(step, ranks)
  return widths.actions.flatMap((action, index) => {
    const place = layout[index]
    if (!place?.inline) return []
    return [place.labeled ? action.label : action.icon]
  })
}

describe('headerSteps', () => {
  it('先收标题、合成尺寸和状态，再将按钮逐个收成图标，提示收成图标，按钮和提示移入菜单，最后才收出片', () => {
    expect(names({ title: true, composition: true, status: true, hints: true, actions: 3 })).toEqual([
      'full',
      'untitled',
      'named',
      'brief',
      'quiet',
      'labels-2',
      'labels-1',
      'labels-0',
      'hints-icon',
      'menu-2',
      'menu-1',
      'hints-menu',
      'menu-all',
    ])
  })

  it('skips the steps of pieces that are not there', () => {
    expect(names({ title: false, composition: false, status: false, hints: false, actions: 1 })).toEqual([
      'full',
      'labels-0',
      'menu-all',
    ])
    expect(names({ title: false, composition: true, status: true, hints: false, actions: 0 })).toEqual([
      'full',
      'named',
      'brief',
      'quiet',
    ])
  })

  it('lets the composition name shrink to its minimum only once every button is an icon', () => {
    const steps = headerSteps({ title: false, composition: true, status: true, hints: false, actions: 2 })
    for (const step of steps) expect(step.squeeze, step.name).toBe(step.labels === 0)
  })
})

describe('actionLayout', () => {
  it('keeps labels and places for the lowest ranks: the main button goes last', () => {
    const steps = headerSteps({ title: false, composition: false, status: false, hints: false, actions: 5 })
    const at = (name: string) => actionLayout(steps.find((step) => step.name === name) as HeaderStep, RANKS)
    expect(at('labels-4').map((place) => place.labeled)).toEqual([false, true, true, true, true])
    expect(at('labels-1').map((place) => place.labeled)).toEqual([false, false, false, false, true])
    expect(at('menu-1').map((place) => place.inline)).toEqual([false, false, false, false, true])
    expect(at('menu-all').map((place) => place.inline)).toEqual([false, false, false, false, false])
  })

  it('keeps everything in the roomy default before anything is measured', () => {
    expect(actionLayout(ROOMY.step, RANKS).every((place) => place.labeled && place.inline)).toBe(true)
  })
})

describe('rowWidth', () => {
  it('adds the pieces with a 6px gap, the left group and the buttons each counted once', () => {
    const [full] = headerSteps({ title: false, composition: true, status: true, hints: false, actions: 5 })
    const left = 192 + HEADER_GAP + 65
    const right = 80 + 66 + 66 + 66 + 64 + HEADER_GAP * 4
    expect(rowWidth(full as HeaderStep, desktop, RANKS)).toBe(left + HEADER_GAP + right)
  })

  it('counts the title, a hint at most 72px wide until it turns into an icon or moves into the menu, the menu button and the theme toggle', () => {
    const widths: HeaderWidths = {
      ...desktop,
      title: 150,
      hints: [
        { text: 300, icon: 18 },
        { text: 40, icon: 18 },
      ],
      trailing: [28],
    }
    const steps = headerSteps({ title: true, composition: true, status: true, hints: true, actions: 5 })
    const full = steps[0] as HeaderStep
    const icons = steps.find((step) => step.name === 'hints-icon') as HeaderStep
    const menuAll = steps.at(-1) as HeaderStep
    expect(rowWidth(full, widths, RANKS)).toBe(
      150 + HEADER_GAP + (192 + 65 + 72 + 40 + HEADER_GAP * 3) + HEADER_GAP + (80 + 66 * 3 + 64 + 28 + HEADER_GAP * 5),
    )
    expect(rowWidth(icons, widths, RANKS)).toBe(
      COMPOSITION_MIN + 28 + 18 * 2 + HEADER_GAP * 3 + HEADER_GAP + (28 * 6 + HEADER_GAP * 5),
    )
    expect(rowWidth(menuAll, widths, RANKS)).toBe(
      COMPOSITION_MIN + HEADER_GAP + 28 + HEADER_GAP + (28 + HEADER_GAP + 28),
    )
  })

  it('有常驻菜单项时，按钮都摆得下也给"⋯"留位置', () => {
    const [full] = headerSteps({ title: false, composition: true, status: true, hints: false, actions: 5 })
    const without = rowWidth(full as HeaderStep, desktop, RANKS)
    expect(rowWidth(full as HeaderStep, { ...desktop, menu: true }, RANKS)).toBe(without + HEADER_GAP + 28)
  })
})

describe('sameFit', () => {
  it('compares what is shown, not the step name', () => {
    const [full, untitled] = headerSteps({
      title: true,
      composition: true,
      status: true,
      hints: false,
      actions: 1,
    }) as [HeaderStep, HeaderStep]
    expect(sameFit({ step: full }, { step: { ...full, name: 'renamed' } })).toBe(true)
    expect(sameFit({ step: full }, { step: untitled })).toBe(false)
  })
})

describe('fitHeader', () => {
  it('in the narrowest work panel (479 wide) the status and "看原片" become icons and nothing overlaps (E-严1)', () => {
    const space = 479 - 32
    const fit = fitHeader(space, desktop, RANKS)
    expect(fit.step.name).toBe('labels-4')
    expect(fit.step.status).toBe('icon')
    expect(rowWidth(fit.step, desktop, RANKS)).toBeLessThanOrEqual(space)
  })

  it('keeps everything while it fits, then collapses one step at a time', () => {
    const full = rowWidth(
      headerSteps({ title: false, composition: true, status: true, hints: false, actions: 5 })[0] as HeaderStep,
      desktop,
      RANKS,
    )
    expect(fitted(full)).toBe('full')
    expect(fitted(full - 1)).toBe('named')
    expect(fitted(300)).toBe('labels-0')
    expect(fitted(180)).toBe('menu-1')
    expect(fitted(100)).toBe('menu-all')
  })

  it('folds the buttons into the menu only after a long composition name is cut to its minimum', () => {
    const long = { ...desktop, composition: { full: 300, named: 200 } }
    expect(fitted(5 * 28 + 4 * HEADER_GAP + HEADER_GAP + COMPOSITION_MIN + HEADER_GAP + 28, long)).toBe('labels-0')
  })

  it('放得下出片时，提示不会把它挤进菜单', () => {
    const hinted = { ...desktop, menu: true, hints: [{ text: 282, icon: 18 }] }
    for (let space = 500; space >= 100; space -= 1) {
      const inline = (widths: HeaderWidths) => fitHeader(space, widths, RANKS).step.inline
      expect(inline(hinted) > 0, `${space}`).toBe(inline({ ...hinted, hints: [] }) > 0)
    }
  })

  for (const [name, widths] of [
    ['desktop', desktop],
    ['mobile', mobile],
    ['standalone with a hint', { ...desktop, title: 160, hints: [{ text: 180, icon: 18 }], trailing: [28] }],
  ] as const) {
    it(`never overlaps from 360 to 1500 wide and only ever shows less as it narrows (${name})`, () => {
      let previous: number | null = null
      for (let width = 1500; width >= 360; width -= 1) {
        const space = width - 32
        const { step } = fitHeader(space, widths, RANKS)
        expect(rowWidth(step, widths, RANKS), `${width}`).toBeLessThanOrEqual(space + 0.5)
        const shown = rightEdges(step, widths, RANKS).reduce((sum, value) => sum + value, 0)
        if (previous !== null) expect(shown, `${width}`).toBeLessThanOrEqual(previous)
        previous = shown
      }
    })
  }
})

function action(id: string, extra: Partial<HeaderAction> = {}): HeaderAction {
  return {
    kind: 'button',
    id,
    rank: 0,
    icon: null,
    label: id,
    hint: id,
    ariaLabel: id,
    testId: id,
    onClick: () => {},
    ...extra,
  } as HeaderAction
}

const ids = (actions: readonly HeaderAction[]) => actions.map(({ id }) => id)

describe('headerGroups', () => {
  it('低频操作收进"⋯"，出片排在最后', () => {
    const { row, menu } = headerGroups([
      action('climb', { place: 'menu' }),
      action('render', { place: 'main' }),
      action('pick'),
    ])
    expect(ids(row)).toEqual(['pick', 'render'])
    expect(ids(menu)).toEqual(['climb'])
  })

  it('开着的开关留在顶栏，关掉才回菜单', () => {
    const toggle = (pressed: boolean) =>
      action('original', { kind: 'toggle', place: 'menu', pressed, onPressedChange: () => {} } as Partial<HeaderAction>)
    expect(ids(headerGroups([toggle(true)]).row)).toEqual(['original'])
    expect(ids(headerGroups([toggle(false)]).menu)).toEqual(['original'])
  })
})
