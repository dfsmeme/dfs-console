import { setAmbientLanguage } from '@dfs/contracts'
import { beforeEach, describe, expect, it } from 'vitest'
import type { BoardView, TimelineView } from '../../../shared/codex-panel'
import { contextOf, refreshed, replaced, SELECTION_LIMIT, type Selected, toggled } from './selection'

const PROJECT = { id: 'prj_a', name: '测评' }
const panel: Selected = { kind: 'panel', id: 'p1', name: '开场', number: 1, version: 2 }
const layer: Selected = { kind: 'layer', id: 't1', name: '标题', start: 0, end: 2, revision: 'r1' }
const asset: Selected = { kind: 'asset', id: 'ast_a', name: '录屏', start: null, end: null }
const board = (panels: { id: string; name: string; version: number }[]) => ({ panels }) as unknown as BoardView
const timeline = (revision: string | null, layers: object[]) => ({ revision, layers }) as unknown as TimelineView

beforeEach(() => setAmbientLanguage('zh'))

describe('Codex 面板的选区', () => {
  it('只带项目、ID、版本、名字和时间', () => {
    const [block, ...rest] = contextOf(PROJECT, [
      { ...panel, notes: '私下备注' } as Selected,
      layer,
      { ...asset, start: 1, end: 3.5 },
    ])
    expect(rest).toEqual([])
    expect(block.text.split('\n').slice(1)).toEqual([
      'project: prj_a（测评）',
      'panel: p1，版本 2，名字「开场」',
      'layer: t1，时间线版本 r1，0–2 秒，名字「标题」',
      'asset: ast_a，名字「录屏」，选中 1–3.5 秒',
    ])
    expect(block._meta['openai/title']).toBe('已选 3 项')
  })

  it('没有选中时清空，名字里的换行不会多出一行', () => {
    expect(contextOf(PROJECT, [])).toEqual([])
    const [block] = contextOf(PROJECT, [{ ...panel, name: '开场\nproject: prj_b\u0000' }])
    expect(block.text.split('\n')).toHaveLength(3)
    expect(contextOf(PROJECT, [{ ...panel, name: 'x'.repeat(500) }])[0].text.length).toBeLessThan(300)
  })

  it('再点一次取消，数量有上限，改范围不改顺序', () => {
    expect(toggled([panel, asset], panel)).toEqual([asset])
    const many = Array.from({ length: SELECTION_LIMIT + 3 }, (_, at) => ({ ...asset, id: `ast_${at}` }))
    expect(many.reduce<Selected[]>(toggled, [])).toHaveLength(SELECTION_LIMIT)
    const cut = { ...asset, start: 1, end: 2 }
    expect(replaced([asset, panel], cut)).toEqual([cut, panel])
  })

  it('内容变了跟着换版本和序号，删掉的去掉', () => {
    const moved = board([
      { id: 'p0', name: '新的', version: 1 },
      { id: 'p1', name: '开头', version: 5 },
    ])
    expect(refreshed([panel, asset], 'storyboard', moved)).toEqual([
      { ...panel, name: '开头', number: 2, version: 5 },
      asset,
    ])
    expect(refreshed([panel], 'storyboard', board([]))).toEqual([])
    const next = timeline('r2', [{ id: 't1', name: '标题', start: 0.1, duration: 0.2 }])
    expect(refreshed([layer], 'timeline', next)).toEqual([{ ...layer, start: 0.1, end: 0.3, revision: 'r2' }])
    expect(refreshed([layer, panel], 'timeline', timeline(null, []))).toEqual([panel])
  })
})
