import { describe, expect, it } from 'vitest'
import type { PanelView } from '../../../shared/api'
import {
  firstPlayable,
  hasTakes,
  missingTakesText,
  needsSeek,
  playableAfter,
  takeCommentText,
  takeRequest,
  takeStops,
  takesTitle,
} from './takes'

const take = (start: number, end: number, assetId = 'rec') => ({ assetId, start, end })

function panel(id: string, lines: PanelView['lines']) {
  return { id, lines } as PanelView
}

const panels = [
  panel('p1', [
    { id: 'a', text: '第一句', take: take(1, 2) },
    { id: 'b', text: '第二句', take: take(13.2, 23.8) },
  ]),
  panel('p2', [{ id: 'c', text: '没有录音' }]),
  panel('p3', [
    { id: 'd', text: '第四句', take: take(30, 31.5) },
    { id: 'e', text: '第五句' },
  ]),
]

describe('试听口播的一串', () => {
  it('按句序排，没有录音段的留着位置、播的时候跳过', () => {
    const stops = takeStops(panels, { kind: 'panels', panels: ['p3', 'p1', 'p2'] })
    expect(stops.map((stop) => `${stop.panelAt + 1}.${stop.lineAt + 1}`)).toEqual(['1.1', '1.2', '2.1', '3.1', '3.2'])
    expect(firstPlayable(stops)).toBe(0)
    expect(playableAfter(stops, 1, 1)).toBe(3)
    expect(playableAfter(stops, 3, 1)).toBeNull()
    expect(playableAfter(stops, 3, -1)).toBe(1)
    expect(missingTakesText(stops)).toBe('第 2 条第 1 句、第 3 条第 2 句还没有录音段，跳过')
  })

  it('一条里的只写第几句；一句的只有它自己', () => {
    expect(missingTakesText(takeStops(panels, { kind: 'panels', panels: ['p3'] }))).toBe('第 2 句还没有录音段，跳过')
    const one = takeStops(panels, { kind: 'line', panel: 'p1', line: 'b' })
    expect(one).toHaveLength(1)
    expect(takesTitle(panels, { kind: 'line', panel: 'p1', line: 'b' }, one)).toBe('第 1 条 · 第 2 句的录音段')
  })

  it('标题：几条写号码，全部是整份', () => {
    const all = { kind: 'panels', panels: ['p1', 'p2', 'p3'] } as const
    expect(takesTitle(panels, all, [])).toBe('试听口播 · 整份')
    expect(takesTitle(panels, { kind: 'panels', panels: ['p3', 'p1'] }, [])).toBe('试听口播 · 第 1、3 条')
  })

  it('一句都没有时没得听', () => {
    expect(hasTakes([panels[1] as PanelView])).toBe(false)
    expect(hasTakes(panels)).toBe(true)
    expect(firstPlayable(takeStops(panels, { kind: 'panels', panels: ['p2'] }))).toBeNull()
  })

  it('意见开头写第几句和起止；在素材库中打开带起止', () => {
    const [stop] = takeStops(panels, { kind: 'line', panel: 'p1', line: 'b' })
    expect(stop && takeCommentText(stop)).toBe('第 2 句的录音段 0:13.2–0:23.8：')
    expect(takeRequest(take(13.2, 23.8))).toEqual({
      plugin: 'assets',
      params: { asset: 'rec', from: '13.2', to: '23.8' },
    })
  })

  it('下一句接着上一句的终点时不跳', () => {
    expect(needsSeek(23.81, 23.8)).toBe(false)
    expect(needsSeek(23.8, 30)).toBe(true)
  })
})
