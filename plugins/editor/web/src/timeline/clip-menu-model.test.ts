import { describe, expect, it } from 'vitest'
import {
  boxAround,
  type ClipMenuFacts,
  clipMenuModel,
  closeWhenLeaving,
  hasClipMenu,
  hintPlacement,
  isMenuKey,
  movedBeyond,
  UNKNOWN_FILE,
} from './clip-menu-model'
import type { TimelineItem } from './tracks'

function item(extra: Partial<TimelineItem> = {}): TimelineItem {
  return {
    key: 'video|a|1|90@1',
    elements: ['video|a|1|90'],
    kind: 'video',
    label: 'r01.mp4',
    names: ['r01.mp4'],
    from: 30,
    to: 90,
    src: '/static/clips/r01.mp4',
    media: { start: 0, rate: 1 / 30 },
    loops: null,
    at: null,
    outerAt: null,
    muted: false,
    sound: false,
    ...extra,
  }
}

function facts(extra: Partial<ClipMenuFacts> = {}): ClipMenuFacts {
  return {
    item: item(),
    path: 'clips/r01.mp4',
    embedded: true,
    looping: false,
    asset: false,
    ...extra,
  }
}

function actions(model: ReturnType<typeof clipMenuModel>) {
  return model.flatMap((group) => group.map((entry) => entry.action))
}

function entry(model: ReturnType<typeof clipMenuModel>, action: string) {
  return model.flat().find((candidate) => candidate.action === action)
}

describe('时间线素材块的右键菜单', () => {
  it('视频、音频、图片块有菜单，组件没有', () => {
    expect(hasClipMenu(item())).toBe(true)
    expect(hasClipMenu(item({ kind: 'audio' }))).toBe(true)
    expect(hasClipMenu(item({ kind: 'image', src: '/static/a.png' }))).toBe(true)
    expect(hasClipMenu(item({ kind: 'image', src: null }))).toBe(true)
    expect(hasClipMenu(item({ kind: 'image', src: null, names: ['a.png', 'b.png'] }))).toBe(false)
    expect(hasClipMenu(item({ kind: 'sequence', src: null }))).toBe(false)
  })

  it('视频、音频：看、播、只有一个"引用到对话"、复制路径、打开原文件；没有直接改，也没有"提成数据"', () => {
    const model = clipMenuModel(facts())
    expect(actions(model)).toEqual(['view', 'play', 'loop', 'assistant', 'copy', 'original'])
    expect(entry(model, 'assistant')).toEqual({ action: 'assistant', label: '引用到对话', disabled: null })
    expect(actions(clipMenuModel(facts({ item: item({ kind: 'audio' }) })))).toContain('assistant')
  })

  it('图片没有引用到对话和直接改；没有"查看原录屏"', () => {
    const image = clipMenuModel(
      facts({ item: item({ kind: 'image', src: '/static/a.png' }), path: 'a.png', asset: true }),
    )
    expect(actions(image)).toEqual(['view', 'play', 'loop', 'library', 'copy', 'original'])
    expect(actions(clipMenuModel(facts({ asset: true })))).not.toContain('recording')
  })

  it('静音的视频也能引用到对话；太短的循环不了；不在工作台里开不了新标签', () => {
    expect(entry(clipMenuModel(facts({ item: item({ muted: true }) })), 'assistant')?.disabled).toBeNull()
    expect(entry(clipMenuModel(facts({ item: item({ to: 31 }) })), 'loop')?.disabled).toMatch('无法循环')
    expect(entry(clipMenuModel(facts({ looping: true })), 'loop')?.label).toBe('停止循环')
    expect(entry(clipMenuModel(facts({ embedded: false })), 'view')?.disabled).toMatch('工作台')
  })

  it('灰掉的项的提示贴着那一行、和那一行对齐，出在菜单外面，不盖住菜单项', () => {
    const view = { width: 720, height: 900 }
    const menus = { left: 265, top: 2, right: 675, bottom: 330 }
    const greyed = { left: 506, top: 270, right: 671, bottom: 298 }
    expect(hintPlacement(greyed, menus, view)).toEqual({
      side: 'left',
      anchor: { left: 265, right: 675, top: 270, bottom: 298 },
      maxWidth: 249,
    })
    const roomy = { width: 1440, height: 900 }
    expect(hintPlacement(greyed, menus, roomy)).toMatchObject({ side: 'right', maxWidth: 288 })
  })

  it('两边都不到 160px 时贴着所有菜单的下沿或上沿，和菜单一样宽', () => {
    const cramped = { width: 480, height: 900 }
    const menu = { left: 120, top: 400, right: 360, bottom: 700 }
    const row = { left: 124, top: 500, right: 356, bottom: 528 }
    expect(hintPlacement(row, menu, cramped)).toEqual({ side: 'top', anchor: menu, maxWidth: 240 })
    expect(hintPlacement(row, { ...menu, top: 100, bottom: 400 }, cramped).side).toBe('bottom')
    expect(boxAround([])).toBeNull()
    expect(boxAround([menu, { left: 360, top: 450, right: 540, bottom: 720 }])).toEqual({
      left: 120,
      top: 400,
      right: 540,
      bottom: 720,
    })
  })

  it('认不出文件时只能播和循环，别的项灰着写原因', () => {
    const model = clipMenuModel(facts({ path: null }))
    const usable = model.flat().filter((candidate) => candidate.disabled === null)
    expect(usable.map((candidate) => candidate.action)).toEqual(['play', 'loop'])
    expect(entry(model, 'assistant')?.disabled).toBe(UNKNOWN_FILE())
    expect(entry(model, 'original')?.disabled).toBe(UNKNOWN_FILE())
    expect(actions(clipMenuModel(facts({ item: item({ kind: 'image', src: null }), path: null })))).toEqual([
      'view',
      'play',
      'loop',
      'copy',
      'original',
    ])
  })

  it('菜单键和 Shift+F10，长按挪动的距离', () => {
    expect(isMenuKey({ key: 'ContextMenu', shiftKey: false })).toBe(true)
    expect(isMenuKey({ key: 'F10', shiftKey: true })).toBe(true)
    expect(isMenuKey({ key: 'F10', shiftKey: false })).toBe(false)
    expect(movedBeyond({ x: 0, y: 0 }, { x: 4, y: 0 }, 3)).toBe(true)
    expect(movedBeyond({ x: 0, y: 0 }, { x: 2, y: -3 }, 3)).toBe(false)
  })

  it('剪辑这个页面失焦（点了对话栏、侧栏这些剪辑外面的地方）时关菜单，收起以后不再管', () => {
    const view = new EventTarget()
    let closed = 0
    const stop = closeWhenLeaving(view, () => {
      closed += 1
    })
    view.dispatchEvent(new Event('focus'))
    expect(closed).toBe(0)
    view.dispatchEvent(new Event('blur'))
    expect(closed).toBe(1)
    stop()
    view.dispatchEvent(new Event('blur'))
    expect(closed).toBe(1)
  })
})
