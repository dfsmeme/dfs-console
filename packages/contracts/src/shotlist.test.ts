import { describe, expect, it } from 'vitest'
import {
  checkLines,
  motionEndMarkerName,
  motionMarkerName,
  motionOfMarker,
  motionSpan,
  openSeams,
  ShotList,
  scriptLines,
  seamsOf,
  shotListIssues,
  shotMarkerName,
  shotOfMarker,
  shotPanels,
} from './shotlist.ts'

const list = (shots: object[], motions: object[] = []) => ShotList.parse({ shots, motions })

describe('镜头表的格式', () => {
  it('镜头和动效按默认值补全', () => {
    expect(list([{ id: 's1' }], [{ id: 'm1', from: 's1', to: 's1', text: '慢推' }])).toMatchObject({
      shots: [{ id: 's1', lines: [], seconds: null, html: '', version: 0, by: 'owner' }],
      motions: [{ id: 'm1', from: 's1', to: 's1', text: '慢推', effect: null }],
    })
    expect(ShotList.safeParse({ motions: [{ id: 'm1', from: 's1', to: 's1', text: ' ' }] }).success).toBe(false)
  })

  it('ID 整份唯一，一句只落在一个镜头里，对着口播的镜头不写秒数', () => {
    const issues = shotListIssues(
      list(
        [
          { id: 's1', lines: ['l1'] },
          { id: 's2', lines: ['l1'], seconds: 2 },
        ],
        [{ id: 's1', from: 's1', to: 's2', text: '接' }],
      ),
    ).map((issue) => issue.message)
    expect(issues).toEqual([
      '镜头 s2 对着口播时不写秒数',
      '句 l1 同时在镜头 s1 和 s2 里：一句只落在一个镜头里',
      '动效 ID s1 重复：镜头和动效的 ID 整份里要唯一',
    ])
  })
})

describe('动效的范围和接缝', () => {
  const shots = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]

  it('起止按现在的顺序算，中间插进来的算在里面；起在止后面、起止不在时没有范围', () => {
    expect(motionSpan(shots, { from: 'b', to: 'd' })).toEqual({ from: 1, to: 3 })
    expect(motionSpan(shots, { from: 'd', to: 'b' })).toBeNull()
    expect(motionSpan(shots, { from: 'x', to: 'b' })).toBeNull()
  })

  it('相邻两个镜头之间的接缝只认挂着这两个镜头的动效，长动效不算', () => {
    const one = list(shots, [
      { id: 'm1', from: 'a', to: 'a', text: '进' },
      { id: 'm2', from: 'b', to: 'c', text: '推' },
    ])
    expect(openSeams(one).map((seam) => `${seam.after}|${seam.before}`)).toEqual(['a|b', 'c|d'])
    const whole = list(shots, [
      { id: 'm9', from: 'a', to: 'd', text: '整片慢推' },
      { id: 'm3', from: 'b', to: 'c', text: '卡片穿过去' },
    ])
    expect(seamsOf(whole).map((seam) => seam.motions)).toEqual([[], ['m3'], []])
    expect(openSeams(whole).map((seam) => seam.after)).toEqual(['a', 'c'])
  })
})

describe('镜头对着的口播', () => {
  const script = scriptLines([
    {
      id: 'p1',
      lines: [
        { id: 'l1', text: '一' },
        { id: 'l2', text: '二' },
      ],
    },
    {
      id: 'p2',
      lines: [
        { id: 'l3', text: '三' },
        { id: 'l4', text: '四' },
      ],
    },
  ])

  it('一个镜头能跨分镜；列出没落进镜头的句', () => {
    const check = checkLines(
      [
        { id: 's1', lines: ['l1'] },
        { id: 's2', lines: ['l2', 'l3'] },
      ],
      script,
    )
    expect(check.uncovered.map((line) => line.id)).toEqual(['l4'])
    expect([...check.shots]).toEqual([])
    expect(shotPanels({ lines: ['l2', 'l3'] }, script)).toEqual(['p1', 'p2'])
  })

  it('对着的句被删了、不再连续、先后颠倒都标出来', () => {
    const check = checkLines(
      [
        { id: 's1', lines: ['l3', 'gone'] },
        { id: 's2', lines: ['l1', 'l4'] },
        { id: 's3', lines: ['l2', 'l1'] },
      ],
      script,
    )
    expect(Object.fromEntries(check.shots)).toEqual({
      s1: { lost: ['gone'], broken: null },
      s2: { lost: [], broken: 'order' },
      s3: { lost: [], broken: 'order' },
    })
    expect(Object.fromEntries(checkLines([{ id: 's1', lines: ['l1', 'l3'] }], script).shots)).toEqual({
      s1: { lost: [], broken: 'gap' },
    })
  })
})

describe('样片里的标记', () => {
  it('镜头是 shot: 加镜头 ID', () => {
    expect(shotMarkerName('p4_s2')).toBe('shot:p4_s2')
    expect(shotOfMarker('shot:p4_s2')).toBe('p4_s2')
    expect(shotOfMarker('shot:a b')).toBeNull()
    expect(shotOfMarker('motion:m1')).toBeNull()
  })

  it('动效开头是 motion: 加 ID，结尾再加 :end', () => {
    expect(motionMarkerName('m3')).toBe('motion:m3')
    expect(motionEndMarkerName('m3')).toBe('motion:m3:end')
    expect(motionOfMarker('motion:m3')).toEqual({ id: 'm3', end: false })
    expect(motionOfMarker('motion:m3:end')).toEqual({ id: 'm3', end: true })
    expect(motionOfMarker('shot:m3')).toBeNull()
    expect(motionOfMarker('motion:')).toBeNull()
  })
})
