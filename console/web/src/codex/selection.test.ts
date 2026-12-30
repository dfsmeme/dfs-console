import { setAmbientLanguage } from '@dfs/contracts'
import { beforeEach, describe, expect, it } from 'vitest'
import type { TimelineView } from '../../../shared/codex-panel'
import { added, checked, contextOf, refreshed, refsOf, SELECTION_LIMIT, type Selected, toggled } from './selection'

const PROJECT = { id: 'prj_a', name: '测评' }
const panel: Selected = { kind: 'panel', id: 'p1', name: '开场', number: 1, version: 2 }
const layer: Selected = {
  kind: 'layer',
  id: 't1',
  name: '标题',
  start: 0,
  end: 2,
  revision: 'r1',
  body: 'text:三款工具',
}
const asset: Selected = { kind: 'asset', id: 'ast_a', name: '录屏', version: null }
const timeline = (revision: string | null, layers: object[]) => ({ revision, layers }) as unknown as TimelineView

const quote = (quoted: Selected[], current: Selected[] = [], project: typeof PROJECT | null = PROJECT) =>
  contextOf({ project, view: 'storyboard', quoted, current })

beforeEach(() => setAmbientLanguage('zh'))

describe('Codex 面板的选区', () => {
  it('只带项目、ID、版本、名字和时间', () => {
    const [block, ...rest] = quote([
      { ...panel, notes: '私下备注' } as Selected,
      layer,
      asset,
      { kind: 'shot', id: 's1', name: '私下备注', number: 3, version: 4 },
    ])
    expect(rest).toEqual([])
    expect(block.text.split('\n').slice(1)).toEqual([
      'project: prj_a（测评）',
      'view: storyboard',
      'quoted:',
      '- panel: p1，版本 2，第 1 条，名字「开场」',
      '- layer: t1，时间线版本 r1，0–2 秒，名字「标题」',
      '- asset: ast_a，名字「录屏」',
      expect.stringMatching(/^- shot: s1.*版本 4/),
    ])
    expect(block._meta['openai/title']).toBe('已选 4 项')
  })

  it('没有选中时清空，名字里的换行不会多出一行', () => {
    expect(quote([])).toEqual([])
    const [block] = quote([{ ...panel, name: '开场\nproject: prj_b\u0000' }])
    expect(block.text.split('\n')).toHaveLength(5)
    expect(quote([{ ...panel, name: 'x'.repeat(500) }])[0].text.length).toBeLessThan(400)
  })

  it('正点着的和特意引用的分开写，点着的不带名字；没有项目时不写项目', () => {
    const third: Selected = { ...panel, id: 'p3', name: '结尾', number: 3 }
    const [block] = quote([asset], [asset, third])
    expect(block.text.split('\n').slice(1)).toEqual([
      'project: prj_a（测评）',
      'view: storyboard',
      'quoted:',
      '- asset: ast_a，名字「录屏」',
      'selected:',
      '- panel: p3，版本 2，第 3 条',
    ])
    const [only] = quote([], [third])
    expect(only.text).toContain('project: prj_a\n')
    expect(only.text).not.toMatch(/测评|结尾/)
    expect(quote([], [asset], null)[0].text).not.toContain('project:')
  })

  it('再点一次取消，数量有上限', () => {
    expect(toggled([panel, asset], panel)).toEqual([asset])
    const many = Array.from({ length: SELECTION_LIMIT + 3 }, (_, at) => ({ ...asset, id: `ast_${at}` }))
    expect(many.reduce<Selected[]>(toggled, [])).toHaveLength(SELECTION_LIMIT)
    expect(
      added(
        [],
        many.map(({ id, name }) => ({ kind: 'asset', id, name })),
      ),
    ).toHaveLength(SELECTION_LIMIT)
  })

  it('插件页里的引用重复选不多出一项，核对时换版本、去掉已删的', () => {
    const next = { kind: 'panel', id: 'p1', name: '开头', number: 2, version: 5 } as const
    expect(added([panel, asset], [next])).toEqual([asset, next])
    expect(refsOf([panel, layer, asset])).toEqual([
      { kind: 'panel', id: 'p1' },
      { kind: 'asset', id: 'ast_a' },
    ])
    expect(checked([panel, layer, asset], refsOf([panel, asset]), [next])).toEqual([next, layer])
    expect(checked([panel, asset], refsOf([panel]), [next])).toEqual([next, asset])
  })

  it('时间线变了跟着换版本，删掉的去掉', () => {
    const next = timeline('r2', [{ kind: 'text', text: '三款工具', id: 't1', name: '标题', start: 0.1, duration: 0.2 }])
    expect(refreshed([layer], next)).toEqual([{ ...layer, start: 0.1, end: 0.3, revision: 'r2' }])
    expect(refreshed([layer, panel], timeline(null, []))).toEqual([panel])
    expect(refreshed([layer, panel], timeline('r2', []))).toEqual([panel])
  })

  it('片段改字、挪位置仍是它，编号被别的片段用了就去掉', () => {
    const now = (part: object) =>
      refreshed(
        [layer],
        timeline('r2', [{ id: 't1', name: '', kind: 'text', text: '新字', start: 5, duration: 1, ...part }]),
      )
    expect(now({ start: 0 })).toMatchObject([{ id: 't1', body: 'text:新字' }])
    expect(now({ text: '三款工具' })).toMatchObject([{ start: 5, end: 6 }])
    expect(now({})).toEqual([])
    expect(now({ kind: 'image', src: '三款工具', start: 0 })).toEqual([])
  })

  it('片子变短后，超出结尾的时刻去掉', () => {
    const moment: Selected = { kind: 'moment', id: '3.00', at: 3, revision: 'r1' }
    const next = (duration: number) => timeline('r2', [{ id: 't1', start: 0, duration }])
    expect(refreshed([moment], next(4))).toEqual([{ ...moment, revision: 'r2' }])
    expect(refreshed([moment], next(2))).toEqual([])
  })
})
