import { describe, expect, it } from 'vitest'
import {
  buildContent,
  buildStyleLayers,
  designBasisOf,
  EMPTY_BOARD_STYLE,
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
  StoryboardShot,
  segmentProblem,
  segmentText,
  shotMarkerName,
  shotOfMarker,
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
      seconds: null,
      visual: '',
      style: { styleIds: [], notes: '' },
      materials: [],
      notes: '',
      shots: [],
    })
    expect(StoryboardPanel.parse({ id: 'hub_1', shots: [{ id: 'hub_1_s1' }] }).shots[0]).toMatchObject({
      lines: [],
      motion: '',
      transition: '',
      html: '',
      designBasis: null,
    })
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
      '分镜 ID a 重复：分镜和镜头的 ID 整份里要唯一',
      '分镜 a 的素材 id m2 重复：一条分镜里要唯一',
      '句 ID l1 重复：整份里要唯一',
    ])
  })

  it('镜头的 ID 和分镜的一起唯一，对着的句只能是这一条的，一句只落在一个镜头上', () => {
    const board = Storyboard.parse({
      panels: [
        {
          id: 'a',
          lines: [
            { id: 'l1', text: '一' },
            { id: 'l2', text: '二' },
          ],
          shots: [
            { id: 's1', lines: ['l1'] },
            { id: 'b', lines: ['l1', 'l3'] },
          ],
        },
        { id: 'b' },
      ],
    })
    expect(storyboardIssues(board).map((issue) => issue.message)).toEqual([
      '句 l1 同时在镜头 s1 和 b 里：一句只落在一个镜头上',
      '镜头 b 对着的句 l3 不在分镜 a 的口播里',
      '分镜 ID b 重复：分镜和镜头的 ID 整份里要唯一',
    ])
  })
})

describe('给剪辑的分镜', () => {
  it('按顺序给 ID、名字、口播和画面描述，口播一句一行；镜头带 4.2 这种号码和它对着的口播', () => {
    const board = Storyboard.parse({
      panels: [
        {
          id: 'hook',
          name: '开场',
          lines: [
            { id: 'l1', text: '第一句' },
            { id: 'l2', text: '第二句' },
          ],
          visual: '桌面',
          shots: [
            { id: 'hook_s1', lines: ['l1'] },
            { id: 'hook_s2', lines: ['l2'] },
          ],
        },
        { id: 'end' },
      ],
    })
    expect(panelBriefs(board)).toEqual({
      panels: [
        {
          id: 'hook',
          name: '开场',
          voiceover: '第一句\n第二句',
          visual: '桌面',
          shots: [
            { id: 'hook_s1', number: '1.1', voiceover: '第一句' },
            { id: 'hook_s2', number: '1.2', voiceover: '第二句' },
          ],
        },
        { id: 'end', name: '', voiceover: '', visual: '', shots: [] },
      ],
    })
  })
})

describe('样片里镜头的标记', () => {
  it('标记名是 shot: 加镜头 ID，读回来只认合法的 ID', () => {
    expect(shotMarkerName('p4_s2')).toBe('shot:p4_s2')
    expect(shotOfMarker('shot:p4_s2')).toBe('p4_s2')
    expect(shotOfMarker('p4_s2')).toBeNull()
    expect(shotOfMarker('shot:')).toBeNull()
    expect(shotOfMarker('shot:a b')).toBeNull()
    expect(shotOfMarker('hf:transition:a:b:fade')).toBeNull()
  })
})

describe('一条分镜叠好的风格', () => {
  const [B1, B2, S1, S2, P1, P2, M] = ['1', '2', '3', '4', '5', '6', '7'].map(
    (n) => `${STYLE_A.slice(0, -1)}${n}`,
  ) as string[]
  const brands = new Set([B1, B2])
  const isBrand = (id: string) => brands.has(id)
  const style = (styleIds: (string | undefined)[], notes = '') => ({ style: { styleIds: styleIds as string[], notes } })
  const board = (styleIds: (string | undefined)[], notes = '', main: string | null = null) => ({
    style: { ...style(styleIds, notes).style, main, noMain: false },
  })
  const shown = (
    whole: ReturnType<typeof board>,
    panel: ReturnType<typeof style> | null,
    brandOf: (id: string) => boolean | null = isBrand,
  ) =>
    styleLayers(whole, panel, brandOf).map((layer) =>
      layer.kind === 'notes'
        ? `${layer.from}:${layer.notes}`
        : `${layer.from}:${layer.styleId}:${layer.brand}${layer.main ? ':主风格' : ''}`,
    )

  it('从高到低：品牌、这一条的描述、这一条另挂的长相、整份的描述、主风格；同一层按排的先后', () => {
    expect(shown(board([B2], '整份的', M), style([S1, B1, S2], '这一条的'))).toEqual([
      `panel:${B1}:true`,
      `board:${B2}:true`,
      'panel:这一条的',
      `panel:${S1}:false`,
      `panel:${S2}:false`,
      'board:整份的',
      `board:${M}:false:主风格`,
    ])
    expect(shown(board([], '', M), null)).toEqual([`board:${M}:false:主风格`])
  })

  it('整份上的品牌风格去掉了品牌标记：只当长相，排在整份的描述后面、主风格前面', () => {
    expect(shown(board([P1], '整份的', M), style([]))).toEqual([
      'board:整份的',
      `board:${P1}:false`,
      `board:${M}:false:主风格`,
    ])
  })

  it('品牌风格只挂在一条分镜上，别的分镜没有它', () => {
    const whole = board([], '整份的', M)
    expect(shown(whole, style([B1]))[0]).toBe(`panel:${B1}:true`)
    expect(shown(whole, style([]))).toEqual(['board:整份的', `board:${M}:false:主风格`])
    expect(shown(whole, null)).toEqual(['board:整份的', `board:${M}:false:主风格`])
  })

  it('整份和一条分镜挂了同一条，只留高的那一处；主风格又挂在这一条上时只留这一条的', () => {
    expect(shown(board([B1], '', M), style([M, B1]))).toEqual([`panel:${B1}:true`, `panel:${M}:false`])
  })

  it('主风格标成了品牌：排进品牌层，照旧是主风格', () => {
    expect(shown(board([B1], '', B2), style([S1]))).toEqual([
      `board:${B1}:true`,
      `board:${B2}:true:主风格`,
      `panel:${S1}:false`,
    ])
  })

  it('空的描述不成层，什么都没写就一层也没有', () => {
    expect(shown(board([], '  '), style([], ''))).toEqual([])
  })

  it('不知道是不是品牌的单独排在品牌后面；主风格取不到时照旧排在最下面', () => {
    const half = (id: string) => (id === P1 || id === S1 || id === M ? null : isBrand(id))
    expect(shown(board([P1, B1], '整份的', M), style([S1, P2], '这一条的'), half)).toEqual([
      `board:${B1}:true`,
      `panel:${S1}:null`,
      `board:${P1}:null`,
      'panel:这一条的',
      `panel:${P2}:false`,
      'board:整份的',
      `board:${M}:null:主风格`,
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
    const board = Storyboard.parse({
      style: { styleIds: [STYLE_A] },
      panels: [{ id: 'a' }, { id: 'b', style: { styleIds: [STYLE_B, STYLE_A] } }],
    })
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

  it('做画面时的内容记下风格和当时是不是品牌，不带备注', () => {
    const board = Storyboard.parse({ style: { main: STYLE_A, notes: '深底' } })
    const panel = StoryboardPanel.parse({
      id: 'a',
      name: '只给人看',
      notes: '只给人看',
      style: { styleIds: [STYLE_B] },
      shots: [{ id: 's1', html: '<p>x</p>' }],
    })
    expect(buildContent(board, panel, panel.shots[0] as StoryboardShot, (id) => id === STYLE_B)).toEqual({
      lines: [],
      seconds: null,
      visual: '',
      motion: '',
      transition: '',
      materials: [],
      html: '<p>x</p>',
      style: {
        board: { main: STYLE_A, noMain: false, styleIds: [], notes: '深底' },
        panel: { styleIds: [STYLE_B], notes: '' },
        brands: { [STYLE_A]: false, [STYLE_B]: true },
      },
    })
  })

  it('比做画面时的层：一边取不到是不是品牌时按另一边的算', () => {
    const style = { main: null, noMain: false, styleIds: [STYLE_A], notes: '' }
    const was = { board: style, panel: { styleIds: [], notes: '深底' }, brands: { [STYLE_A]: true } }
    const now = { ...was, brands: { [STYLE_A]: null } }
    expect(buildStyleLayers(now, was)).toEqual(buildStyleLayers(was, now))
    expect(buildStyleLayers({ ...was, brands: { [STYLE_A]: false } }, was)).not.toEqual(buildStyleLayers(was, was))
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

  it('做画面时的内容、设计时的依据都带起止，不带拿不准', () => {
    const panel = StoryboardPanel.parse({
      id: 'p1',
      materials: [
        { id: 'r1', ref: { kind: 'asset', assetId: ASSET }, segment: { start: 1, end: 2 }, doubt: '可能是 3:10 那段' },
      ],
    })
    const shot = StoryboardShot.parse({ id: 's1' })
    expect(buildContent({ style: EMPTY_BOARD_STYLE }, panel, shot).materials[0]).toMatchObject({
      segment: { start: 1, end: 2 },
      doubt: '',
    })
    expect(designBasisOf(panel, shot).materials[0]).toMatchObject({ segment: { start: 1, end: 2 }, doubt: '' })
    expect(panel.materials[0]?.doubt).toBe('可能是 3:10 那段')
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
