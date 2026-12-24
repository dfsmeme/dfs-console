import { type EditLayer, setAmbientLanguage } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import type { BoardView } from '../../../shared/codex-panel'
import { openingOf } from './app'
import { changedLayers, changedPanels } from './changes'
import { awayReason } from './data'
import { inSidebar } from './host'
import { placesOf, withPlace } from './memory'
import { onlyRealInput } from './real-input'
import { coveredHeight, guessedHeight } from './room'
import { cutsOf, lanesOf } from './tracks'

const layer = (id: string, start: number, duration: number, extra: object = {}) =>
  ({ id, kind: 'text', start, duration, hidden: false, ...extra }) as unknown as EditLayer
const board = (...panels: [string, number, string][]) =>
  ({ panels: panels.map(([id, version, by]) => ({ id, version, by })) }) as unknown as BoardView
const NONE = new Set<string>()

describe('Codex 面板', () => {
  it('从工具结果和链接认出要打开的项目和内容', () => {
    expect(openingOf({ project: 'prj_a', view: 'timeline' })).toEqual({ project: 'prj_a', view: 'timeline' })
    expect(openingOf({ path: '/p/prj_a?tab=x' })).toEqual({ project: 'prj_a', view: null })
    expect(openingOf({ path: '/', view: 'settings' })).toEqual({ project: null, view: null })
    expect(openingOf(null)).toEqual({ project: null, view: null })
  })

  it('侧栏打开的页面带应用内链接，对话旁的没有', () => {
    expect(inSidebar({ 'openai/deepLink': { url: '/' } })).toBe(true)
    expect(inSidebar({ 'openai/deepLink': { url: 'https://example.com/' } })).toBe(false)
    expect(inSidebar({})).toBe(false)
  })

  it('只认用户自己的输入，自动操作拦下，用户点击后控件自己补发的放行', () => {
    let time = 0
    let blocked = 0
    let clicks = 0
    let listen: (event: Event) => void = () => {}
    const target = { addEventListener: (_: string, check: typeof listen) => (listen = check), removeEventListener() {} }
    onlyRealInput(
      target as unknown as EventTarget,
      () => blocked++,
      () => time,
    )
    const send = (isTrusted: boolean) => {
      let stopped = false
      const stop = () => {
        stopped = true
      }
      listen({ isTrusted, stopImmediatePropagation: stop, preventDefault() {} } as unknown as Event)
      if (!stopped) clicks++
    }
    send(false)
    expect([clicks, blocked]).toEqual([0, 1])
    send(true)
    send(false)
    expect([clicks, blocked]).toEqual([2, 1])
    time = 5000
    send(false)
    expect([clicks, blocked]).toEqual([2, 2])
  })

  it('工作台没开时说清是谁停的，过长的报错截短', () => {
    setAmbientLanguage('zh')
    expect(awayReason({ state: 'stopped', reason: 'by-user', message: 'x' })).toBe('工作台服务已由你停止')
    expect(awayReason({ state: 'stopped' })).toBe('')
    expect(awayReason({ state: 'stopped', reason: 'failed', message: 'throw err;\n  at '.repeat(100) }).length).toBe(
      241,
    )
  })

  it('标出助手改过的分镜，用户自己改过后去掉', () => {
    const before = board(['p1', 1, 'owner'], ['p2', 1, 'agent'])
    expect(changedPanels(null, before, NONE)).toEqual(NONE)
    const after = board(['p1', 2, 'agent'], ['p2', 1, 'agent'], ['p3', 1, 'agent'])
    const changed = changedPanels(before, after, NONE)
    expect([...changed]).toEqual(['p1', 'p3'])
    expect([...changedPanels(after, board(['p1', 3, 'owner'], ['p3', 1, 'agent']), changed)]).toEqual(['p3'])
  })

  it('标出不是自己改的图层', () => {
    const before = [layer('a', 0, 1), layer('b', 1, 1)]
    const after = [layer('a', 0, 2), layer('b', 1, 2), layer('c', 3, 1)]
    expect([...changedLayers(before, after, new Set(['b']), NONE)]).toEqual(['a', 'c'])
    expect(changedLayers(null, after, NONE, NONE)).toEqual(NONE)
  })

  it('不重叠的同类图层排在一行，切点不算隐藏的图层', () => {
    const layers = [layer('a', 0, 2), layer('b', 2, 1), layer('c', 1, 1), layer('d', 5, 1, { hidden: true })]
    expect(lanesOf(layers).map((lane) => lane.map(({ id }) => id))).toEqual([['c'], ['a', 'b', 'd']])
    expect(cutsOf(layers, 3)).toEqual([0, 1, 2, 3])
  })

  it('按宿主给的遮挡让出底部，没给时按输入框状态估', () => {
    expect(coveredHeight([{ x: 100, y: 700, width: 600, height: 90 }], 1000, 800)).toBe(100)
    expect(coveredHeight([{ x: 0, y: 0, width: 1000, height: 50 }], 1000, 800)).toBe(0)
    expect(guessedHeight(true, true)).toBeLessThan(guessedHeight(false, false))
    expect(guessedHeight(false, true)).toBeGreaterThan(guessedHeight(false, false))
  })

  it('每个对话记住自己的位置，坏掉的记录不用', () => {
    const place = { project: 'prj_a', view: 'timeline' as const }
    const places = withPlace(withPlace([], 'one', place), 'two', { ...place, project: 'prj_b' })
    expect(placesOf(JSON.stringify(withPlace(places, 'one', { ...place, view: 'assets' })))).toEqual([
      ['one', { project: 'prj_a', view: 'assets' }],
      ['two', { project: 'prj_b', view: 'timeline' }],
    ])
    expect(placesOf('{')).toEqual([])
    expect(placesOf('[["one",{"project":"prj_a","view":"gone"}],3]')).toEqual([])
  })
})
