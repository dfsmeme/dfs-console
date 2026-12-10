import { describe, expect, it } from 'vitest'
import { colorAlpha } from './hit'
import {
  BOX_LABEL_HEIGHT,
  buildPick,
  clipToComposition,
  coversHint,
  DOCK_BELOW_WIDTH,
  labelAbove,
  layerDepthText,
  POPOVER_GAP,
  pickHandoff,
  pickTitle,
  popoverPlacement,
  type SelectedLayer,
  shortLocation,
  shownName,
  toComposition,
  toStage,
} from './selection'
import { boxOnImage } from './shot'

const composition = { id: 'Main', width: 1920, height: 1080, fps: 30, durationInFrames: 900 }

describe('坐标换算', () => {
  const frame = { left: 100, top: 50, width: 960, height: 540 }

  it('画面上的框换成合成的像素，再换回来', () => {
    const box = toComposition({ x: 600, y: 90, width: 60, height: 45 }, frame, 1920)
    expect(box).toEqual({ x: 1000, y: 80, width: 120, height: 90 })
    expect(toStage(box, frame, 1920)).toEqual({ x: 600, y: 90, width: 60, height: 45 })
  })

  it('裁到画面里，完全在外面的没有框', () => {
    expect(clipToComposition({ x: -20, y: 1000, width: 100, height: 200 }, composition)).toEqual({
      x: 0,
      y: 1000,
      width: 80,
      height: 80,
    })
    expect(clipToComposition({ x: 2000, y: 0, width: 10, height: 10 }, composition)).toBeNull()
  })

  it('截图上的框按图的大小缩放，线宽跟着图变', () => {
    expect(boxOnImage({ x: 1000, y: 80, width: 120, height: 90 }, composition, { width: 960, height: 540 })).toEqual({
      x: 500,
      y: 40,
      width: 60,
      height: 45,
      line: 4,
    })
  })
})

describe('悬停的标签碰到顶上的提示条', () => {
  const hint = { left: 300, top: 8, right: 620, bottom: 34 }

  it('标签和提示条叠在一起时算碰上', () => {
    expect(coversHint({ left: 50, top: 12, right: 330, bottom: 30 }, hint)).toBe(true)
  })

  it('离提示条不到 4px 也算碰上，免得贴在一起', () => {
    expect(coversHint({ left: 50, top: 37, right: 330, bottom: 55 }, hint)).toBe(true)
    expect(coversHint({ left: 623, top: 12, right: 700, bottom: 30 }, hint)).toBe(true)
  })

  it('在提示条下面或旁边离得够远时不算', () => {
    expect(coversHint({ left: 50, top: 38, right: 330, bottom: 56 }, hint)).toBe(false)
    expect(coversHint({ left: 40, top: 12, right: 296, bottom: 30 }, hint)).toBe(false)
  })

  it('没有标签或没有提示条时不算', () => {
    expect(coversHint(null, hint)).toBe(false)
    expect(coversHint({ left: 50, top: 12, right: 330, bottom: 30 }, null)).toBe(false)
  })
})

describe('弹框放在哪', () => {
  const popover = { width: 300, height: 260 }

  it('先放在选中框的下面，和框的左边对齐', () => {
    expect(popoverPlacement({ width: 1200, height: 700 }, { x: 100, y: 120, width: 200, height: 40 }, popover)).toEqual(
      { kind: 'beside', left: 100, top: 160 + POPOVER_GAP },
    )
  })

  it('下面放不下放上面，给框上的标签留出位置', () => {
    expect(
      popoverPlacement({ width: 1200, height: 700 }, { x: 100, y: 500, width: 200, height: 100 }, popover),
    ).toEqual({ kind: 'beside', left: 100, top: 500 - POPOVER_GAP - 260 - BOX_LABEL_HEIGHT })
  })

  it('框贴着画面顶上时标签写在框里面，下面不用多留', () => {
    const box = { x: 100, y: 4, width: 200, height: 40 }
    expect(labelAbove(box)).toBe(false)
    expect(popoverPlacement({ width: 1200, height: 700 }, box, popover)).toEqual({
      kind: 'beside',
      left: 100,
      top: 44 + POPOVER_GAP,
    })
  })

  it('上下都放不下时放右边，再不行放左边', () => {
    expect(
      popoverPlacement({ width: 1200, height: 500 }, { x: 100, y: 120, width: 300, height: 300 }, popover),
    ).toEqual({ kind: 'beside', left: 400 + POPOVER_GAP, top: 120 })
    expect(
      popoverPlacement({ width: 1000, height: 500 }, { x: 600, y: 120, width: 300, height: 300 }, popover),
    ).toEqual({ kind: 'beside', left: 600 - POPOVER_GAP - 300, top: 120 })
  })

  it('放在旁边都会盖住选中框时，放进右侧面板', () => {
    expect(popoverPlacement({ width: 800, height: 500 }, { x: 50, y: 50, width: 700, height: 400 }, popover)).toEqual({
      kind: 'panel',
    })
    expect(popoverPlacement({ width: 560, height: 300 }, { x: 16, y: 16, width: 528, height: 268 }, popover)).toEqual({
      kind: 'panel',
    })
  })

  it('画面窄时放进右侧面板（手机上是从底部升起的那一块）', () => {
    expect(
      popoverPlacement({ width: DOCK_BELOW_WIDTH - 1, height: 600 }, { x: 0, y: 0, width: 10, height: 10 }, popover),
    ).toEqual({ kind: 'panel' })
  })
})

describe('发出去的选中信息', () => {
  const layer: SelectedLayer = {
    kind: 'element',
    name: '<span>',
    label: null,
    at: { file: 'remotion/src/hook.tsx', line: 383, column: 11 },
    box: { x: 1000.4, y: 79.6, width: 120.2, height: 90 },
    text: '投流',
    components: Array.from({ length: 40 }, (_, index) => ({ name: `C${index}`, at: null, returns: null })),
    target: { sources: [], src: null, keys: { inner: ['k'], outer: [] } },
  }

  it('框取整，所在组件最多 32 个', () => {
    const pick = buildPick(composition, 12, layer)
    expect(pick).toMatchObject({
      composition,
      frame: 12,
      target: { kind: 'element', name: '<span>', at: layer.at },
      text: '投流',
      box: { x: 1000, y: 80, width: 120, height: 90 },
    })
    expect(pick.components).toHaveLength(32)
  })

  it('交接卡片只放选中的位置、帧和截图，要改的那句进输入框', () => {
    const pick = buildPick(composition, 12, layer)
    const image = { data: 'AAAA', mimeType: 'image/jpeg' as const }
    expect(pickHandoff(layer, '  把投流两个字改小\n', pick, image)).toEqual({
      text: '选中 · <span>「投流」',
      title: '选中 · <span>「投流」',
      draft: '把投流两个字改小',
      images: [image],
      pick,
    })
    expect(pickHandoff(layer, '改小', pick, null).images).toEqual([])
  })

  it('位置简写成文件名和行号', () => {
    expect(shortLocation(layer.at)).toBe('hook.tsx:383')
    expect(shortLocation(null)).toBe('合成的组件')
  })
})

describe('颜色透明度', () => {
  it.each([
    ['transparent', 0],
    ['rgba(0, 0, 0, 0)', 0],
    ['rgba(255, 255, 255, 0.5)', 0.5],
    ['rgb(255 255 255 / 25%)', 0.25],
    ['rgb(255, 255, 255)', 1],
    ['#fff', 1],
  ])('%s', (color, alpha) => {
    expect(colorAlpha(color)).toBeCloseTo(alpha)
  })
})

describe('layerDepthText', () => {
  it('从最内层往外数', () => {
    expect(layerDepthText(0, 8)).toBe('最内层')
    expect(layerDepthText(2, 8)).toBe('由内向外第 3 层')
    expect(layerDepthText(7, 8)).toBe('最外层')
    expect(layerDepthText(0, 1)).toBe('仅一层')
  })
})

describe('交接卡片的标题', () => {
  it('写选中的是什么和画面上的字，位置和帧号由卡片自己写', () => {
    expect(pickTitle({ name: '<span>', label: null, text: '6 个普通人 + 0 投流 = ?' })).toBe(
      '选中 · <span>「6 个普通人 + 0 …」',
    )
    expect(pickTitle({ name: 'Hook', label: null, text: null })).toBe('选中 · Hook')
  })

  it('元素有 name（可交互写法的名字、Sequence 的名字）时用它当名字，组件名不进标题', () => {
    expect(pickTitle({ name: 'Interactive.Div', label: '问句标题', text: '这里放这一章要回答的问题？' })).toBe(
      '选中 · 问句标题「这里放这一章要回答的问…」',
    )
    expect(shownName({ name: 'Interactive.Div', label: '问句标题' })).toBe('问句标题')
    expect(shownName({ name: 'Img', label: null })).toBe('Img')
  })
})
