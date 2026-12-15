import { describe, expect, it } from 'vitest'
import { tierThumbWidth } from '../../../shared/api'
import { commentWhere, reviewEntry } from './comments'
import { issueCount, panelStarts } from './format'
import { designText, fillItems, fillText } from './hand-off'
import { relayCounts, relayNames, stripLayout, tickStep } from './strip-layout'
import { board, motion, shot } from './testing'

describe('镜头表上分镜的边界', () => {
  it('指定归属的空拍把一条隔开，两段各自标出开始', () => {
    const state = board()
    state.shots = [shot('s1', 1, ['l1'], ['p1']), shot('s2', 2, [], ['p2']), shot('s3', 3, ['l2'], ['p1'])]
    expect([...panelStarts(state).keys()]).toEqual(['s1', 's2', 's3'])
    expect(stripLayout(state).panels.map((p) => p.id)).toEqual(['p1', 'p2', 'p1'])
  })
  it('只在镜头开头就是这条分镜时画分隔线，跨进来的那条不另画', () => {
    const starts = panelStarts(board())
    expect([...starts.entries()].map(([shotId, panel]) => [shotId, panel.id])).toEqual([['s1', 'p1']])
  })
})

describe('要补全的地方', () => {
  it('没落进镜头的句、句子对不上的镜头、没盖住的接缝、范围对不上的动效都数进来', () => {
    const state = board()
    expect(issueCount(state)).toBe(4)
    const items = fillItems(state)
    expect(items).toHaveLength(4)
    expect(items[0]).toContain('l4')
    expect(items.join('\n')).toContain('第 2、3 个镜头之间')
    expect(items.join('\n')).toContain('m2')
    const text = fillText(state)
    expect(text.ok && text.text).toContain('shotlist-design')
  })
})

describe('交给助手的意见', () => {
  it('镜头和动效一起时写明是哪几个，动效带上范围和挂的效果', () => {
    const state = board()
    state.motions[0] = motion('m1', 1, 2, { effect: { id: 'e1', name: 'card-story', missing: false } })
    expect(commentWhere(state, ['s2', 'm1'], 'zh')).toBe('S02 和动效 m1')
    const note = reviewEntry({ targets: ['m1'], text: '慢', effect: { id: 'e1', name: 'card-story' } }, state)
    expect(note.detail).toContain('动效 m1（第 1–2 个镜头）')
    expect(note.detail).toContain('挂着效果《card-story》')
    expect(note.instructions.effect).toContain('effect-reference')
    expect(note.cluster).toBe('motion:m1')
    expect(reviewEntry({ targets: ['gone'], text: 'x' }, state).detail).toContain('gone')
    expect(reviewEntry({ targets: ['s3'], text: 'x' }, state).capture).toBeUndefined()
    const spot = { node: 1, name: '标题', text: '', tag: '<h1>', box: { x: 1, y: 2, width: 3, height: 4 } }
    const picked = reviewEntry({ targets: ['s1'], text: 'x', spot }, state)
    expect(picked.focused).toBe(true)
    expect(JSON.parse(picked.capture ?? '')).toEqual({ shot: 's1', frame: 'k', boxes: [{ ...spot.box, label: 's1' }] })
  })
})

describe('重画关键帧', () => {
  it('按镜头表的顺序写第几个和 ID', () => {
    const text = designText(board(), ['s2', 's1'])
    expect(text.ok && text.text).toContain('第 1、2 个镜头')
  })
})

describe('镜头带', () => {
  it('每个镜头按时长排：有口播按 voiceSeconds，没口播按秒数，都没有的按 1.5 秒并标估的', () => {
    const state = board()
    state.shots = [
      shot('s1', 1, ['l1'], ['p1'], { voiceSeconds: 2 }),
      shot('s2', 2, ['l2', 'l3'], ['p1', 'p2'], { voiceSeconds: 4 }),
      shot('s3', 3, [], [], { seconds: null }),
      shot('s4', 4, [], [], { seconds: 3 }),
    ]
    const layout = stripLayout(state)
    expect(layout.shots.map((entry) => [entry.start, entry.seconds, entry.estimated])).toEqual([
      [0, 2, false],
      [2, 4, false],
      [6, 1.5, true],
      [7.5, 3, false],
    ])
    expect(layout.total).toBe(10.5)
    expect(fillItems(state)).toContain(
      '第 3 个镜头（s3）没关联口播也没写秒数，先核对动效，接用口播就补句引用和起点，确实无口播才写 seconds',
    )
  })

  it('分镜从第一句所在的镜头画到最后一句所在的镜头，跨两条的镜头两块各占一半；后面没口播的镜头空着', () => {
    const state = board()
    state.shots = [
      shot('s1', 1, ['l1'], ['p1'], { voiceSeconds: 2 }),
      shot('s2', 2, ['l2', 'l3'], ['p1', 'p2'], { voiceSeconds: 4 }),
      shot('s3', 3, [], [], { seconds: 2 }),
    ]
    expect(stripLayout(state).panels.map((panel) => [panel.id, panel.start, panel.end])).toEqual([
      ['p1', 0, 4],
      ['p2', 4, 6],
    ])
  })

  it('动效从第一个镜头盖到最后一个，重叠的另起一行；范围坏了的另列', () => {
    const state = board()
    state.motions = [motion('m1', 1, 2), motion('m2', 2, 2), motion('m3', 3, 3), motion('m4', 1, null)]
    const layout = stripLayout(state)
    expect(layout.motions.map((band) => [band.motion.id, band.lane, band.long])).toEqual([
      ['m1', 0, true],
      ['m2', 1, false],
      ['m3', 0, false],
    ])
    expect(layout.lanes).toBe(2)
    expect(layout.lost.map((item) => item.id)).toEqual(['m4'])
  })

  it('接力数、断开数和要描边的名字都按接缝的判断来；截图只取几档宽，刻度按缩放挑', () => {
    const seams = [
      { after: 's1', before: 's2', motions: ['m1'], relay: { kind: 'linked' as const, names: ['卡'] } },
      { after: 's2', before: 's3', motions: ['m1'], relay: { kind: 'unrelayed' as const, names: [] } },
      { after: 's3', before: 's4', motions: [], relay: { kind: 'apart' as const, names: [] } },
    ]
    expect(relayCounts(seams)).toEqual({ linked: 1, unrelayed: 1 })
    expect([...(relayNames(seams).get('s2') ?? [])]).toEqual(['卡'])
    expect([40, 56, 57, 100, 400].map((width) => tierThumbWidth(width, 1080))).toEqual([112, 112, 224, 224, 720])
    expect(tierThumbWidth(400, 600)).toBe(600)
    expect([100, 30, 2].map(tickStep)).toEqual([1, 2, 30])
  })
})
