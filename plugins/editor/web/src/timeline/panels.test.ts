import type { ShotListShotBrief } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import type { EditorBoard } from '../../../shared/panels'
import type { ObservedElement } from './observed'
import {
  type CodeSpan,
  codeSpansOf,
  findSegment,
  finestSegmentAt,
  matchPanels,
  momentAt,
  momentLines,
  outermostSequences,
  type PanelSpan,
  panelDetail,
  panelIndexAt,
  panelJumpTarget,
  panelLabel,
  panelsOverlapping,
  panelsText,
  panelTitle,
  rulerRows,
  segmentPlayAfterSeek,
} from './panels'
import { rulerMenuModel } from './ruler-menu-model'
import { playToggle, rulerCount } from './ruler-toggle'
import { elementKey, type TimelineElement } from './sequences'

const fps = 30
const code = (name: string, from: number, to: number, note: string | null = null): CodeSpan => ({
  code: name,
  from,
  to,
  note,
})
const brief = (id: string, name = '', voiceover = '', visual = '') => ({ id, name, voiceover, visual })

const panels = [brief('hook', '开场', '大家好\n今天讲', '桌面特写'), brief('demo'), brief('end', '收尾')]
const board = (list: ReturnType<typeof brief>[], shots: ShotListShotBrief[] = []): EditorBoard => ({
  panels: list,
  shots,
  motions: [],
  shotsProblem: null,
})
const spans = matchPanels([code('demo', 300, 600), code('hook', 0, 300), code('extra', 600, 900)], board(panels))
const [hook, demo, extra] = spans as [PanelSpan, PanelSpan, PanelSpan]

function sequence(name: string, from: number, to: number, parent: TimelineElement | null = null): TimelineElement {
  return {
    key: elementKey('sequence', parent ? [parent.key] : [], name, from, to),
    id: `${name}-${from}`,
    parentId: parent?.id ?? null,
    parentKey: parent?.key ?? null,
    kind: 'sequence',
    name,
    from,
    to,
    src: null,
    media: null,
    loops: null,
    muted: false,
    at: null,
    outerAt: null,
  }
}

const seen = (element: TimelineElement, spans = [{ from: element.from, to: element.to }]): ObservedElement => ({
  element,
  spans,
  settled: true,
})

describe('代码里的段对上分镜', () => {
  it('名字等于分镜 ID 的就是那条分镜，按先后排，对不上的留着代码里的名字', () => {
    expect(spans.map((span) => [span.code, span.panel?.id ?? null, span.number])).toEqual([
      ['hook', 'hook', 1],
      ['demo', 'demo', 2],
      ['extra', null, null],
    ])
    expect(spans.map(panelLabel)).toEqual(['第 1 条', '第 2 条', 'extra'])
    expect(panelTitle(hook)).toBe('第 1 条 开场')
    expect(panelTitle(demo)).toBe('第 2 条')
    expect(panelTitle(extra)).toBe('extra（不在分镜中）')
  })

  it('取不到分镜时都按代码里的名字', () => {
    expect(matchPanels([code('hook', 0, 30)], null).map(panelTitle)).toEqual(['hook（不在分镜中）'])
  })

  it('分镜里有、代码里没有的不画', () => {
    expect(spans.some((span) => span.panel?.id === 'end')).toBe(false)
  })

  it('重叠的画到下一段开头，同名同起点的 key 也不重', () => {
    const overlapped = matchPanels([code('a', 0, 400), code('b', 300, 600), code('b', 300, 600)], board(panels))
    expect(overlapped.map((span) => [span.key, span.from, span.to])).toEqual([
      ['a@0', 0, 300],
      ['b@300', 300, 600],
      ['b@300#2', 300, 600],
    ])
  })

  it('停住看得到口播和画面描述，对不上的写明', () => {
    expect(panelDetail(hook)).toEqual(['第 1 条分镜（分镜 ID hook）', '口播：大家好\n今天讲', '画面：桌面特写'])
    expect(panelDetail(demo)).toEqual(['第 2 条分镜（分镜 ID demo）'])
    expect(panelDetail({ ...extra, note: '另有 2 个小元素' })).toEqual([
      '分镜表和镜头表中没有 ID 为 extra 的分镜或镜头',
      '另有 2 个小元素',
    ])
  })
})

describe('Remotion 认最外层有名字的 Sequence', () => {
  it('有名字的外层里面的不算，没名字的外层不挡', () => {
    const wrapper = sequence('', 0, 900)
    const intro = sequence('intro', 0, 300, wrapper)
    const inner = sequence('title', 0, 100, intro)
    const body = sequence('body', 300, 900, wrapper)
    const found = outermostSequences([seen(wrapper), seen(intro), seen(inner), seen(body)])
    expect(found.map((span) => span.code)).toEqual(['intro', 'body'])
  })

  it('中间卸下过的一段算几段', () => {
    const intro = sequence('intro', 0, 600)
    expect(
      outermostSequences([
        seen(intro, [
          { from: 0, to: 100 },
          { from: 400, to: 600 },
        ]),
      ]),
    ).toEqual([code('intro', 0, 100), code('intro', 400, 600)])
  })
})

describe('Remotion 按镜头的标记认镜头', () => {
  it('名字是 shot: 加镜头 ID 的 Sequence 是标记，哪一层都认；有标记时不再按最外层的段', () => {
    const film = sequence('Film', 0, 900)
    const logo = sequence('logo', 0, 600, film)
    const first = sequence('shot:p1_s1', 0, 300, film)
    const second = sequence('shot:p1_s2', 300, 900)
    const found = codeSpansOf([seen(film), seen(logo), seen(first), seen(second)])
    expect(found).toEqual([code('p1_s1', 0, 300), code('p1_s2', 300, 900)])
  })

  it('没有标记的旧样片照旧按最外层有名字的段', () => {
    const intro = sequence('p1_s1', 0, 300)
    const body = sequence('p1_s2', 300, 900)
    expect(codeSpansOf([seen(intro), seen(body)]).map((span) => span.code)).toEqual(['p1_s1', 'p1_s2'])
  })
})

describe('分镜的标尺', () => {
  it('当前帧在哪一条', () => {
    expect(panelIndexAt(spans, 0)).toBe(0)
    expect(panelIndexAt(spans, 299)).toBe(0)
    expect(panelIndexAt(spans, 300)).toBe(1)
    expect(panelIndexAt(spans, 900)).toBe(-1)
  })

  it('片段在哪几条', () => {
    expect(panelsOverlapping(spans, 100, 200).map((span) => span.code)).toEqual(['hook'])
    expect(panelsText(panelsOverlapping(spans, 250, 650))).toBe('第 1 条 开场（hook） 至 extra（不在分镜中）（3 段）')
    expect(panelsText([])).toBeNull()
  })
})

describe('[ 和 ] 切分镜', () => {
  it('] 到下一条的开头，最后一条没有下一条', () => {
    expect(panelJumpTarget(spans, 0, fps, 1)).toBe(300)
    expect(panelJumpTarget(spans, 450, fps, 1)).toBe(600)
    expect(panelJumpTarget(spans, 600, fps, 1)).toBeNull()
  })

  it('[ 在一条里超过 0.5 秒时回到这一条开头，0.5 秒以内到上一条', () => {
    expect(panelJumpTarget(spans, 450, fps, -1)).toBe(300)
    expect(panelJumpTarget(spans, 316, fps, -1)).toBe(300)
    expect(panelJumpTarget(spans, 315, fps, -1)).toBe(0)
    expect(panelJumpTarget(spans, 5, fps, -1)).toBeNull()
  })
})

const shot = (id: string, number: number, panels: string[], voiceover = ''): ShotListShotBrief => ({
  id,
  number,
  lines: [],
  voiceover,
  panels,
  seconds: null,
})
const shotBoard = board(
  [brief('p1', '开场'), brief('p2'), brief('p3', '收尾')],
  [shot('s1', 1, ['p1'], '大家好'), shot('s2', 2, ['p1']), shot('s3', 3, ['p1', 'p2']), shot('s4', 4, ['p2'])],
)
const shotSpans = matchPanels(
  [
    code('s1', 0, 100),
    code('s2', 100, 300),
    code('x9', 300, 360),
    code('s3', 360, 600),
    code('s4', 600, 700),
    code('p3', 700, 900),
  ],
  shotBoard,
)

describe('分镜和镜头两层', () => {
  it('名字等于镜头 ID 的是镜头表里的那个镜头，写第几个镜头和落在哪几条', () => {
    expect(
      shotSpans.map((span) => [span.code, span.shot?.number ?? null, span.crossed.map((item) => item.number)]),
    ).toEqual([
      ['s1', 1, [1]],
      ['s2', 2, [1]],
      ['x9', null, []],
      ['s3', 3, [1, 2]],
      ['s4', 4, [2]],
      ['p3', null, [3]],
    ])
    expect(shotSpans.map(panelLabel)).toEqual(['1', '2', 'x9', '3', '4', '第 3 条'])
    expect(panelDetail(shotSpans[0] as PanelSpan)).toEqual([
      '第 1 个镜头（镜头 ID s1）',
      '第 1 条 开场',
      '口播：大家好',
    ])
    expect(panelDetail(shotSpans[3] as PanelSpan)).toEqual(['第 3 个镜头（镜头 ID s3）', '跨第 1、2 条'])
  })

  it('上面一层一条分镜从它第一句所在的镜头画到最后一句所在的镜头，跨两条的镜头上各占一半', () => {
    const [top, bottom] = rulerRows(shotSpans)
    expect(top?.name).toBe('分镜')
    expect(top?.segments.map((segment) => [segment.label, segment.secondary, segment.from, segment.to])).toEqual([
      ['第 1 条', '开场', 0, 300],
      ['第 1 条', '开场', 360, 480],
      ['第 2 条', null, 480, 700],
      ['第 3 条', '收尾', 700, 900],
    ])
    expect(top?.segments[2]?.detail).toContain('第 3 个镜头 跨第 1、2 条')
    expect(bottom?.name).toBe('镜头')
    expect(bottom?.segments.map((segment) => [segment.label, segment.missing, segment.open])).toEqual([
      ['1', false, 's1'],
      ['2', false, 's2'],
      ['x9', true, null],
      ['3', false, 's3'],
      ['4', false, 's4'],
    ])
    expect(rulerCount(rulerRows(shotSpans))).toBe('4 条 · 4 个镜头 · 1 段未匹配')
  })

  it('代码里没有镜头时只有一层', () => {
    const rows = rulerRows(spans)
    expect(rows.map((row) => row.name)).toEqual(['分镜'])
    expect(rows[0]?.segments.map((segment) => segment.label)).toEqual(['第 1 条', '第 2 条', 'extra'])
    expect(rulerRows([])).toEqual([])
    expect(rulerCount(rulerRows(matchPanels([code('a', 0, 10)], null)))).toBe('1 段，不在分镜中')
  })

  it('卡片写第几个镜头、在哪条和时间点', () => {
    const moment = momentAt(shotSpans, 150, fps)
    expect(moment.short).toBe('第 2 个镜头')
    expect(momentLines(moment)).toEqual(['所在：第 2 个镜头（镜头 ID s2，第 1 条 开场）', '时间：0:05.00（第 150 帧）'])
    expect(momentAt(shotSpans, 400, fps).where).toBe('第 3 个镜头（镜头 ID s3，跨第 1、2 条）')
    expect(momentAt(shotSpans, 800, fps).where).toBe('第 3 条 收尾（分镜 ID p3，代码中未分镜头）')
    expect(momentAt(shotSpans, 320, fps).where).toBe('代码中的段 x9（不在分镜中）')
    expect(momentLines(momentAt(shotSpans, 950, fps))).toEqual(['时间：0:31.20（第 950 帧）'])
  })
})

describe('只播、循环一段', () => {
  const rows = rulerRows(shotSpans)
  const s12 = findSegment(rows, 's2@100')
  const band1 = rows[0]?.segments[0]

  it('跳到这段里不变；循环的跟着同一层换段，只播的跳出去就停', () => {
    expect(segmentPlayAfterSeek(rows, { key: 's2@100', loop: true }, 200)).toEqual({ key: 's2@100', loop: true })
    expect(segmentPlayAfterSeek(rows, { key: 's2@100', loop: true }, 400)).toEqual({ key: 's3@360', loop: true })
    expect(segmentPlayAfterSeek(rows, { key: 's2@100', loop: true }, 800)).toBeNull()
    expect(segmentPlayAfterSeek(rows, { key: band1?.key ?? '', loop: true }, 800)).toEqual({
      key: 'panel:p3@700',
      loop: true,
    })
    expect(segmentPlayAfterSeek(rows, { key: 's2@100', loop: false }, 400)).toBeNull()
    expect(segmentPlayAfterSeek(rows, null, 400)).toBeNull()
  })

  it('顶上的开关循环播放头所在最细的那段', () => {
    expect(finestSegmentAt(rows, 150)?.label).toBe('2')
    expect(finestSegmentAt(rows, 800)?.label).toBe('第 3 条')
    const off = playToggle(rows, null, () => 150)
    expect([off.label, off.pressed, off.next()?.label]).toEqual(['循环当前镜头', false, '2'])
    const on = playToggle(rows, { key: 's2@100', loop: false }, () => 150)
    expect([on.label, on.pressed, on.next()]).toEqual(['仅播放 2', true, null])
  })

  it('右键菜单：跳到开头、仅播放、循环、在分镜中查看、爬坡', () => {
    if (!s12) throw new Error('没有第 2 个镜头')
    expect(rulerMenuModel(s12, { play: null, embedded: true }).map((entry) => [entry.label, entry.disabled])).toEqual([
      ['跳到开头', null],
      ['仅播放此镜头', null],
      ['循环此镜头', null],
      ['在镜头表中查看', null],
      ['爬坡', null],
    ])
    const playing = rulerMenuModel(s12, { play: { key: s12.key, loop: true }, embedded: false })
    expect(playing.map((entry) => entry.label)).toEqual([
      '跳到开头',
      '仅播放此镜头',
      '停止循环',
      '在镜头表中查看',
      '爬坡',
    ])
    expect(playing[3]?.disabled).toBe('在工作台中打开剪辑后可跳转')
    expect(playing[4]?.disabled).toBe('在工作台中打开剪辑后可爬坡')
    const loose = findSegment(rows, 'x9@300')
    if (!loose) throw new Error('没有对不上的段')
    expect(rulerMenuModel(loose, { play: null, embedded: true }).map((entry) => entry.label)[1]).toBe('仅播放此段')
    expect(rulerMenuModel(loose, { play: null, embedded: true })[3]?.disabled).toBe(
      '分镜表和镜头表中没有 x9：代码中镜头的标记须写成 shot: 加镜头 ID',
    )
    expect(rulerMenuModel(loose, { play: null, embedded: true })[4]?.disabled).toBe(
      '分镜表和镜头表中没有 x9，只能整片爬坡',
    )
    if (!band1) throw new Error('没有第 1 条')
    expect(rulerMenuModel(band1, { play: null, embedded: true })[2]?.label).toBe('循环此分镜')
    expect(rulerMenuModel({ ...s12, to: s12.from + 1 }, { play: null, embedded: true })[1]?.disabled).toMatch(/过短/)
  })
})
