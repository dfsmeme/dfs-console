import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { PanelView } from '../../../shared/api'
import type { Cells } from './cell-edit'
import type { PanelShots } from './shot-ranges'

vi.hoisted(() => {
  const page = Object.assign(new EventTarget(), { location: new URL('http://localhost/') })
  Object.assign(page, { parent: page })
  Object.assign(globalThis, { window: page })
})

const { PanelList } = await import('./panel-list')
const { pickAllOf } = await import('@dfs/ui/lib/select-all')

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

const SHOTS: Record<string, PanelShots> = {
  p1: { ids: ['s1', 's2'], first: 1, last: 2 },
  p2: { ids: [], first: 0, last: 0 },
}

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
      all: panels,
      shotsOf: (item: PanelView) => SHOTS[item.id] ?? null,
      width: 1080,
      height: 1920,
      focused,
      unread: new Set(unread),
      selected: new Set(selected),
      pickAll: pickAllOf(panels.length, selected.length, 0),
      marked: new Map(),
      disabled,
      cells: { ...cells, disabled },
      onPick: () => undefined,
      onFocus: () => undefined,
      onMenu: () => undefined,
      onDialog: () => undefined,
      onSelect: () => undefined,
      onSelection: () => undefined,
      onPickAll: () => undefined,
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
    expect(plain).toContain('+4')
  })
})

describe('未读', () => {
  const rows = (markup: string) => markup.match(/<li [^>]*data-row-item[^>]*>/g) ?? []

  it('未读的行带竖条和"已改"，焦点项带描边', () => {
    const markup = table([], false, 'p2', ['p1', 'p3'])
    const unread = rows(markup).filter((row) => row.includes(' data-unread="'))
    expect(unread.map((row) => /data-panel="([^"]+)"/.exec(row)?.[1])).toEqual(['p1', 'p3'])
    expect(markup.match(/data-testid="row-unread"/g)).toHaveLength(2)
    expect(rows(markup).filter((row) => row.includes(' data-focused="'))).toHaveLength(1)
  })
})

describe('落在哪几个镜头', () => {
  it('有镜头的写镜头几到几，没落入的写明，镜头表没读到时不写', () => {
    const markup = table([])
    expect(markup).toContain('第 1–2 个镜头')
    expect(markup.match(/data-testid="shots-link"/g)).toHaveLength(1)
    expect(markup.match(/data-testid="shots-none"/g)).toHaveLength(1)
  })
})

describe('表头全选框', () => {
  const head = (selected: readonly string[]) =>
    table(selected).match(/<[a-z]+ [^>]*data-testid="pick-all"[^>]*>/)?.[0] ?? ''

  it('一条没选时空着，选了一部分半选，全选时勾上', () => {
    expect(head([])).toContain('aria-checked="false"')
    expect(head([])).toContain('aria-label="全选"')
    expect(head(['p2'])).toContain('aria-checked="mixed"')
    expect(head(['p1', 'p2', 'p3'])).toContain('aria-checked="true"')
    expect(head(['p1', 'p2', 'p3'])).toContain('aria-label="全部取消选择"')
  })

  it('只读时照常能点', () => {
    const readOnly = table(['p2'], true).match(/<[a-z]+ [^>]*data-testid="pick-all"[^>]*>/)?.[0] ?? ''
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
      all: voiced,
      shotsOf: () => null,
      width: 1080,
      height: 1920,
      focused: null,
      unread: new Set<string>(),
      selected: new Set<string>(),
      pickAll: pickAllOf(1, 0, 0),
      marked: new Map(),
      disabled: false,
      cells,
      onPick: () => undefined,
      onFocus: () => undefined,
      onMenu: () => undefined,
      onDialog: () => undefined,
      onSelect: () => undefined,
      onSelection: () => undefined,
      onPickAll: () => undefined,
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
