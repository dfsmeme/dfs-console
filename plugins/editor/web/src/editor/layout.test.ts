import { describe, expect, it } from 'vitest'
import {
  sheetShareAfter,
  sheetSplit,
  sidePanelMode,
  sidePanelWidth,
  stagePadding,
  storedHeight,
  storedShare,
  timelinePanelHeight,
} from './layout'

describe('右侧面板放哪', () => {
  it('面板放在旁边时间线剩不到 320px（手机、工作面板拖到最窄，640 以下）时放在时间线那块的下半截，预览保持整宽', () => {
    for (const width of [390, 479, 480, 515, 560, 639]) expect(sidePanelMode(width)).toBe('sheet')
  })

  it('640 起放在时间线那块的右边：画面和播放控制保持整宽，时间线让到它左边，至少留 320px（工作面板里的常态 687、719 都是）', () => {
    for (const width of [640, 687, 719, 760, 839]) {
      expect(sidePanelMode(width)).toBe('below')
      expect(width - sidePanelWidth(width)).toBeGreaterThanOrEqual(320)
    }
  })

  it('整列放在旁边时预览至少还有 520px，不然画面缩成缩略图、播放控制要分行', () => {
    expect(sidePanelMode(840)).toBe('side')
    expect(sidePanelMode(900)).toBe('side')
    expect(sidePanelMode(1200)).toBe('side')
    for (const width of [840, 900, 1008, 1200]) expect(width - sidePanelWidth(width)).toBeGreaterThanOrEqual(520)
    expect(719 - sidePanelWidth(719)).toBeLessThan(520)
  })

  it('画面让出面板的宽度后仍是原来的大小时，面板放在预览右边，时间线保持整宽', () => {
    const portrait = { available: 832, chrome: 57, aspect: 16 / 9 }
    expect(sidePanelMode(809, portrait)).toBe('stage')
    expect(sidePanelMode(1290, portrait)).toBe('stage')
    expect(sidePanelMode(700, portrait)).toBe('stage')
  })

  it('横屏画面会被面板挤小、预览太矮或窗口很窄时，仍按宽度决定', () => {
    const landscape = { available: 832, chrome: 57, aspect: 9 / 16 }
    expect(sidePanelMode(809, landscape)).toBe('below')
    expect(sidePanelMode(1000, landscape)).toBe('side')
    expect(sidePanelMode(809, { available: 420, chrome: 57, aspect: 16 / 9 })).toBe('below')
    expect(sidePanelMode(390, { available: 700, chrome: 97, aspect: 16 / 9 })).toBe('sheet')
    expect(sidePanelMode(809, { available: 832, chrome: 57, aspect: 0 })).toBe('below')
  })

  it('还没量出宽度时放旁边', () => {
    expect(sidePanelMode(0)).toBe('side')
  })

  it('宽 320 到 360，至少给时间线留出 200px', () => {
    expect(sidePanelWidth(750)).toBe(320)
    expect(sidePanelWidth(990)).toBe(356)
    expect(sidePanelWidth(1440)).toBe(360)
    expect(sidePanelWidth(480)).toBe(280)
    expect(480 - sidePanelWidth(480)).toBe(200)
  })
})

describe('预览和时间线的高度', () => {
  const base = { stored: null, available: 787, chrome: 82, aspect: 9 / 16 }

  it('画面装得下时，时间线按比例拿高度，画面的上下留得少', () => {
    expect(timelinePanelHeight({ ...base, stageWidth: 750 })).toBe(Math.round(705 * 0.4))
  })

  it('画面被宽度卡住时，多出来的高度给时间线，预览的高度跟着画面比例', () => {
    const height = timelinePanelHeight({ ...base, stageWidth: 640 })
    expect(height).toBe(Math.round(705 - (640 - 32) * (9 / 16) - 32))
  })

  it('手机上边距收小', () => {
    expect(stagePadding(390)).toBe(8)
    expect(stagePadding(750)).toBe(16)
    const height = timelinePanelHeight({ stored: null, available: 700, chrome: 118, stageWidth: 390, aspect: 9 / 16 })
    expect(height).toBe(Math.round(582 - 374 * (9 / 16) - 16))
  })

  it('面板在时间线那块里时，默认给时间线多一些高度，面板不至于太矮', () => {
    const narrow = { stored: null, available: 687, chrome: 118, stageWidth: 510, aspect: 9 / 16 }
    expect(timelinePanelHeight({ ...narrow, panelBelow: true })).toBe(Math.round(569 * 0.58))
    expect(timelinePanelHeight({ ...narrow, panelBelow: true, stored: 360 })).toBe(360)
  })

  it('面板在时间线那块里时那块至少 320px 高：别处拖矮过的高度不让面板缩成一条，关掉面板又回到拖过的高度', () => {
    const workbench = { stored: 200, available: 804, chrome: 78, stageWidth: 719, aspect: 9 / 16 }
    expect(timelinePanelHeight({ ...workbench, panelBelow: true })).toBe(320)
    expect(timelinePanelHeight(workbench)).toBe(200)
    const short = { stored: null, available: 420, chrome: 78, stageWidth: 719, aspect: 9 / 16 }
    expect(timelinePanelHeight({ ...short, panelBelow: true })).toBe(342 - 160)
  })

  it('工作面板里的剪辑（719 宽）选中片段时，画面保持整宽、按高度放，面板有 58% 的高度', () => {
    const workbench = { stored: null, available: 804, chrome: 78, stageWidth: 719, aspect: 9 / 16 }
    const timeline = timelinePanelHeight({ ...workbench, panelBelow: true })
    expect(timeline).toBe(Math.round(726 * 0.58))
    const pictureHeight = 726 - timeline - 32
    expect(pictureHeight / (9 / 16)).toBeGreaterThan(450)
  })

  it('拖过的高度优先，但给预览留出至少 160px', () => {
    expect(timelinePanelHeight({ ...base, stageWidth: 750, stored: 400 })).toBe(400)
    expect(timelinePanelHeight({ ...base, stageWidth: 750, stored: 700 })).toBe(705 - 160)
    expect(timelinePanelHeight({ ...base, stageWidth: 750, stored: 40 })).toBe(120)
  })

  it('时间线不比它的内容高，多出来的还给预览，画面跟着变大；画面被宽度卡住时预览只留画面的高度，内容矮也不还给预览（还回去只是画面上下多出灰边）', () => {
    expect(timelinePanelHeight({ ...base, stageWidth: 1400, content: 200 })).toBe(200)
    expect(timelinePanelHeight({ ...base, stageWidth: 750, content: 200 })).toBe(
      Math.round(705 - (750 - 32) * (9 / 16) - 32),
    )
    const phone = { stored: null, available: 700, chrome: 118, stageWidth: 390, aspect: 9 / 16 }
    expect(timelinePanelHeight({ ...phone, content: 230 })).toBe(timelinePanelHeight(phone))
    expect(timelinePanelHeight({ ...phone, content: 900 })).toBe(timelinePanelHeight(phone))
    const wide = { stored: null, available: 984, chrome: 90, stageWidth: 997, aspect: 9 / 16 }
    const picture = (997 - 32) * (9 / 16) + 32
    expect(timelinePanelHeight({ ...wide, content: 288 })).toBe(Math.round(894 - picture))
  })

  it('内容很少时时间线至少 120px；拖过的高度和面板盖在时间线上时不按内容收', () => {
    expect(timelinePanelHeight({ ...base, stageWidth: 1400, content: 60 })).toBe(120)
    expect(timelinePanelHeight({ ...base, stageWidth: 750, content: 200, stored: 400 })).toBe(400)
    const narrow = { stored: null, available: 687, chrome: 118, stageWidth: 510, aspect: 9 / 16 }
    expect(timelinePanelHeight({ ...narrow, panelBelow: true, content: 200 })).toBe(Math.round(569 * 0.58))
  })

  it('竖屏的合成不会把时间线挤没', () => {
    expect(timelinePanelHeight({ ...base, stageWidth: 750, aspect: 16 / 9 })).toBe(Math.round(705 * 0.4))
  })
})

describe('窄于 640 时面板和时间线分上下两截', () => {
  it('面板拉起时有能用的高度：至少 260px，那块高时拿一半；时间线保住顶上一行、标尺和选中的那块所在的两三条轨道（200px）', () => {
    expect(sheetSplit(460)).toEqual({ timeline: 200, panel: 260 })
    expect(sheetSplit(500)).toEqual({ timeline: 240, panel: 260 })
    expect(sheetSplit(560)).toEqual({ timeline: 280, panel: 280 })
    expect(sheetSplit(800)).toEqual({ timeline: 400, panel: 400 })
  })

  it('那块不够两样都保住时（预览已经缩到 160px）按比例让，时间线至少 168px、面板至少 120px', () => {
    expect(sheetSplit(437)).toEqual({ timeline: 190, panel: 247 })
    expect(sheetSplit(374)).toEqual({ timeline: 168, panel: 206 })
    expect(sheetSplit(288)).toEqual({ timeline: 168, panel: 120 })
  })

  it('时间线的内容矮时只占内容的高度，剩下的给面板；再矮也有 168px', () => {
    expect(sheetSplit(560, null, 230)).toEqual({ timeline: 230, panel: 330 })
    expect(sheetSplit(460, null, 120)).toEqual({ timeline: 168, panel: 292 })
  })

  it('面板顶边拖过以后按拖成的比例分，照样守两边的最小高度；按设备记，写坏了不认', () => {
    expect(sheetSplit(600, 0.3)).toEqual({ timeline: 180, panel: 420 })
    expect(sheetSplit(600, 0.3, 120)).toEqual({ timeline: 180, panel: 420 })
    expect(sheetSplit(600, 0.9)).toEqual({ timeline: 480, panel: 120 })
    expect(sheetSplit(600, 0.05)).toEqual({ timeline: 168, panel: 432 })
    expect(sheetShareAfter(600, 450)).toBeCloseTo(0.75)
    expect(sheetShareAfter(600, 540)).toBeCloseTo(0.8)
    expect(sheetShareAfter(600, 240)).toBeCloseTo(0.4)
    expect(sheetShareAfter(0, 240)).toBeNull()
    expect(storedShare('0.4')).toBe(0.4)
    expect(storedShare(null)).toBeNull()
    expect(storedShare('1.2')).toBeNull()
    expect(storedShare('abc')).toBeNull()
  })

  it('面板拉起时预览可以缩小，最矮到 160px：那块至少拿 460px（时间线 200 加面板 260），够的时候照旧只收掉画面上下空着的', () => {
    const workbench = { stored: null, available: 752, chrome: 86, stageWidth: 480, aspect: 9 / 16, content: 288 }
    expect(timelinePanelHeight(workbench)).toBe(Math.round(666 - (480 - 16) * (9 / 16) - 16))
    expect(timelinePanelHeight({ ...workbench, panelBelow: true, sheet: true })).toBe(460)
    const short = { stored: null, available: 652, chrome: 86, stageWidth: 480, aspect: 9 / 16 }
    expect(timelinePanelHeight({ ...short, panelBelow: true, sheet: true })).toBe(566 - 160)
    const phone = { stored: null, available: 700, chrome: 120, stageWidth: 390, aspect: 9 / 16 }
    expect(timelinePanelHeight({ ...phone, panelBelow: true, sheet: true })).toBe(580 - 160)
    const tall = { stored: null, available: 1200, chrome: 86, stageWidth: 480, aspect: 9 / 16 }
    const picture = (480 - 16) * (9 / 16) + 16
    const opened = timelinePanelHeight({ ...tall, content: 230, panelBelow: true, sheet: true })
    expect(1114 - opened).toBeGreaterThanOrEqual(Math.floor(picture))
    expect(opened).toBeGreaterThan(460)
  })

  it('拖过的高度照用，比 460px 矮时拉高；预览照样至少留 160px', () => {
    const phone = { stored: 520, available: 860, chrome: 166, stageWidth: 390, aspect: 9 / 16 }
    expect(timelinePanelHeight({ ...phone, panelBelow: true, sheet: true })).toBe(520)
    expect(timelinePanelHeight({ ...phone, stored: 200, panelBelow: true, sheet: true })).toBe(460)
    const short = { stored: null, available: 500, chrome: 166, stageWidth: 390, aspect: 9 / 16 }
    expect(timelinePanelHeight({ ...short, panelBelow: true, sheet: true })).toBe(334 - 160)
  })
})

describe('打开时时间线按上一次扫完的内容排', () => {
  it('本机记着的内容高度认得出来才用，没记过、写坏了不按内容收', () => {
    expect(storedHeight('307')).toBe(307)
    expect(storedHeight(null)).toBeNull()
    expect(storedHeight('')).toBeNull()
    expect(storedHeight('abc')).toBeNull()
    expect(storedHeight('0')).toBeNull()
  })

  it('还没扫完时不按内容收：时间线先拿默认的高度，扫完只会变矮、预览只会变大，不会被挤小', () => {
    const wide = { stored: null, available: 852, chrome: 86, stageWidth: 1200, aspect: 9 / 16 }
    const before = timelinePanelHeight({ ...wide, content: null })
    const after = timelinePanelHeight({ ...wide, content: 290 })
    expect(after).toBeLessThanOrEqual(before)
    expect(after).toBe(290)
    const workbench = { stored: null, available: 852, chrome: 86, stageWidth: 636, aspect: 9 / 16 }
    expect(timelinePanelHeight({ ...workbench, content: 290 })).toBe(
      timelinePanelHeight({ ...workbench, content: null }),
    )
  })
})
