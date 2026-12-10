import { describe, expect, it } from 'vitest'
import {
  type FitWatchEnv,
  scanProgressTexts,
  scanStatsTexts,
  toolsLevel,
  toolsSpace,
  watchFit,
  widestFitting,
} from './header-fit'

const MORE_TOOLS = { labels: 478, icons: 180, menu: 100 }
const FEWER_TOOLS = { labels: 418, icons: 148, menu: 68 }

function spaceAt(width: number, reserve = 0) {
  return toolsSpace({ innerRight: width - 16, gap: 12, zoomWidth: 108, keepRight: 163, reserve })
}

describe('时间线顶上一行按实际内容的宽度决定收不收', () => {
  it('缩放和"全片"那一组先让出来，剩下的才给循环和几个开关', () => {
    expect(spaceAt(687)).toBe(671 - 108 - 12 - 163 - 12)
  })

  it('按钮多时剪辑 687、719 宽放不下文字，收成图标（以前按固定的 672px 判断，放文字就把"+"和"全片"挤出去）', () => {
    expect(toolsLevel(spaceAt(687), MORE_TOOLS)).toBe('icons')
    expect(toolsLevel(spaceAt(719), MORE_TOOLS)).toBe('icons')
    expect(toolsLevel(spaceAt(839), MORE_TOOLS)).toBe('labels')
  })

  it('按钮少时同一个宽度可能放得下文字：看的是这一行现在有哪些按钮，不是固定的断点', () => {
    expect(toolsLevel(spaceAt(780), FEWER_TOOLS)).toBe('labels')
    expect(toolsLevel(spaceAt(780), MORE_TOOLS)).toBe('icons')
  })

  it('图标也放不下时开关收进"⋯"，再窄循环也收进去', () => {
    expect(toolsLevel(spaceAt(480), MORE_TOOLS)).toBe('menu')
    expect(toolsLevel(60, MORE_TOOLS)).toBe('all')
  })

  it('正在扫描时给转圈的图标留出位置', () => {
    expect(spaceAt(700, 22)).toBe(spaceAt(700) - 22)
    expect(toolsLevel(spaceAt(678), MORE_TOOLS)).toBe('icons')
  })

  it('刚好放得下时不因为小数点的误差收起来', () => {
    expect(toolsLevel(478.3, MORE_TOOLS)).toBe('labels')
  })
})

describe('扫完以后的"几条轨道 · 几个片段"放不下时换短的写法，不截半句', () => {
  it('两种写法', () => {
    expect(scanStatsTexts(7, 16)).toEqual(['7 条轨道 · 16 个片段', '7 轨 · 16 段'])
  })

  it('取放得下的最长那种；短的也放不下就不显示', () => {
    const widths = [140, 82]
    expect(widestFitting(widths, 200)).toBe(0)
    expect(widestFitting(widths, 139.6)).toBe(0)
    expect(widestFitting(widths, 120)).toBe(1)
    expect(widestFitting(widths, 60)).toBeNull()
  })

  it('还没量出宽度（0）的不算放得下', () => {
    expect(widestFitting([0, 0], 300)).toBeNull()
  })
})

describe('扫描中的"正在扫描 x%"放不下时只留百分比，再放不下只留转圈，不按字截断', () => {
  it('两种写法，百分比取整、不出 0–100', () => {
    expect(scanProgressTexts(0.374)).toEqual(['正在扫描 37%', '37%'])
    expect(scanProgressTexts(1.2)).toEqual(['正在扫描 100%', '100%'])
    expect(scanProgressTexts(-0.1)).toEqual(['正在扫描 0%', '0%'])
  })

  it('按量出的宽度取放得下的那种', () => {
    const widths = [96, 46]
    expect(widestFitting(widths, 120)).toBe(0)
    expect(widestFitting(widths, 60)).toBe(1)
    expect(widestFitting(widths, 30)).toBeNull()
  })
})

function fakeEnv() {
  const observers: { callback: () => void; targets: Element[]; live: boolean }[] = []
  const listeners = new Set<() => void>()
  let resolveReady: () => void = () => {}
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve
  })
  const env: FitWatchEnv = {
    ResizeObserver: class {
      readonly entry: { callback: () => void; targets: Element[]; live: boolean }
      constructor(callback: () => void) {
        this.entry = { callback, targets: [], live: true }
        observers.push(this.entry)
      }
      observe(target: Element) {
        this.entry.targets.push(target)
      }
      disconnect() {
        this.entry.live = false
      }
    },
    fonts: {
      ready: ready as unknown as FontFaceSet['ready'],
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    } as unknown as FitWatchEnv['fonts'],
  }
  return {
    env,
    observers,
    resize: () => {
      for (const observer of observers) if (observer.live) observer.callback()
    },
    fontsLoaded: async () => {
      resolveReady()
      await ready
      for (const listener of [...listeners]) listener()
    },
    listeners,
  }
}

describe('冷启动时字体后到、百分比变长了也重新量', () => {
  it('一开始量一次；量的那几份变宽（多一位数、字体载入完换了字形）时再量', async () => {
    const fake = fakeEnv()
    const slot = {} as Element
    const measures = [{}, {}] as Element[]
    let decided = 0
    const stop = watchFit([slot, ...measures], () => decided++, fake.env)
    expect(decided).toBe(1)
    expect(fake.observers[0]?.targets).toEqual([slot, ...measures])
    fake.resize()
    expect(decided).toBe(2)
    await fake.fontsLoaded()
    expect(decided).toBe(4)
    stop()
    fake.resize()
    await fake.fontsLoaded()
    expect(decided).toBe(4)
    expect(fake.listeners.size).toBe(0)
  })

  it('没有 document.fonts 时照样量', () => {
    const fake = fakeEnv()
    let decided = 0
    watchFit([], () => decided++, { ...fake.env, fonts: null })
    expect(decided).toBe(1)
  })
})
