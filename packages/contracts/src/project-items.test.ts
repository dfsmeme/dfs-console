import { describe, expect, it } from 'vitest'
import { PluginId, PluginManifest } from './plugin.ts'
import { isPlace, itemKindOf, itemSource, sourceKey } from './project-items.ts'
import { CitationSource } from './view.ts'

const board = {
  id: 'board',
  name: '分镜表',
  scope: 'project',
  command: ['node', '{repoDir}', '{port}', '{base}'],
  health: 'health',
}
const items = {
  path: 'api/items',
  kinds: [
    { id: 'style', name: '风格', key: 'style', params: { section: 'style' } },
    { id: 'panel', name: '分镜', key: 'panel' },
  ],
}

describe('清单里登记项目内容', () => {
  it('种类不能重复，项目内容那一行指的种类要登记过，没有窗口的插件不能写', () => {
    const accepts = (extra: Record<string, unknown>) => PluginManifest.safeParse({ ...board, ...extra }).success
    expect(accepts({ items })).toBe(true)
    expect(accepts({ items: { ...items, kinds: [] } })).toBe(false)
    expect(accepts({ items: { ...items, kinds: [items.kinds[1], items.kinds[1]] } })).toBe(false)
    expect(accepts({ items, panel: false })).toBe(false)
    expect(accepts({ items, workspace: { content: { name: '风格', items: 'style' } } })).toBe(true)
    expect(accepts({ items, workspace: { content: { name: '风格', items: 'asset' } } })).toBe(false)
    expect(accepts({ workspace: { content: { name: '风格', items: 'style' } } })).toBe(false)
  })
})

describe('定位', () => {
  const manifest = PluginManifest.parse({ ...board, items })
  const [style, panel] = manifest.items?.kinds ?? []
  if (!style || !panel) throw new Error('没有种类')

  it('种类和编号拼出定位，定位认回种类和编号；多一个参数、别的窗口都不认', () => {
    const source = itemSource('board', style, 'sty_1')
    expect(source).toEqual({ window: 'board', params: { section: 'style', style: 'sty_1' } })
    expect(itemKindOf(manifest, source)).toEqual({ kind: style, id: 'sty_1' })
    expect(itemKindOf(manifest, itemSource('board', panel, 'p1'))).toEqual({ kind: panel, id: 'p1' })
    expect(itemKindOf(manifest, { window: 'board', params: { panel: 'p1', style: 'x' } })).toBeNull()
    expect(itemKindOf(manifest, { window: 'board', params: { section: 'look', style: 'x' } })).toBeNull()
    expect(itemKindOf(manifest, { window: 'other', params: { panel: 'p1' } })).toBeNull()
  })

  it('参数的先后不影响是不是同一处', () => {
    expect(sourceKey({ window: 'a', params: { x: '1', y: '2' } })).toBe(
      sourceKey({ window: 'a', params: { y: '2', x: '1' } }),
    )
    expect(sourceKey({ window: 'a', params: { x: '1' } })).not.toBe(sourceKey({ window: 'b', params: { x: '1' } }))
  })

  it('窗口名不对、没有参数、多出字段的不收', () => {
    expect(CitationSource.safeParse({ window: 'board', params: { panel: 'p1' } }).success).toBe(true)
    expect(CitationSource.safeParse({ window: 'console.files', params: { path: 'a' } }).success).toBe(true)
    for (const bad of [
      { window: '../x', params: { panel: 'p1' } },
      { window: 'board', params: {} },
      { window: 'board', params: { panel: 'p1' }, url: 'x' },
      null,
    ])
      expect(CitationSource.safeParse(bad).success).toBe(false)
  })
})

describe('能定位、不算项目内容的位置', () => {
  const manifest = {
    id: PluginId.parse('editor'),
    places: [
      { key: 'shot', with: [] },
      { key: 'from', with: ['to', 'composition'] },
    ],
  }

  it('只认登记的 key 和它带的参数，空值不算', () => {
    expect(isPlace(manifest, { window: 'editor', params: { shot: 's1' } })).toBe(true)
    expect(isPlace(manifest, { window: 'editor', params: { from: 's1+1', to: 's2+0.5' } })).toBe(true)
    expect(isPlace(manifest, { window: 'editor', params: { to: 's2+0.5' } })).toBe(false)
    expect(isPlace(manifest, { window: 'editor', params: { shot: 's1', to: 's2' } })).toBe(false)
    expect(isPlace(manifest, { window: 'editor', params: { from: 's1+1', to: '' } })).toBe(false)
    expect(isPlace(manifest, { window: 'board', params: { shot: 's1' } })).toBe(false)
  })
})
