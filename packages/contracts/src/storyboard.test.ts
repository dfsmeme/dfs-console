import { describe, expect, it } from 'vitest'
import {
  frameRefText,
  mediaClock,
  PanelLine,
  panelBriefs,
  panelText,
  parseClock,
  parseFrameRef,
  Storyboard,
  StoryboardMaterial,
  StoryboardPanel,
  segmentProblem,
  segmentText,
  storyboardBrief,
  storyboardIssues,
  styleIdsUsed,
  styleLayers,
  takeSeconds,
  takeStillFits,
} from './storyboard.ts'

const ASSET = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
const STYLE_A = 'sty_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
const STYLE_B = 'sty_01JBQ7Z8J3X6V2M4N5P6Q7R8SA'

describe('分镜的格式', () => {
  it('只给 ID 的一条分镜、空的分镜表按默认值补全', () => {
    expect(Storyboard.parse({})).toMatchObject({
      width: 1080,
      height: 1920,
      style: { styleIds: [], notes: '' },
      panels: [],
    })
    expect(StoryboardPanel.parse({ id: 'hub_1' })).toMatchObject({
      name: '',
      lines: [],
      visual: '',
      materials: [],
      notes: '',
    })
    expect(StoryboardPanel.parse({ id: 'hub_1', seconds: 3, style: { notes: 'x' } })).not.toHaveProperty('seconds')
  })

  it('还没有的素材要写拍什么，工程文件只能是项目目录里的相对路径', () => {
    const panel = (material: object) => StoryboardPanel.safeParse({ id: 'a', materials: [{ id: 'm1', ...material }] })
    expect(panel({}).success).toBe(false)
    expect(panel({ what: '录一段提问' }).success).toBe(true)
    expect(panel({ ref: { kind: 'asset', assetId: ASSET } }).success).toBe(true)
    expect(panel({ ref: { kind: 'file', path: 'remotion/public/图 1.png' } }).success).toBe(true)
    for (const path of ['../a.png', 'a/../../b.png', '/etc/passwd', 'a//b.png', 'a\\b.png', './a.png'])
      expect(panel({ ref: { kind: 'file', path } }).success).toBe(false)
  })

  it('分镜、句的 ID 整份唯一，素材的 id 一条分镜里唯一', () => {
    const board = Storyboard.parse({
      panels: [
        { id: 'a', materials: [{ id: 'm1', what: 'x' }], lines: [{ id: 'l1', text: '一' }] },
        { id: 'b', materials: [{ id: 'm1', what: 'y' }], lines: [{ id: 'l2', text: '二' }] },
        {
          id: 'a',
          materials: [
            { id: 'm2', what: 'x' },
            { id: 'm2', what: 'y' },
          ],
          lines: [{ id: 'l1', text: '三' }],
        },
      ],
    })
    expect(storyboardIssues(board).map((issue) => issue.message)).toEqual([
      '分镜 ID a 重复：整份里要唯一',
      '分镜 a 的素材 id m2 重复：一个分镜里要唯一',
      '句 ID l1 重复：整份里要唯一',
    ])
  })
})

describe('给剪辑和镜头表的分镜', () => {
  const board = Storyboard.parse({
    panels: [
      {
        id: 'hook',
        name: '开场',
        lines: [
          { id: 'l1', text: '第一句', take: { assetId: ASSET, start: 1, end: 2.5 } },
          { id: 'l2', text: '第二句' },
        ],
        visual: '桌面',
        materials: [{ id: 'm1', what: '录屏' }],
      },
      { id: 'end' },
    ],
  })

  it('按顺序给 ID、名字、口播、画面描述，和带录音段的每一句', () => {
    expect(panelBriefs(board)).toEqual({
      panels: [
        {
          id: 'hook',
          name: '开场',
          voiceover: '第一句\n第二句',
          visual: '桌面',
          lines: [
            { id: 'l1', text: '第一句', take: { assetId: ASSET, start: 1, end: 2.5 } },
            { id: 'l2', text: '第二句' },
          ],
        },
        { id: 'end', name: '', voiceover: '', visual: '', lines: [] },
      ],
    })
  })

  it('给镜头表的带画幅、句 ID、配图素材和整份的版本号', () => {
    const brief = storyboardBrief(7, board)
    expect(brief).toMatchObject({ revision: 7, width: 1080, height: 1920, problem: null })
    expect(brief.panels[0]?.lines.map((line) => line.id)).toEqual(['l1', 'l2'])
    expect(brief.panels[0]?.materials[0]?.id).toBe('m1')
  })
})

describe('叠好的风格', () => {
  const [B1, B2, S1, M] = ['1', '2', '3', '7'].map((n) => `${STYLE_A.slice(0, -1)}${n}`) as string[]
  const brands = new Set([B1, B2])
  const isBrand = (id: string) => brands.has(id)
  const board = (styleIds: (string | undefined)[], notes = '', main: string | null = null) => ({
    style: { styleIds: styleIds as string[], notes, main, noMain: false },
  })
  const shown = (whole: ReturnType<typeof board>, brandOf: (id: string) => boolean | null = isBrand) =>
    styleLayers(whole, brandOf).map((layer) =>
      layer.kind === 'notes' ? layer.notes : `${layer.styleId}:${layer.brand}${layer.main ? ':主风格' : ''}`,
    )

  it('三层从高到低：品牌风格、整份的风格描述、主风格', () => {
    expect(shown(board([B2, B1], '整份的', M))).toEqual([`${B2}:true`, `${B1}:true`, '整份的', `${M}:false:主风格`])
    expect(shown(board([], '', M))).toEqual([`${M}:false:主风格`])
  })

  it('整份上的品牌风格去掉了品牌标记：只当长相，排在描述后面、主风格前面', () => {
    expect(shown(board([S1], '整份的', M))).toEqual(['整份的', `${S1}:false`, `${M}:false:主风格`])
  })

  it('主风格标成了品牌：排进品牌层，照旧是主风格', () => {
    expect(shown(board([B1], '', B2))).toEqual([`${B1}:true`, `${B2}:true:主风格`])
  })

  it('空的描述不成层；不知道是不是品牌的排在品牌后面，主风格取不到时照旧在最下面', () => {
    expect(shown(board([], '  '))).toEqual([])
    const half = (id: string) => (id === S1 || id === M ? null : isBrand(id))
    expect(shown(board([S1, B1], '整份的', M), half)).toEqual([
      `${B1}:true`,
      `${S1}:null`,
      '整份的',
      `${M}:null:主风格`,
    ])
  })
})

describe('风格的格式', () => {
  it('关联的有序、不重复、最多 8 条', () => {
    const ids = (count: number) => Array.from({ length: count }, (_, n) => `${STYLE_A.slice(0, -1)}${n}`)
    const parses = (styleIds: string[]) => Storyboard.safeParse({ style: { styleIds } }).success
    expect([parses(ids(8)), parses(ids(9)), parses([STYLE_A, STYLE_A]), parses(['x'])]).toEqual([
      true,
      false,
      false,
      false,
    ])
  })

  it('一份分镜用到的全部风格，去重，含主风格', () => {
    const board = Storyboard.parse({ style: { styleIds: [STYLE_A], main: STYLE_B } })
    expect(styleIdsUsed(board)).toEqual([STYLE_A, STYLE_B])
    expect(styleIdsUsed(Storyboard.parse({ style: { main: STYLE_B } }))).toEqual([STYLE_B])
  })

  it('整份的主风格：没写是空的；有主风格时不能写不用，也不能同时挂成品牌风格', () => {
    expect(Storyboard.parse({}).style).toEqual({ main: null, noMain: false, styleIds: [], notes: '' })
    expect(Storyboard.parse({ style: { styleIds: [STYLE_A] } }).style.main).toBeNull()
    const parses = (style: object) => Storyboard.safeParse({ style }).success
    expect([
      parses({ main: STYLE_A }),
      parses({ noMain: true }),
      parses({ main: STYLE_A, noMain: true }),
      parses({ main: STYLE_A, styleIds: [STYLE_A] }),
      parses({ main: 'x' }),
    ]).toEqual([true, true, false, false, false])
  })
})

describe('画面稿里素材的地址', () => {
  it('认素材库、工程文件、关联素材，带定格的秒数', () => {
    expect(parseFrameRef(`asset:${ASSET}`)).toEqual({ kind: 'asset', assetId: ASSET, at: null })
    expect(parseFrameRef('project:remotion/public/a b.mp4#t=3.5')).toEqual({
      kind: 'file',
      path: 'remotion/public/a b.mp4',
      at: 3.5,
    })
    expect(parseFrameRef('material:m1')).toEqual({ kind: 'material', id: 'm1', at: null })
  })

  it('别的地址和跑出项目目录的路径都不认', () => {
    for (const text of [
      'https://example.com/a.png',
      'project:../a.png',
      'project:%2e%2e/a.png',
      'project:a/%2e%2e/%2e%2e/b.png',
      'project:/etc/passwd',
      'data:image/png;base64,xx',
      'javascript:alert(1)',
      'asset:ast_short',
      'api/media/file?p=a.png',
    ])
      expect(parseFrameRef(text)).toBeNull()
  })

  it('写出来的地址读回来一样，引号和括号转义', () => {
    for (const path of ['a.png', '素材/图 (1).png', `it's "x".png`, '100%.png', 'a#b.png']) {
      const text = frameRefText({ kind: 'file', path, at: 1.25 })
      expect(text.slice('project:'.length, -'#t=1.25'.length)).not.toMatch(/[\s"'()#]/)
      expect(parseFrameRef(text)).toEqual({ kind: 'file', path, at: 1.25 })
    }
  })
})

it('一条分镜的口播是各句连起来', () => {
  expect(panelText({ lines: [{ text: '一' }, { text: '二' }] })).toBe('一\n二')
})

describe('素材的一段', () => {
  it('起止只给素材库里的素材，结束要晚于开始', () => {
    const ref = { kind: 'asset', assetId: ASSET }
    expect(StoryboardMaterial.parse({ id: 'r1', ref, segment: { start: 239, end: 260.5 } })).toMatchObject({
      segment: { start: 239, end: 260.5 },
      doubt: '',
    })
    expect(StoryboardMaterial.safeParse({ id: 'r1', ref, segment: { start: 260, end: 239 } }).success).toBe(false)
    expect(
      StoryboardMaterial.safeParse({
        id: 'r1',
        ref: { kind: 'file', path: 'a.mp4' },
        segment: { start: 1, end: 2 },
      }).success,
    ).toBe(false)
    expect(StoryboardMaterial.safeParse({ id: 'r1', what: '录屏', segment: { start: 1, end: 2 } }).success).toBe(false)
  })

  it('口播句的录音段：素材 ID 和起止，结束晚于开始；不写是没有', () => {
    const take = { assetId: 'ast_01M95PTGJ7YES87HWQB2D8KD88', start: 1.2, end: 7.8 }
    expect(PanelLine.parse({ id: 'l1', text: '开场', take })).toEqual({ id: 'l1', text: '开场', take })
    expect(PanelLine.parse({ id: 'l1', text: '开场' })).toEqual({ id: 'l1', text: '开场' })
    expect(PanelLine.safeParse({ id: 'l1', text: '开场', take: { ...take, end: 1 } }).success).toBe(false)
    expect(PanelLine.safeParse({ id: 'l1', text: '开场', take: { ...take, assetId: 'x' } }).success).toBe(false)
    expect(takeSeconds(take)).toBe(6.6)
  })

  it('改了口播的字：只差标点、空白或几个错字时录音段还算数，改多了不算', () => {
    expect(takeStillFits('我用的是鞋修的办法', '我用的是邪修的办法。')).toBe(true)
    expect(takeStillFits('打开 cloud code', '打开 Claude Code')).toBe(true)
    expect(takeStillFits('一边连接飞书云文档', '另一边接上了全部的表格')).toBe(false)
    expect(takeStillFits('好', '不好')).toBe(true)
    expect(takeStillFits('好', '')).toBe(false)
  })

  it('时刻写到十分之一秒，一段带时长', () => {
    expect(mediaClock(239)).toBe('3:59.0')
    expect(mediaClock(3723.46)).toBe('1:02:03.5')
    expect(segmentText({ start: 239, end: 260.04 })).toBe('3:59.0–4:20.0（21.0 秒）')
  })

  it('收秒数和分:秒的写法', () => {
    expect(parseClock(12.5)).toBe(12.5)
    expect(parseClock('12.5')).toBe(12.5)
    expect(parseClock('3:59.5')).toBe(239.5)
    expect(parseClock('1:02:03')).toBe(3723)
    expect(parseClock('3:75')).toBeNull()
    expect(parseClock('abc')).toBeNull()
  })

  it('起止超出时长、素材没有时长时写明', () => {
    expect(segmentProblem({ start: 1, end: 2 }, { kind: 'screen', duration: 100 })).toBeNull()
    expect(segmentProblem({ start: 90, end: 120 }, { kind: 'screen', duration: 100 })).toBe(
      '起止超出素材长度（素材长 1:40.0）',
    )
    expect(segmentProblem({ start: 1, end: 2 }, { kind: 'image', duration: null })).toBe('这个素材没有时长，不能写起止')
    expect(segmentProblem({ start: 1, end: 2 }, null)).toBeNull()
  })
})
