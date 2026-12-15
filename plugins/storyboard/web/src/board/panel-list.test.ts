import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { PanelView } from '../../../shared/api'
import type { Cells } from './cell-edit'
import { groupPanels, matches, toggleGroup } from './groups'

vi.hoisted(() => {
  const page = Object.assign(new EventTarget(), { location: new URL('http://localhost/') })
  Object.assign(page, { parent: page })
  Object.assign(globalThis, { window: page })
})

const { PanelList } = await import('./panel-list')

function panel(id: string, patch: Partial<PanelView> = {}): PanelView {
  return {
    id,
    name: '',
    version: 1,
    by: 'agent',
    at: 0,
    lines: [],
    visual: '',
    materials: [],
    notes: '',
    versions: 1,
    unread: null,
    ...patch,
  }
}

const long = '很长的一句口播。'.repeat(30)
const material = (id: string) => ({
  id,
  what: `要拍的 ${id}`,
  ref: null,
  segment: null,
  doubt: '',
  state: null,
  segmentProblem: null,
  media: null,
})

const panels = [
  panel('p1', {
    name: '开场',
    lines: [{ id: 'p1_1', text: long }],
    visual: long,
    notes: long,
    materials: Array.from({ length: 16 }, (_, at) => material(`m${at}`)),
  }),
  panel('p2', { lines: [{ id: 'p2_1', text: '短的口播' }] }),
  panel('p3', { materials: [material('m99')] }),
]

const cells: Cells = {
  editing: null,
  disabled: false,
  start: () => undefined,
  stop: () => undefined,
  save: async () => null,
}

function table(
  selected: readonly string[],
  disabled = false,
  focused: string | null = null,
  unread: readonly string[] = [],
) {
  return renderToStaticMarkup(
    createElement(PanelList, {
      panels,
      timeline: groupPanels(panels),
      total: panels.length,
      onGroup: () => undefined,
      read: false,
      focused,
      unread: new Set(unread),
      selected: new Set(selected),

      marked: new Map(),
      disabled,
      cells: { ...cells, disabled },
      onPick: () => undefined,
      onFocus: () => undefined,
      onMenu: () => undefined,
      onDialog: () => undefined,
      onSelect: () => undefined,
      onSelection: () => undefined,
      onGroupMissing: () => undefined,
      onMissing: () => undefined,
      onAdd: () => undefined,
    }),
  )
}

function withoutSelection(markup: string) {
  return markup
    .replace(/base-ui-[\w-]+/g, 'base-ui')
    .replace(
      / (aria-pressed|aria-checked|aria-current|aria-label="(全选|全部取消选择)"|data-selected|data-focused|data-checked|data-unchecked|data-indeterminate|checked)(="[^"]*")?/g,
      '',
    )
    .replace(/<span data-slot="checkbox-indicator".*?<\/svg><\/span>/g, '')
}

describe('分镜表选中只是高亮', () => {
  const plain = table([])

  it.each([
    ['单选一条', ['p1']],
    ['单选另一条', ['p2']],
    ['加选几条', ['p1', 'p3']],
    ['框选或连续选中一段', ['p1', 'p2', 'p3']],
    ['表头全选', ['p1', 'p2', 'p3']],
    ['勾上一条、焦点在另一条', ['p1'], 'p2'],
  ])('%s时各行的排版和没选时一样', (_, selected, focused?: string) => {
    const picked = table(selected, false, focused ?? null)
    expect(picked).not.toBe(plain)
    expect(withoutSelection(picked)).toBe(withoutSelection(plain))
  })

  it('长字限三行，空格子平时不写名字，每行末尾常驻"+"', () => {
    expect(plain).toContain('line-clamp-3')
    expect(plain).toContain('opacity-0 group-hover:opacity-100')
    expect(plain.match(/data-testid="row-materials"/g)).toHaveLength(panels.length)
    expect(plain).toContain('+13')
  })
})

describe('未读', () => {
  const rows = (markup: string) => markup.match(/<li [^>]*data-row-item[^>]*>/g) ?? []

  it('未读的行带竖条和"已改"，当前项单独标记', () => {
    const markup = table([], false, 'p2', ['p1', 'p3'])
    const unread = rows(markup).filter((row) => row.includes(' data-unread="'))
    expect(unread.map((row) => /data-panel="([^"]+)"/.exec(row)?.[1])).toEqual(['p1', 'p3'])
    expect(markup.match(/data-testid="row-unread"/g)).toHaveLength(2)
    expect(rows(markup).filter((row) => row.includes(' data-focused="'))).toHaveLength(1)
  })
})

describe('分组和定位', () => {
  it('不同组不互相清空，未知时长不造时间码，估时有标识', () => {
    const timeline = groupPanels([panel('p1', { lines: [{ id: 'long', text: long.repeat(2) }] }), ...panels.slice(1)])
    expect(timeline.groups).toHaveLength(2)
    expect(timeline.groups[1]?.title).toBe('P02–P03')
    expect(timeline.times.get('p3')?.seconds).toBeNull()
    expect(timeline.duration).toMatch(/^≈/)
    expect(toggleGroup(new Set(['p1', 'p3']), panels.slice(1))).toEqual(new Set(['p1']))
    expect(toggleGroup(new Set(['p1']), panels.slice(1))).toEqual(new Set(['p1', 'p2', 'p3']))
  })
  it('接近一分钟时在离一分钟最近的边界分组，无口播不会另起一组', () => {
    const timed = (id: string, end: number) =>
      panel(id, { lines: [{ id, text: id, take: { assetId: 'audio', start: 0, end } }] })
    const result = groupPanels([timed('first', 55), panel('silent'), timed('next', 15)])
    expect(result.groups.map((group) => group.range)).toEqual(['00:00–00:55', '00:55–01:10'])
    expect(result.groups[0]?.title).toBe('P01–P02')
  })
  it('纯画面组按编号找，录音时长按片段计算', () => {
    const first = panel('x')
    expect(groupPanels([first]).groups[0]?.range).toBe('')
    const second = panel('y', { lines: [{ id: 'a', text: 'hello', take: { assetId: 'audio', start: 9, end: 22 } }] })
    const timeline = groupPanels([first, second])
    expect(timeline.groups[0]?.range).toBe('00:00–00:13')
    const time = timeline.times.get('y')
    if (!time) throw new Error()
    for (const q of ['2', 'P02', '00:03', 'HELLO']) expect(matches(second, time, q)).toBe(true)
    expect(matches(second, time, '00:13')).toBe(false)
  })
})
describe('表头全选框', () => {
  const head = (selected: readonly string[]) =>
    table(selected).match(/<[a-z]+ [^>]*data-testid="pick-all"[^>]*>/)?.[0] ?? ''

  it('一条没选时空着，选了一部分半选，全选时勾上', () => {
    expect(head([])).toContain('aria-checked="false"')
    expect(head([])).toContain('aria-label="选择或取消本组分镜"')
    expect(head(['p1'])).toContain('aria-checked="mixed"')
    expect(head(['p1', 'p2', 'p3'])).toContain('aria-checked="true"')
    expect(head(['p1', 'p2', 'p3'])).toContain('aria-label="选择或取消本组分镜"')
  })

  it('只读时照常能点', () => {
    const readOnly = table(['p1'], true).match(/<[a-z]+ [^>]*data-testid="pick-all"[^>]*>/)?.[0] ?? ''
    expect(readOnly).toContain('aria-checked="mixed"')
    expect(readOnly).not.toMatch(/ (aria-disabled|data-disabled|disabled)=/)
  })
})

describe('口播格里的录音段', () => {
  const take = { assetId: 'a1', start: 13.2, end: 23.8 }
  const voiced = [
    panel('p9', {
      lines: [
        { id: 'p9_1', text: '先说一句' },
        { id: 'p9_2', text: '再说一句', take },
      ],
    }),
  ]
  const markup = renderToStaticMarkup(
    createElement(PanelList, {
      panels: voiced,
      timeline: groupPanels(voiced),
      total: 1,
      onGroup: () => undefined,
      read: false,
      focused: null,
      unread: new Set<string>(),
      selected: new Set<string>(),

      marked: new Map(),
      disabled: false,
      cells,
      onPick: () => undefined,
      onFocus: () => undefined,
      onMenu: () => undefined,
      onDialog: () => undefined,
      onSelect: () => undefined,
      onSelection: () => undefined,
      onGroupMissing: () => undefined,
      onMissing: () => undefined,
      onAdd: () => undefined,
    }),
  )

  it('秒数是播放按钮，不套在改口播的按钮里；没有录音段的句子不带', () => {
    expect(markup.match(/data-testid="line-take"/g)).toHaveLength(1)
    expect(markup).toContain('aria-label="播放第 2 句的录音段 0:13.2–0:23.8（10.6 秒）"')
    expect(markup).not.toMatch(/<button[^>]*data-testid="row-voice-edit"[^>]*>[^<]*<button/)
    const edit = /<button[^>]*data-testid="row-voice-edit"[^>]*><\/button>/.exec(markup)
    expect(edit).not.toBeNull()
    expect(markup).toContain('data-testid="listen-takes"')
  })

  it('一句录音段都没有的行照旧一个按钮，不带试听口播', () => {
    const plain = table([])
    expect(plain).not.toContain('line-take')
    expect(plain).not.toContain('listen-takes')
  })
})

const { panelShots, shotsLabel } = await import('./shot-ranges')
it('连续段合并，明确划给别条的空拍不计入范围', () => {
  const range = panelShots(
    [['a'], ['a', 'b'], ['b'], ['a']].map((panels, i) => ({ id: `s${i}`, panels, number: i + 1 })),
    'a',
  )
  expect(
    panelShots(
      [
        { id: 's0', number: 1, panels: ['a', 'b'] },
        { id: 's1', number: 2, panels: ['b'] },
        { id: 's2', number: 3, panels: ['c'] },
      ],
      new Set(['b', 'a']),
    ).ids,
  ).toEqual(['s0', 's1'])
  expect(range.ids).toEqual(['s0', 's1', 's3'])
  expect(shotsLabel(range)).toContain('S01–S02')
  expect(shotsLabel(range)).toContain('S04')
})
